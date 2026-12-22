import os
import json
import tempfile
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from typing import Any

import ctranslate2
import uvicorn
from fastapi import FastAPI, HTTPException
from lingua import IsoCode639_1, LanguageDetectorBuilder
from lxml import html as lxml_html
from pydantic import BaseModel
from transformers import AutoTokenizer
from huggingface_hub import snapshot_download

MODEL_DIR = os.environ.get("MODEL_DIR", "/models")
CHAR_LIMIT = int(os.environ.get("LT_CHAR_LIMIT", "50000"))
THREADS = int(os.environ.get("LT_THREADS", "2"))
INTER_THREADS = int(os.environ.get("LT_INTER_THREADS", "2"))
BEAM_SIZE = int(os.environ.get("LT_BEAM_SIZE", "1"))
BATCH_TOKENS = int(os.environ.get("LT_BATCH_TOKENS", "2048"))
API_KEY = os.environ.get("LT_API_KEY", "").strip()

# ISO 639-1 -> (Display Name, Lingua IsoCode639_1)
LANGUAGES: dict[str, tuple[str, IsoCode639_1 | None]] = {
    "en": ("English", IsoCode639_1.EN),
    "es": ("Spanish", IsoCode639_1.ES),
    "fr": ("French", IsoCode639_1.FR),
    "de": ("German", IsoCode639_1.DE),
    "pt": ("Portuguese", IsoCode639_1.PT),
    "it": ("Italian", IsoCode639_1.IT),
    "ar": ("Arabic", IsoCode639_1.AR),
    "zh": ("Chinese", IsoCode639_1.ZH),
    "hi": ("Hindi", IsoCode639_1.HI),
    "bn": ("Bengali", IsoCode639_1.BN),
    "ja": ("Japanese", IsoCode639_1.JA),
    "ko": ("Korean", IsoCode639_1.KO),
    "ru": ("Russian", IsoCode639_1.RU),
    "nl": ("Dutch", IsoCode639_1.NL),
    "pl": ("Polish", IsoCode639_1.PL),
    "tr": ("Turkish", IsoCode639_1.TR),
    "vi": ("Vietnamese", IsoCode639_1.VI),
    "id": ("Indonesian", IsoCode639_1.ID),
    "th": ("Thai", IsoCode639_1.TH),
    "uk": ("Ukrainian", IsoCode639_1.UK),
}

SKIP_HTML_TAGS = frozenset({"script", "style", "head", "noscript", "svg", "code", "pre", "title"})
URL_OR_EMAIL_RE = re.compile(r"^(https?://\S+|\S+@\S+\.\S+|[\d\s.,:/+\-()%$€£¥]+)$")
INLINE_TOKEN_RE = re.compile(
    r"(\(\s*https?://[^)]+\)|\[\s*https?://[^\]]+\]|https?://[^\s<>\"')\]}]+|www\.[^\s<>\"')\]}]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})",
    re.IGNORECASE,
)
SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।。！？])\s+")


def parse_enabled_langs() -> list[str]:
    raw = os.environ.get("LT_LOAD_ONLY", "en,es,fr,de,pt,it,ar,zh,hi,bn").strip()
    if not raw:
        return list(LANGUAGES.keys())
    codes = list(dict.fromkeys(c.strip().lower() for c in raw.split(",") if c.strip().lower() in LANGUAGES))
    # English is the bridge, not an extra target when explicitly disabled.
    return codes or ["en", "es", "fr", "de"]


CONFIGURED_LANGS = parse_enabled_langs()

detector: Any = None

# Commercially permitted OPUS-MT models. Exact revisions and licences are reviewed
# in models.json; there is deliberately no general-purpose model fallback.
OPUS_MODELS: dict[tuple[str, str], str] = {
    ("en", "es"): "Helsinki-NLP/opus-mt-en-es",
    ("es", "en"): "Helsinki-NLP/opus-mt-es-en",
    ("en", "fr"): "Helsinki-NLP/opus-mt-en-fr",
    ("fr", "en"): "Helsinki-NLP/opus-mt-fr-en",
    ("en", "de"): "Helsinki-NLP/opus-mt-en-de",
    ("de", "en"): "Helsinki-NLP/opus-mt-de-en",
    ("en", "it"): "Helsinki-NLP/opus-mt-en-it",
    ("it", "en"): "Helsinki-NLP/opus-mt-it-en",
    ("en", "pt"): "Helsinki-NLP/opus-mt-tc-big-en-pt",
    ("pt", "en"): "Helsinki-NLP/opus-mt-ROMANCE-en",
    ("en", "ar"): "Helsinki-NLP/opus-mt-en-ar",
    ("ar", "en"): "Helsinki-NLP/opus-mt-ar-en",
    ("en", "zh"): "Helsinki-NLP/opus-mt-en-zh",
    ("zh", "en"): "Helsinki-NLP/opus-mt-zh-en",
    ("en", "hi"): "Helsinki-NLP/opus-mt-en-hi",
    ("hi", "en"): "Helsinki-NLP/opus-mt-hi-en",
    ("en", "bn"): "shhossain/opus-mt-en-to-bn",
    ("bn", "en"): "Helsinki-NLP/opus-mt-bn-en",
}
ENABLED_LANGS = [c for c in CONFIGURED_LANGS if c == "en" or ((c, "en") in OPUS_MODELS and ("en", c) in OPUS_MODELS)]
MODEL_MANIFEST = json.loads(Path(__file__).with_name("models.json").read_text())
# Each loaded model takes about 150 MB; all 18 would crowd the container's memory limit.
# Reloading a prepared one takes well under a second.
OPUS_CACHE_MAX = max(2, int(os.environ.get("LT_MODEL_CACHE", "6")))
# Prepare every enabled direction at startup instead of on a reader's first click.
PRELOAD = os.environ.get("LT_PRELOAD", "0") == "1"
# A failed direction is tried again after this long, not only after a restart.
FAILED_RETRY_SECONDS = 600
opus_cache: OrderedDict[tuple[str, str], tuple[ctranslate2.Translator, Any, threading.Lock]] = OrderedDict()
opus_cache_lock = threading.Lock()
opus_preparing: set[tuple[str, str]] = set()
opus_failed: dict[tuple[str, str], float] = {}
# Conversion may temporarily load full-precision weights: prepare one at a time.
opus_prepare_lock = threading.Lock()
opus_load_lock = threading.Lock()


def translation_route(src: str, tgt: str) -> list[tuple[str, str]]:
    if src not in ENABLED_LANGS or tgt not in ENABLED_LANGS:
        raise HTTPException(status_code=400, detail="Unsupported language pair")
    if src == tgt:
        return []
    if (src, tgt) in OPUS_MODELS:
        return [(src, tgt)]
    route = [(src, "en"), ("en", tgt)]
    if all(pair in OPUS_MODELS for pair in route):
        return route
    raise HTTPException(status_code=400, detail="Unsupported language pair")


def _opus_dir(src: str, tgt: str) -> str:
    revision = MODEL_MANIFEST[OPUS_MODELS[(src, tgt)]]["revision"]
    return os.path.join(MODEL_DIR, f"opus-{src}-{tgt}-{revision[:12]}-int8")


def _prepare_opus_bg(pair: tuple[str, str], model_id: str) -> None:
    out_dir = _opus_dir(*pair)
    temporary = None
    download = None
    try:
        spec = MODEL_MANIFEST[model_id]
        if spec["license"] not in {"apache-2.0", "cc-by-4.0"}:
            raise ValueError("Unreviewed model licence")
        with opus_prepare_lock:
            os.makedirs(MODEL_DIR, exist_ok=True)
            temporary = tempfile.mkdtemp(prefix=".opus-", dir=MODEL_DIR)
            # The original weights (about 300 MB each) are only needed for the conversion.
            download = tempfile.mkdtemp(prefix="opus-download-")
            print(f"[translate] Preparing OPUS-MT {pair[0]}->{pair[1]}", flush=True)
            snapshot = snapshot_download(
                repo_id=model_id, revision=spec["revision"], cache_dir=download,
                allow_patterns=["*.json", "*.spm", "*.model", "*.safetensors",
                                "pytorch_model.bin", "README.md", "LICENSE*", "NOTICE*"],
            )
            subprocess.run(
                ["ct2-transformers-converter", "--model", snapshot,
                 "--output_dir", temporary, "--quantization", "int8", "--force"],
                check=True,
            )
            tok = AutoTokenizer.from_pretrained(snapshot, local_files_only=True, trust_remote_code=False)
            tok.save_pretrained(temporary)
            # Keep the upstream card/licence beside the converted weights.
            for name in os.listdir(snapshot):
                if name == "README.md" or name.startswith(("LICENSE", "NOTICE")):
                    shutil.copy2(os.path.join(snapshot, name), temporary)
            licence_name = "Apache-2.0.txt" if spec["license"] == "apache-2.0" else "CC-BY-4.0.txt"
            shutil.copy2(Path(__file__).with_name("licenses") / licence_name, Path(temporary, "MODEL-LICENSE.txt"))
            shutil.copy2(Path(__file__).with_name("NOTICE.md"), Path(temporary, "ZINQ-MODEL-NOTICE.md"))
            Path(temporary, "ready.json").write_text(json.dumps(spec))
            os.replace(temporary, out_dir)
            temporary = None
            with opus_cache_lock:
                opus_failed.pop(pair, None)
            print(f"[translate] OPUS-MT {pair[0]}->{pair[1]} ready", flush=True)
    except Exception as exc:
        print(f"[translate] OPUS-MT {pair[0]}->{pair[1]} preparation failed: {type(exc).__name__}", flush=True)
        with opus_cache_lock:
            opus_failed[pair] = time.monotonic()
    finally:
        if temporary:
            shutil.rmtree(temporary, ignore_errors=True)
        if download:
            shutil.rmtree(download, ignore_errors=True)
        with opus_cache_lock:
            opus_preparing.discard(pair)


def get_opus_pair(src: str, tgt: str) -> tuple[ctranslate2.Translator, Any, threading.Lock] | None:
    pair = (src, tgt)
    model_id = OPUS_MODELS.get(pair)
    if not model_id:
        return None
    # Serialize cold loads so concurrent subject/body requests cannot load duplicate models.
    with opus_load_lock:
        with opus_cache_lock:
            if time.monotonic() - opus_failed.get(pair, float("-inf")) < FAILED_RETRY_SECONDS:
                raise HTTPException(status_code=503, detail="Translation model unavailable; contact the administrator")
            cached = opus_cache.get(pair)
            if cached is not None:
                opus_cache.move_to_end(pair)
                return cached
        out_dir = _opus_dir(src, tgt)
        ready = Path(out_dir, "ready.json")
        if ready.exists() and json.loads(ready.read_text()) == MODEL_MANIFEST[model_id]:
            try:
                with opus_cache_lock:
                    while len(opus_cache) >= OPUS_CACHE_MAX:
                        opus_cache.popitem(last=False)
                tr = ctranslate2.Translator(out_dir, device="cpu", intra_threads=THREADS, inter_threads=INTER_THREADS)
                tok = AutoTokenizer.from_pretrained(out_dir, local_files_only=True, trust_remote_code=False)
                entry = (tr, tok, threading.Lock())
                with opus_cache_lock:
                    opus_cache[pair] = entry
                return entry
            except Exception as exc:
                print(f"[translate] OPUS-MT loading failed: {type(exc).__name__}", flush=True)
                with opus_cache_lock:
                    opus_failed[pair] = time.monotonic()
                raise HTTPException(status_code=503, detail="Translation model unavailable") from exc
        with opus_cache_lock:
            if pair not in opus_preparing:
                opus_preparing.add(pair)
                threading.Thread(target=_prepare_opus_bg, args=(pair, model_id), daemon=True).start()
        return None


def preload_models() -> None:
    """Prepare every direction for the enabled languages; the last ones stay loaded."""
    pairs = [p for p in OPUS_MODELS if p[0] in ENABLED_LANGS and p[1] in ENABLED_LANGS]
    usable = 0
    for pair in pairs:
        try:
            if get_opus_pair(*pair) is None:
                # get_opus_pair started the preparation; wait for it before the next one.
                while pair in opus_preparing:
                    time.sleep(0.5)
                get_opus_pair(*pair)
            usable += 1
        except HTTPException:
            continue  # Already logged; requests retry it later.
    print(f"[translate] {usable} of {len(pairs)} directions ready", flush=True)


def init_runtime() -> None:
    global detector
    for model_id in OPUS_MODELS.values():
        spec = MODEL_MANIFEST[model_id]
        if spec["license"] not in {"apache-2.0", "cc-by-4.0"} or not re.fullmatch(r"[a-f0-9]{40}", spec["revision"]):
            raise RuntimeError("Unreviewed OPUS-MT model")
    iso_codes = [LANGUAGES[c][1] for c in ENABLED_LANGS]
    detector = (LanguageDetectorBuilder.from_iso_codes_639_1(*iso_codes).build()
                if len(iso_codes) >= 2 else LanguageDetectorBuilder.from_all_languages().build())
    print(f"[translate] OPUS-MT ready ({THREADS} threads), langs={ENABLED_LANGS}", flush=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_runtime()
    if PRELOAD:
        threading.Thread(target=preload_models, daemon=True).start()
    yield


app = FastAPI(title="Zinq Translate", lifespan=lifespan)


class TranslateRequest(BaseModel):
    q: str
    source: str = "auto"
    target: str
    format: str = "text"
    api_key: str | None = None


class DetectRequest(BaseModel):
    q: str
    api_key: str | None = None


def check_key(api_key: str | None) -> None:
    if API_KEY and api_key != API_KEY:
        raise HTTPException(status_code=403, detail="Invalid API key")


def detect_lang_sync(text: str) -> tuple[str, float] | None:
    if not detector or not text.strip():
        return None
    sample = re.sub(r"\s+", " ", text).strip()[:1000]
    if len(sample) < 6:
        return None
    confidences = detector.compute_language_confidence_values(sample)
    if not confidences:
        return None
    top = confidences[0]
    code = top.language.iso_code_639_1.name.lower()
    return code, round(top.value * 100.0, 2)


def chunk_text_for_model(text: str, max_chars: int = 700) -> list[str]:
    """Split long paragraphs into short prose chunks for bilingual models."""
    if len(text) <= max_chars:
        return [text]
    sentences = SENTENCE_SPLIT_RE.split(text)
    chunks: list[str] = []
    cur = ""
    for sent in sentences:
        if not sent:
            continue
        if len(cur) + len(sent) + 1 <= max_chars:
            cur = f"{cur} {sent}".strip() if cur else sent
        else:
            if cur:
                chunks.append(cur)
            if len(sent) <= max_chars:
                cur = sent
            else:
                for i in range(0, len(sent), max_chars):
                    chunks.append(sent[i : i + max_chars])
                cur = ""
    if cur:
        chunks.append(cur)
    return chunks or [text]


def should_skip_segment(seg: str) -> bool:
    s = seg.strip()
    if not s or URL_OR_EMAIL_RE.match(s):
        return True
    return not any(ch.isalpha() for ch in s)


def translate_segments(segments: list[str], source_code: str, target_code: str) -> list[str]:
    if not segments or source_code == target_code:
        return segments
    if source_code not in LANGUAGES or target_code not in LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language pair: {source_code} -> {target_code}")

    route = translation_route(source_code, target_code)

    # Split each segment around inline URLs/emails so links are never translated,
    # then flatten and deduplicate prose chunks while tracking boundaries.
    flat_chunks: list[str] = []
    chunk_to_idx: dict[str, int] = {}
    # Each segment is a list of (is_literal, literal_text_or_None, lead_ws, chunk_indices, trail_ws)
    segment_plans: list[list[tuple[bool, str, str, list[int], str]]] = []

    for seg in segments:
        if should_skip_segment(seg):
            segment_plans.append([(True, seg, "", [], "")])
            continue
        raw_parts = INLINE_TOKEN_RE.split(seg)
        plan: list[tuple[bool, str, str, list[int], str]] = []
        for i, part in enumerate(raw_parts):
            if not part:
                continue
            # Odd indices are matched URLs/emails; even indices without letters are punctuation/spaces.
            if i % 2 == 1 or not any(ch.isalpha() for ch in part):
                plan.append((True, part, "", [], ""))
                continue
            lead = part[: len(part) - len(part.lstrip())]
            trail = part[len(part.rstrip()) :]
            core = part.strip()
            chunks = chunk_text_for_model(core)
            indices: list[int] = []
            for ch in chunks:
                idx = chunk_to_idx.get(ch)
                if idx is None:
                    idx = len(flat_chunks)
                    chunk_to_idx[ch] = idx
                    flat_chunks.append(ch)
                indices.append(idx)
            plan.append((False, "", lead, indices, trail))
        segment_plans.append(plan)

    if not flat_chunks:
        return segments

    # Start preparation of both bridge legs before reporting a temporary failure.
    entries = [get_opus_pair(src, tgt) for src, tgt in route]
    if any(entry is None for entry in entries):
        raise HTTPException(status_code=503, detail="Translation model is preparing; try again shortly", headers={"Retry-After": "15"})
    translated_chunks = flat_chunks
    for (src, tgt), opus in zip(route, entries):
        try:
            op_tr, op_tok, op_lock = opus
            with op_lock:
                # The Bengali fine-tune inherits a multilingual target vocabulary.
                inputs = [f">>ben<< {text}" for text in translated_chunks] if (src, tgt) == ("en", "bn") else translated_chunks
                encoded = op_tok(inputs, truncation=False)
                if any(len(ids) > 450 for ids in encoded["input_ids"]):
                    raise HTTPException(status_code=400, detail="Text segment is too long for translation")
                tokenized = [op_tok.convert_ids_to_tokens(ids) for ids in encoded["input_ids"]]
                max_inp_len = max((len(t) for t in tokenized), default=16)
                results = op_tr.translate_batch(
                    tokenized, beam_size=BEAM_SIZE, max_batch_size=BATCH_TOKENS,
                    batch_type="tokens", max_decoding_length=min(480, max(32, max_inp_len * 2 + 16)),
                    no_repeat_ngram_size=3,
                )
                out_ids = [op_tok.convert_tokens_to_ids(res.hypotheses[0]) for res in results]
                translated_chunks = op_tok.batch_decode(out_ids, skip_special_tokens=True)
        except HTTPException:
            raise
        except Exception as exc:
            print(f"[translate] OPUS-MT inference failed: {type(exc).__name__}", flush=True)
            raise HTTPException(status_code=503, detail="Translation is unavailable right now") from exc

    out: list[str] = []
    for plan in segment_plans:
        rebuilt: list[str] = []
        for is_lit, lit, lead, indices, trail in plan:
            if is_lit:
                rebuilt.append(lit)
            else:
                joined = " ".join(translated_chunks[i] for i in indices)
                rebuilt.append(f"{lead}{joined}{trail}")
        out.append("".join(rebuilt))
    return out


def translate_plain_text(text: str, source_code: str, target_code: str) -> str:
    # Split around multi-line parenthesized/bracketed URLs and emails before line-splitting
    # so wrapped links (e.g. "(https://...\nutm_content=...)") are never translated.
    raw_parts = INLINE_TOKEN_RE.split(text)
    part_lines: list[list[str]] = []
    segments: list[str] = []
    line_refs: list[tuple[int, int, str]] = []

    for i, part in enumerate(raw_parts):
        if not part:
            continue
        if i % 2 == 1 or not any(ch.isalpha() for ch in part):
            part_lines.append([part])
            continue
        lines = part.split("\n")
        p_idx = len(part_lines)
        part_lines.append(lines)
        for l_idx, line in enumerate(lines):
            core = line.strip()
            if core and any(ch.isalpha() for ch in core):
                lead = line[: len(line) - len(line.lstrip())]
                line_refs.append((p_idx, l_idx, lead))
                segments.append(core)

    if not segments:
        return text
    translated = translate_segments(segments, source_code, target_code)
    for (p_idx, l_idx, lead), tr in zip(line_refs, translated):
        part_lines[p_idx][l_idx] = f"{lead}{tr}"
    return "".join("\n".join(lines) for lines in part_lines)


def translate_html(raw_html: str, source_code: str, target_code: str) -> str:
    try:
        doc = lxml_html.fromstring(raw_html)
    except Exception:
        return translate_plain_text(raw_html, source_code, target_code)

    # Collect (element, attr_name, lead_ws, core_text, trail_ws)
    slots: list[tuple[Any, str, str, str, str]] = []

    def walk(el: Any) -> None:
        tag = el.tag.lower() if isinstance(el.tag, str) else ""
        if tag in SKIP_HTML_TAGS:
            return
        if el.text and el.text.strip():
            lead = el.text[: len(el.text) - len(el.text.lstrip())]
            trail = el.text[len(el.text.rstrip()) :]
            core = el.text.strip()
            if not should_skip_segment(core):
                slots.append((el, "text", lead, core, trail))
        for child in el:
            walk(child)
            if child.tail and child.tail.strip():
                lead = child.tail[: len(child.tail) - len(child.tail.lstrip())]
                trail = child.tail[len(child.tail.rstrip()) :]
                core = child.tail.strip()
                if not should_skip_segment(core):
                    slots.append((child, "tail", lead, core, trail))

    walk(doc)
    if not slots:
        return raw_html

    translated = translate_segments([s[3] for s in slots], source_code, target_code)
    for (el, attr, lead, _core, trail), tr in zip(slots, translated):
        setattr(el, attr, f"{lead}{tr}{trail}")

    return lxml_html.tostring(doc, encoding="unicode")


@app.get("/languages")
def get_languages() -> list[dict[str, str]]:
    return [
        {"code": code, "name": LANGUAGES[code][0]}
        for code in ENABLED_LANGS
        if code in LANGUAGES
    ]


@app.post("/detect")
def detect(req: DetectRequest) -> list[dict[str, Any]]:
    check_key(req.api_key)
    res = detect_lang_sync(req.q)
    if not res:
        return []
    return [{"language": res[0], "confidence": res[1]}]


@app.post("/translate")
def translate(req: TranslateRequest) -> dict[str, Any]:
    check_key(req.api_key)
    if len(req.q) > CHAR_LIMIT:
        raise HTTPException(status_code=400, detail=f"Text exceeds {CHAR_LIMIT} character limit")

    target = req.target.strip().lower()
    if target not in ENABLED_LANGS:
        raise HTTPException(status_code=400, detail=f"Unsupported target language: {target}")

    source = req.source.strip().lower()
    detected: dict[str, Any] | None = None
    if not source or source == "auto":
        sample = re.sub(r"<[^>]+>", " ", req.q) if req.format == "html" else req.q
        det = detect_lang_sync(sample)
        if det:
            source = det[0]
            detected = {"language": det[0], "confidence": det[1]}
        else:
            raise HTTPException(status_code=400, detail="Could not detect the source language; choose it explicitly")

    if source not in ENABLED_LANGS:
        raise HTTPException(status_code=400, detail="Unsupported source language")

    if source == target:
        same_resp: dict[str, Any] = {"translatedText": req.q}
        if detected:
            same_resp["detectedLanguage"] = detected
        return same_resp

    if req.format == "html":
        out = translate_html(req.q, source, target)
    else:
        out = translate_plain_text(req.q, source, target)

    resp: dict[str, Any] = {"translatedText": out}
    if detected:
        resp["detectedLanguage"] = detected
    return resp


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=5000, log_level="warning")
