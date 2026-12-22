"""Regression tests use deterministic fake inference, never real user email."""
import json
import threading
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import server
from fastapi import HTTPException
from fastapi.testclient import TestClient


class FakeTokenizer:
    def __call__(self, texts, **kwargs):
        return {"input_ids": [[text] for text in texts]}

    def convert_ids_to_tokens(self, ids):
        return ids

    def convert_tokens_to_ids(self, tokens):
        return tokens

    def batch_decode(self, rows, **kwargs):
        return [row[0] for row in rows]


class FakeTranslator:
    def __init__(self, pair):
        self.pair = pair

    def translate_batch(self, rows, **kwargs):
        src, tgt = self.pair
        return [SimpleNamespace(hypotheses=[[f"{src}>{tgt}:{row[0]}"]]) for row in rows]


def fake_pair(src, tgt):
    return FakeTranslator((src, tgt)), FakeTokenizer(), threading.Lock()


class OpusTests(unittest.TestCase):
    def test_direct_route(self):
        self.assertEqual(server.translation_route("bn", "en"), [("bn", "en")])

    def test_bridge_route(self):
        self.assertEqual(server.translation_route("fr", "bn"), [("fr", "en"), ("en", "bn")])

    def test_all_advertised_pairs_have_route(self):
        for src in server.ENABLED_LANGS:
            for tgt in server.ENABLED_LANGS:
                if tgt not in server.BETTER_ONLY_TARGETS or src == tgt:
                    self.assertLessEqual(len(server.translation_route(src, tgt)), 2)

    def test_unsupported_not_advertised_or_routed(self):
        self.assertNotIn("th", [item["code"] for item in server.get_languages()])
        with self.assertRaises(HTTPException) as err:
            server.translation_route("th", "en")
        self.assertEqual(err.exception.status_code, 400)

    def test_same_language_preserved(self):
        self.assertEqual(server.translate_segments(["Keep this."], "en", "en"), ["Keep this."])

    @patch.object(server, "get_opus_pair", side_effect=fake_pair)
    def test_bridge_runs_two_passes_and_bengali_target_token(self, get_pair):
        out = server.translate_segments(["Bonjour"], "fr", "bn")
        self.assertEqual(out, ["en>bn:>>ben<< fr>en:Bonjour"])
        self.assertEqual(get_pair.call_count, 2)

    @patch.object(server, "get_opus_pair", return_value=None)
    def test_cold_bridge_prepares_both_legs_no_fallback(self, get_pair):
        with self.assertRaises(HTTPException) as err:
            server.translate_segments(["Bonjour"], "fr", "bn")
        self.assertEqual(err.exception.status_code, 503)
        self.assertEqual(err.exception.headers["Retry-After"], "15")
        self.assertEqual(get_pair.call_count, 2)

    @patch.object(server, "get_opus_pair", side_effect=RuntimeError("inference unavailable"))
    def test_literal_links_need_no_model(self, _):
        value = "https://example.org/path\nhello@example.org\n123"
        self.assertEqual(server.translate_plain_text(value, "fr", "en"), value)

    @patch.object(server, "get_opus_pair", side_effect=fake_pair)
    def test_inline_links_and_line_breaks_preserved(self, _):
        out = server.translate_plain_text("Bonjour https://example.org/a?q=1\nContact hello@example.org", "fr", "en")
        self.assertIn("https://example.org/a?q=1\n", out)
        self.assertIn("hello@example.org", out)
        self.assertIn("fr>en:Bonjour", out)

    @patch.object(server, "get_opus_pair", side_effect=fake_pair)
    def test_html_attributes_preserved(self, _):
        out = server.translate_html('<p>Bonjour <a href="https://example.org">Contact</a></p><img src="cid:logo">', "fr", "en")
        self.assertIn('href="https://example.org"', out)
        self.assertIn('src="cid:logo"', out)
        self.assertIn("fr&gt;en:Bonjour", out)

    @patch.object(server, "get_opus_pair", side_effect=fake_pair)
    def test_plain_request_returns_compatible_response(self, _):
        client = TestClient(server.app)
        res = client.post("/translate", json={"q": "Bonjour", "source": "fr", "target": "en"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"translatedText": "fr>en:Bonjour"})

    def test_unknown_source_is_not_silently_english(self):
        client = TestClient(server.app)
        res = client.post("/translate", json={"q": "hello", "source": "xx", "target": "en"})
        self.assertEqual(res.status_code, 400)

    @patch.object(server, "detector", None)
    def test_auto_detection_failure_requires_source(self):
        res = TestClient(server.app).post("/translate", json={"q": "Hi", "target": "fr"})
        self.assertEqual(res.status_code, 400)

    def test_api_key_and_character_limit_still_enforced(self):
        client = TestClient(server.app)
        with patch.object(server, "API_KEY", "test-only"):
            self.assertEqual(client.post("/translate", json={"q": "Bonjour", "source": "fr", "target": "en"}).status_code, 403)
        with patch.object(server, "CHAR_LIMIT", 3):
            self.assertEqual(client.post("/translate", json={"q": "Bonjour", "source": "fr", "target": "en"}).status_code, 400)

    def test_models_are_pinned_and_commercial_licences_reviewed(self):
        for model in server.OPUS_MODELS.values():
            spec = server.MODEL_MANIFEST[model]
            self.assertIn(spec["license"], {"apache-2.0", "cc-by-4.0"})
            self.assertRegex(spec["revision"], r"^[a-f0-9]{40}$")

    def test_cache_directory_uses_revision_not_legacy_weights(self):
        self.assertIn(server.MODEL_MANIFEST[server.OPUS_MODELS[("bn", "en")]]["revision"][:12], server._opus_dir("bn", "en"))

    def test_preparation_pins_revision_and_publishes_licence_atomically(self):
        with tempfile.TemporaryDirectory() as tmp:
            snapshot = Path(tmp, "snapshot")
            snapshot.mkdir()
            (snapshot / "README.md").write_text("Upstream credit")
            models = Path(tmp, "models")
            pair = ("bn", "en")
            model = server.OPUS_MODELS[pair]
            tok = SimpleNamespace(save_pretrained=lambda directory: Path(directory, "tokenizer_config.json").write_text("{}"))
            def converted(command, **kwargs):
                Path(command[command.index("--output_dir") + 1], "model.bin").write_bytes(b"test model")
            with patch.object(server, "MODEL_DIR", str(models)), patch.object(server, "snapshot_download", return_value=str(snapshot)) as download, patch.object(server.subprocess, "run", side_effect=converted), patch.object(server.AutoTokenizer, "from_pretrained", return_value=tok):
                server._prepare_opus_bg(pair, model)
                directory = Path(server._opus_dir(*pair))
                self.assertEqual(download.call_args.kwargs["revision"], server.MODEL_MANIFEST[model]["revision"])
                self.assertEqual(json.loads((directory / "ready.json").read_text()), server.MODEL_MANIFEST[model])
                self.assertIn("Apache License", (directory / "MODEL-LICENSE.txt").read_text())
                self.assertEqual((directory / "README.md").read_text(), "Upstream credit")
                self.assertTrue((directory / "ZINQ-MODEL-NOTICE.md").exists())

    def test_preparation_failure_never_publishes_partial_model(self):
        pair = ("bn", "en")
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, "MODEL_DIR", tmp), patch.object(server, "snapshot_download", side_effect=RuntimeError("download failed")):
            server._prepare_opus_bg(pair, server.OPUS_MODELS[pair])
            self.assertFalse(Path(server._opus_dir(*pair), "ready.json").exists())
            self.assertIn(pair, server.opus_failed)
            self.assertEqual(list(Path(tmp).iterdir()), [])
        server.opus_failed.pop(pair, None)

    def test_failed_preparation_is_retried_later(self):
        pair = ("bn", "en")
        self.addCleanup(server.opus_failed.pop, pair, None)
        self.addCleanup(server.opus_preparing.discard, pair)
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, "MODEL_DIR", tmp), patch.object(server.threading, "Thread") as thread:
            server.opus_failed[pair] = server.time.monotonic()
            with self.assertRaises(HTTPException):
                server.get_opus_pair(*pair)
            thread.assert_not_called()
            server.opus_failed[pair] -= server.FAILED_RETRY_SECONDS + 1
            self.assertIsNone(server.get_opus_pair(*pair))
            thread.assert_called_once()

    def test_preload_covers_every_enabled_direction_and_survives_a_failure(self):
        seen = []

        def load(src, tgt):
            seen.append((src, tgt))
            if len(seen) == 1:
                raise HTTPException(status_code=503)
            return fake_pair(src, tgt)

        with patch.object(server, "get_opus_pair", side_effect=load):
            server.preload_models()
        self.assertEqual(set(seen), set(server.OPUS_MODELS))


if __name__ == "__main__":
    unittest.main()
