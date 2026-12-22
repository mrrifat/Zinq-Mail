"""Formatting, placement and the better-translation queue, with fake models."""
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import better
import server
from fastapi.testclient import TestClient
from lxml import html as lxml_html
from runs import collect, sentence_spans
from test_server import FakeTokenizer


class WordTokenizer(FakeTokenizer):
    """One token per word, like SentencePiece without splits."""

    def __call__(self, texts, **kwargs):
        return {"input_ids": [["\u2581" + w for w in t.split()] + ["</s>"] for t in texts]}

    def batch_decode(self, rows, **kwargs):
        return [" ".join(t.replace("\u2581", "") for t in row) for row in rows]


class ReversingTranslator:
    """Reverses the words, with attention that says so."""

    def translate_batch(self, rows, **kwargs):
        out = []
        for row in rows:
            words = row[:-1]
            order = list(reversed(range(len(words))))
            attention = [[1.0 if i == j else 0.0 for j in range(len(row))] for i in order]
            out.append(SimpleNamespace(hypotheses=[[words[i] for i in order]], attention=[attention]))
        return out


def reversing_pair(src, tgt):
    return ReversingTranslator(), WordTokenizer(), server.threading.Lock()


def fake_engine(reply):
    engine = better.BetterEngine(lambda: "model", lambda runs, s, t: [[("FAST " + r.text, 0)] for r in runs])
    engine.generate = lambda text, name: reply(text)
    engine.ready = True
    return engine


class RunTests(unittest.TestCase):
    @patch.object(server, "get_opus_pair", side_effect=reversing_pair)
    def test_formatting_follows_its_words(self, _):
        out = server.translate_html('<p>Please <b>confirm it</b> by <a href="https://x.y">Friday</a> now</p>', "fr", "en")
        self.assertEqual(out, '<p>now <a href="https://x.y">Friday</a> by <b>it confirm</b> Please</p>')

    @patch.object(server, "get_opus_pair", side_effect=reversing_pair)
    def test_lines_and_menus_stay_apart(self, _):
        out = server.translate_html('<div>one two<br>three four</div>', "fr", "en")
        self.assertEqual(out, "<div>two one<br>four three</div>")
        menu = '<p><a href="/a">Home page</a> <a href="/b">Our shop</a></p>'
        self.assertEqual(server.translate_html(menu, "fr", "en"), '<p><a href="/a">page Home</a> <a href="/b">shop Our</a></p>')

    def test_bold_is_not_the_main_style(self):
        doc = lxml_html.fromstring("<p>Hi <b>a very long bold part here</b></p>")
        items = collect(doc, server.should_skip_segment)
        self.assertEqual(items[0].chains[0], ())

    def test_sentences(self):
        text = "Dr. Smith called. Write to a.b@c.com today! \u4f60\u597d\u3002\u518d\u89c1"
        parts = [text[a:b] for a, b in sentence_spans(text, 700)]
        self.assertEqual(parts, ["Dr. Smith called.", "Write to a.b@c.com today!", "\u4f60\u597d\u3002", "\u518d\u89c1"])

    def test_repeated_single_words_are_tidied(self):
        self.assertEqual(server.tidy_repeats("Shop", "\u5546\u5e97\u5546\u5e97\u5546\u5e97"), "\u5546\u5e97")
        self.assertEqual(server.tidy_repeats("Shop", "Tienda"), "Tienda")


class BetterTests(unittest.TestCase):
    def ask(self, engine, body):
        with patch.object(server, "better_engine", engine):
            client = TestClient(server.app)
            for _ in range(200):
                res = client.post("/translate", json={"source": "es", "target": "en", "quality": "better", **body})
                if not (res.status_code == 200 and res.json().get("pending")):
                    return res
                time.sleep(0.01)
        self.fail("never finished")

    def test_keeps_links_and_reports_progress(self):
        engine = fake_engine(lambda text: text.upper().replace("X1>", "x1>"))
        res = self.ask(engine, {"q": '<p>ver <a href="u">la factura</a> hoy</p>', "format": "html"})
        self.assertEqual(res.json()["translatedText"], '<p>VER <a href="u">LA FACTURA</a> HOY</p>')

    def test_shows_finished_paragraphs_in_reading_order(self):
        page = '<div><p>uno</p><p>ver <b>dos</b> aqui</p><p>tres</p></div>'
        seen = []
        engine = fake_engine(lambda text: text.upper().replace("X1>", "x1>"))
        ask = engine.translate_runs

        def spy(job, runs, src, tgt, name, show):
            def watch(done):
                seen.append(show(done))
                return seen[-1]
            return ask(job, runs, src, tgt, name, watch)

        engine.translate_runs = spy
        self.ask(engine, {"q": page, "format": "html"})
        self.assertEqual(seen, [
            '<div><p>UNO</p><p>ver <b>dos</b> aqui</p><p>tres</p></div>',
            '<div><p>UNO</p><p>VER <b>DOS</b> AQUI</p><p>tres</p></div>',
        ])

    def test_subject_and_plain_lines(self):
        engine = fake_engine(str.upper)
        reply = self.ask(engine, {"q": "uno\n\ndos", "subject": "Hola"})
        self.assertEqual(reply.json(), {"translatedSubject": "HOLA", "translatedText": "UNO\n\nDOS"})

    def test_lost_markers_and_changed_addresses_use_the_quick_translation(self):
        engine = fake_engine(lambda text: "no marker")
        res = self.ask(engine, {"q": "<p>ver <b>esto</b> hoy</p>", "format": "html"})
        self.assertIn("FAST ver esto hoy", res.json()["translatedText"])
        self.assertFalse(better.same_addresses("write to a@b.com", "write to a@c.com"))

    def test_unmark_rejects_bad_markers(self):
        self.assertEqual(better.unmark("a <x1>b</x1>", {1}), [("a ", 0), ("b", 1)])
        for bad in ("a b", "<x1></x1>", "<x1>a</x1> <x1>b</x1>", "<x1>a</x1> </x2>", "<x3>a</x3>"):
            self.assertIsNone(better.unmark(bad, {1}))

    def test_limits(self):
        engine = fake_engine(str.upper)
        self.assertEqual(self.ask(engine, {"q": "a " * better.MAX_CHARS}).status_code, 413)
        engine.ready = False
        self.assertEqual(self.ask(engine, {"q": "hola"}).status_code, 503)

    def test_failure_is_reported_once_and_can_be_retried(self):
        def broken(text):
            raise RuntimeError
        engine = fake_engine(broken)
        self.assertEqual(self.ask(engine, {"q": "hola"}).status_code, 503)
        engine.generate = lambda text, name: "hello"
        self.assertEqual(self.ask(engine, {"q": "hola"}).json()["translatedText"], "hello")

    def test_abandoned_work_is_dropped(self):
        job = better.Job(lambda j: "")
        job.asked -= better.ABANDONED_SECONDS + 1
        with self.assertRaises(better.Abandoned):
            job.check()

    def test_model_is_pinned(self):
        spec = server.MODEL_MANIFEST[server.BETTER_MODEL]
        self.assertEqual(spec["license"], "apache-2.0")
        self.assertRegex(spec["revision"], r"^[a-f0-9]{40}$")
        self.assertRegex(spec["sha256"], r"^[a-f0-9]{64}$")


if __name__ == "__main__":
    unittest.main()
