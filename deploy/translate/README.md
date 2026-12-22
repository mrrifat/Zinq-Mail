# Self-hosted OPUS-MT translation

The existing `libretranslate` service name, `/languages`, `/detect`, `/translate`, `LIBRETRANSLATE_URL` and `ZINQ_TRANSLATE_LANGS` are unchanged. The webmail uses the browser's own translator only when its language pack is already on the device; otherwise this service translates, and the browser (with a download) is the fallback. No NLLB or M2M model is loaded, downloaded or used as a fallback. Never enable Azure on the hosted service: it sends message content off-site.

## Supported languages

The current reviewed catalogue supports English, Spanish, French, German, Portuguese, Italian, Arabic, Chinese, Hindi and Bengali in both directions. Non-English pairs bridge through English (for example French → English → Bengali), which costs two passes and can reduce quality. Other configured language codes are not advertised until commercially permitted models are reviewed and added.

## Model preparation and memory

With `LT_PRELOAD=1` (set in `docker-compose.yml`) every direction is prepared in the background at startup. The first start downloads and converts the pinned weights; later starts reuse the volume. A direction that isn't ready yet returns HTTP 503 with Retry-After. Only one conversion runs at a time, downloads are deleted after conversion, and up to six models stay in memory (`LT_MODEL_CACHE`; about 150 MB each, so keep `mem_limit` in step). No partial or legacy model directory is loaded. A failed preparation is retried on request after 10 minutes; inspect the container log. PyTorch is only used for conversion and is pinned, because newer releases refuse the older weight files; run a real conversion of every model before raising it.

## Deployment (operator action, not run by this change)

From the existing checkout, deploy main through the normal reviewed deployment script. Ensure it rebuilds both the web and libretranslate services; if the script only rebuilds web, explicitly run `docker compose build libretranslate` and `docker compose up -d --no-deps libretranslate`. Do not run `down -v`, remove volumes or delete user data. The existing model volume is retained; new models have revision-qualified directories. Old NLLB files are ignored, not removed automatically.

Check `/languages` from the private Docker network, then prewarm the language directions you need by POSTing synthetic, non-user text to `/translate` with explicit source/target. Retry while preparation returns 503. Test Bengali in both directions and a non-English bridge. Confirm the response before opening real mail. Downloads go to Hugging Face; email text is never sent there.

The web cache uses `libretranslate:opus-mt-v1` instead of the old `:v2` key. Old translations are ignored and replaced only when the user requests them. No mail or bulk cache rows are deleted. Rollback is not licence-safe if it reintroduces NLLB; disable server translation instead.

## Checks

Run `python -m unittest discover -s deploy/translate -p 'test_*.py'`. These tests substitute inference to check routing, endpoint failures, HTML/link preservation and pinned model policy without downloading weights. Real language-quality/CPU checks are separate and must use the production inference dependencies plus synthetic text. See NOTICE.md for attribution and licences.
