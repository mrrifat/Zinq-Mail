# Self-hosted OPUS-MT translation

The existing `libretranslate` service name, `/languages`, `/detect`, `/translate`, `LIBRETRANSLATE_URL` and `ZINQ_TRANSLATE_LANGS` are unchanged. Browser translation remains first. No NLLB or M2M model is loaded, downloaded or used as a fallback. Never enable Azure on the hosted service: it sends message content off-site.

## Supported languages

The current reviewed catalogue supports English, Spanish, French, German, Portuguese, Italian, Arabic, Chinese, Hindi and Bengali in both directions. Non-English pairs bridge through English (for example French → English → Bengali), which costs two passes and can reduce quality. Other configured language codes are not advertised until commercially permitted models are reviewed and added.

## Model preparation and memory

Models are prepared lazily on first use. The first request returns HTTP 503 with Retry-After while the pinned weights download and convert. Retry after preparation completes. Both bridge legs start preparing together. Only one conversion runs at a time and at most two models are cached in memory. No partial or legacy model directory is loaded. A failed preparation remains unavailable until service restart; inspect the container log before retrying. Conversion uses CPU PyTorch; production still uses int8 CTranslate2 inference.

## Deployment (operator action, not run by this change)

From the existing checkout, deploy main through the normal reviewed deployment script. Ensure it rebuilds both the web and libretranslate services; if the script only rebuilds web, explicitly run `docker compose build libretranslate` and `docker compose up -d --no-deps libretranslate`. Do not run `down -v`, remove volumes or delete user data. The existing model volume is retained; new models have revision-qualified directories. Old NLLB files are ignored, not removed automatically.

Check `/languages` from the private Docker network, then prewarm the language directions you need by POSTing synthetic, non-user text to `/translate` with explicit source/target. Retry while preparation returns 503. Test Bengali in both directions and a non-English bridge. Confirm the response before opening real mail. Downloads go to Hugging Face; email text is never sent there.

The web cache uses `libretranslate:opus-mt-v1` instead of the old `:v2` key. Old translations are ignored and replaced only when the user requests them. No mail or bulk cache rows are deleted. Rollback is not licence-safe if it reintroduces NLLB; disable server translation instead.

## Checks

Run `python -m unittest discover -s deploy/translate -p 'test_*.py'`. These tests substitute inference to check routing, endpoint failures, HTML/link preservation and pinned model policy without downloading weights. Real language-quality/CPU checks are separate and must use the production inference dependencies plus synthetic text. See NOTICE.md for attribution and licences.
