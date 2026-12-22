"""Routing, formatting, progress and turns, with a fake model."""
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import engine
import server
from fastapi.testclient import TestClient
from lxml import html as lxml_html
from runs import Run, collect, sentence_spans


def upper(text):
    return text.upper().replace("X1>", "x1>").replace("X2>", "x2>")


def fake_engine(reply=upper):
    fake = engine.Engine(lambda: "model")
    fake.start()

    def generate(text, name, progress):
        out = reply(text)
        progress(out)
        return out

    fake.generate = generate
    return fake


class ServiceTests(unittest.TestCase):
    def post(self, body):
        return TestClient(server.app).post("/translate", json={"source": "es", "target": "en", **body})

    def ask(self, fake, body):
        with patch.object(server, "translator", fake):
            for _ in range(300):
                res = self.post(body)
                if not (res.status_code == 200 and res.json().get("pending")):
                    return res
                time.sleep(0.01)
        self.fail("never finished")

    def html(self, page, reply=upper, **body):
        return self.ask(fake_engine(reply), {"q": page, "format": "html", **body}).json()["translatedText"]

    def test_formatting_links_and_images_stay(self):
        self.assertEqual(self.html('<p>ver <a href="u">la factura</a> hoy</p>'), '<p>VER <a href="u">LA FACTURA</a> HOY</p>')
        self.assertIn('src="cid:logo"', self.html('<div><p>hola</p><img src="cid:logo"></div>'))
        menu = '<p><a href="/a">inicio</a> <a href="/b">tienda</a></p>'
        self.assertEqual(self.html(menu), '<p><a href="/a">INICIO</a> <a href="/b">TIENDA</a></p>')

    def test_formatted_part_may_move(self):
        out = self.html("<p>uno <b>dos</b> tres</p>", lambda text: "<x1>two</x1> one three")
        self.assertEqual(out, "<p><b>two</b> one three</p>")

    def test_lost_markers_are_translated_part_by_part(self):
        out = self.html('<p>ver <a href="/a">esta hoja</a> hoy</p>', lambda text: "lost" if "<x" in text else text.upper())
        self.assertEqual(out, '<p>VER <a href="/a">ESTA HOJA</a> HOY</p>')

    def test_addresses_never_change(self):
        reply = lambda text: text.upper()
        out = self.ask(fake_engine(reply), {"q": "escribe a ana@example.org hoy\nhttps://example.org/a?q=1"}).json()
        self.assertEqual(out["translatedText"], "ESCRIBE A ana@example.org HOY\nhttps://example.org/a?q=1")
        self.assertEqual(self.html("<p>a ana@example.org hoy</p>", reply), "<p>A ana@example.org HOY</p>")

    def test_long_links_are_not_sent_to_the_model(self):
        link = "https://example.org/" + "a" * 80
        out = self.ask(fake_engine(lambda text: "NO" if "http" in text else text.upper()), {"q": f"abre {link} hoy"}).json()
        self.assertEqual(out["translatedText"], f"ABRE {link} HOY")

    def test_subject_and_plain_lines(self):
        reply = self.ask(fake_engine(), {"q": "uno\n\n  dos", "subject": "Hola"})
        self.assertEqual(reply.json(), {"translatedSubject": "HOLA", "translatedText": "UNO\n\n  DOS"})

    def test_shows_what_is_written_so_far(self):
        gate, reached = threading.Event(), threading.Event()
        fake = fake_engine()

        def generate(text, name, progress):
            if text.startswith("tres"):
                progress("THREE <x1>FO")
                reached.set()
                gate.wait(5)
            return upper(text)

        fake.generate = generate
        body = {"q": "<div><p>uno</p><p>tres <b>cuatro</b></p><p>cinco</p></div>", "subject": "hola", "format": "html"}
        with patch.object(server, "translator", fake):
            self.post(body)
            self.assertTrue(reached.wait(5))
            now = self.post(body).json()
        self.assertEqual(now["partial"], "<div><p>UNO</p><p>THREE FO</p><p>cinco</p></div>")
        self.assertEqual((now["pending"], now["partialSubject"], now["done"]), (True, "HOLA", 7))
        gate.set()
        self.assertIn("<p>TRES <b>CUATRO</b></p><p>CINCO</p>", self.ask(fake, body).json()["translatedText"])

    def test_very_long_mail_keeps_its_end(self):
        with patch.object(engine, "MAX_CHARS", 5):
            self.assertEqual(self.html("<div><p>uno dos</p><p>tres</p></div>"), "<div><p>UNO DOS</p><p>tres</p></div>")

    def test_a_new_reader_goes_before_a_long_mail(self):
        fake, order = fake_engine(), []
        long, short = engine.Job(), engine.Job()
        long.done = 500
        with fake.turn(long):
            def wait(job, name):
                with fake.turn(job):
                    order.append(name)
            threads = [threading.Thread(target=wait, args=a) for a in ((long, "long"), (short, "short"))]
            for thread in threads:
                thread.start()
                time.sleep(0.05)
        for thread in threads:
            thread.join(5)
        self.assertEqual(order, ["short", "long"])

    def test_not_ready_and_too_many(self):
        fake = fake_engine()
        fake.model = None
        self.assertEqual(self.ask(fake, {"q": "hola"}).status_code, 503)
        with patch.object(engine, "MAX_JOBS", 0):
            self.assertEqual(self.ask(fake_engine(), {"q": "hola"}).status_code, 503)

    def test_failure_is_reported_and_can_be_retried(self):
        fake = fake_engine(lambda text: 1 / 0)
        self.assertEqual(self.ask(fake, {"q": "hola"}).status_code, 503)
        fake.generate = lambda text, name, progress: "hello"
        self.assertEqual(self.ask(fake, {"q": "hola"}).json()["translatedText"], "hello")

    def test_abandoned_work_is_dropped(self):
        job = engine.Job()
        job.asked -= engine.ABANDONED_SECONDS + 1
        fake = fake_engine()
        fake.jobs["k"] = job
        fake.run("k", job, lambda j: fake.translate_runs(j, [Run("hola")], "en", "English", True))
        self.assertEqual((fake.jobs, job.result), ({}, None))

    def test_languages(self):
        codes = [item["code"] for item in server.get_languages()]
        self.assertEqual(len(codes), 18)
        for target in codes:
            if target != "es":
                self.assertEqual(self.ask(fake_engine(), {"q": "hola", "target": target}).json()["translatedText"], "HOLA")
        self.assertEqual(self.post({"q": "hola", "target": "es"}).json()["translatedText"], "hola")
        self.assertEqual(self.post({"q": "hola", "target": "xx"}).status_code, 400)
        self.assertEqual(self.post({"q": "hola", "source": "xx"}).status_code, 400)
        with patch.object(server, "detector", None):
            self.assertEqual(self.post({"q": "Hi", "source": "auto"}).status_code, 400)

    def test_api_key_and_character_limit(self):
        with patch.object(server, "API_KEY", "test-only"):
            self.assertEqual(self.post({"q": "hola"}).status_code, 403)
        with patch.object(server, "CHAR_LIMIT", 3):
            self.assertEqual(self.post({"q": "hola"}).status_code, 400)


class PartTests(unittest.TestCase):
    def test_unmark_rejects_bad_markers(self):
        self.assertEqual(engine.unmark("a <x1>b</x1>", {1}), [("a ", 0), ("b", 1)])
        for bad in ("a b", "<x1></x1>", "<x1>a</x1> <x1>b</x1>", "<x1>a</x1> </x2>", "<x3>a</x3>"):
            self.assertIsNone(engine.unmark(bad, {1}))

    def test_bold_is_not_the_main_style(self):
        doc = lxml_html.fromstring("<p>Hi <b>a very long bold part here</b></p>")
        self.assertEqual(collect(doc, server.should_skip_segment)[0].chains[0], ())

    def test_sentences(self):
        text = "Dr. Smith called. Write to a.b@c.com today! \u4f60\u597d\u3002\u518d\u89c1"
        parts = [text[a:b] for a, b in sentence_spans(text, 700)]
        self.assertEqual(parts, ["Dr. Smith called.", "Write to a.b@c.com today!", "\u4f60\u597d\u3002", "\u518d\u89c1"])


class ModelTests(unittest.TestCase):
    def test_model_is_pinned(self):
        self.assertEqual(server.MODEL_SPEC["license"], "apache-2.0")
        self.assertRegex(server.MODEL_SPEC["revision"], r"^[a-f0-9]{40}$")
        self.assertRegex(server.MODEL_SPEC["sha256"], r"^[a-f0-9]{64}$")

    def test_a_wrong_download_is_never_used(self):
        def download(local_dir, filename, **kwargs):
            path = Path(local_dir, filename)
            path.write_bytes(b"something else")
            return str(path)

        with tempfile.TemporaryDirectory() as tmp, patch.object(engine, "hf_hub_download", side_effect=download):
            with self.assertRaises(ValueError):
                engine.prepare(tmp, server.MODEL, server.MODEL_SPEC, [])
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_only_retired_models_are_removed(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, "MODEL_DIR", tmp):
            for name in ("opus-en-es-abc-int8", "hy-mt3-abc", "other"):
                Path(tmp, name).mkdir()
            server.remove_retired_models()
            self.assertEqual(sorted(p.name for p in Path(tmp).iterdir()), ["hy-mt3-abc", "other"])


if __name__ == "__main__":
    unittest.main()
