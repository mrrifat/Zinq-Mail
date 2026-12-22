# Self-hosted email translation

One model, Hy-MT3 1.8B (`engine.py`, about 1.3 GB on disk and 2 GB of memory), translates between all supported languages. The service is still called `libretranslate`, and `/languages`, `/detect`, `/translate`, `LIBRETRANSLATE_URL` and `ZINQ_TRANSLATE_LANGS` work as before. Mail text never leaves the server; never enable Azure on the hosted service, because it sends message content off-site. Encrypted mailboxes can't be read by the server, so there the reader's browser translates.

Languages: English, Spanish, French, German, Portuguese, Italian, Arabic, Chinese, Hindi, Bengali, Japanese, Korean, Russian, Dutch, Polish, Turkish, Vietnamese and Indonesian.

## How a request works

The model writes roughly five to ten tokens a second. The first `POST /translate` (`q`, optional `subject`, `source`, `target`, `format`) starts the work and answers `{"pending": true, "done", "total"}`; repeating it adds `partial` (what is written so far, the rest original) and finally returns `translatedText` and `translatedSubject`. Work nobody asks about for 10 seconds is dropped. Several emails take turns, and the one with the least translated goes first. After 20,000 characters (`LT_TRANSLATE_CHARS`) the rest of an email stays in its own language. HTTP 503 means the model isn't ready yet, too many emails are waiting, or it failed. `GET /ready` says whether the model is loaded.

`runs.py` joins the text around bold, links and other inline tags into one run, so the model sees whole paragraphs. Formatted parts go in as `<x1>...</x1>` and come back in their new place. If one is lost, or an address changes, that text is translated part by part instead.

## Choosing the model

Compared on 22 December 2026 on the server's kind of processor: Hy-MT3 1.8B leads the other models of its size in its technical report (arXiv 2611.27673). Hy-MT3 7B is clearly better but three times slower, and it needs 6 to 8 GB of memory. Try it first if the server gets bigger.

## Checks

Run `python -m unittest discover -s deploy/translate -p 'test_*.py'`; the tests use a fake model. Check language quality and speed separately with the real one, and only with made-up text. See NOTICE.md for the licence.
