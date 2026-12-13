import os
import re
import shutil
import subprocess
import threading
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

MODEL_ID = os.environ.get("NLLB_MODEL_ID", "facebook/nllb-200-distilled-600M")
MODEL_DIR = os.environ.get("MODEL_DIR", "/models/nllb-200-distilled-600m-int8")
CHAR_LIMIT = int(os.environ.get("LT_CHAR_LIMIT", "50000"))
THREADS = int(os.environ.get("LT_THREADS", "2"))
INTER_THREADS = int(os.environ.get("LT_INTER_THREADS", "2"))
BEAM_SIZE = int(os.environ.get("LT_BEAM_SIZE", "1"))
BATCH_TOKENS = int(os.environ.get("LT_BATCH_TOKENS", "2048"))
API_KEY = os.environ.get("LT_API_KEY", "").strip()

# ISO 639-1 -> (NLLB Flores-200 code, Display Name, Lingua IsoCode639_1)
LANGUAGES: dict[str, tuple[str, str, IsoCode639_1 | None]] = {
    "en": ("eng_Latn", "English", IsoCode639_1.EN),
    "es": ("spa_Latn", "Spanish", IsoCode639_1.ES),
    "fr": ("fra_Latn", "French", IsoCode639_1.FR),
    "de": ("deu_Latn", "German", IsoCode639_1.DE),
    "pt": ("por_Latn", "Portuguese", IsoCode639_1.PT),
    "it": ("ita_Latn", "Italian", IsoCode639_1.IT),
    "ar": ("arb_Arab", "Arabic", IsoCode639_1.AR),
    "zh": ("zho_Hans", "Chinese", IsoCode639_1.ZH),
    "hi": ("hin_Deva", "Hindi", IsoCode639_1.HI),
    "bn": ("ben_Beng", "Bengali", IsoCode639_1.BN),
    "ja": ("jpn_Jpan", "Japanese", IsoCode639_1.JA),
    "ko": ("kor_Hang", "Korean", IsoCode639_1.KO),
    "ru": ("rus_Cyrl", "Russian", IsoCode639_1.RU),
    "nl": ("nld_Latn", "Dutch", IsoCode639_1.NL),
    "pl": ("pol_Latn", "Polish", IsoCode639_1.PL),
    "tr": ("tur_Latn", "Turkish", IsoCode639_1.TR),
    "vi": ("vie_Latn", "Vietnamese", IsoCode639_1.VI),
    "id": ("ind_Latn", "Indonesian", IsoCode639_1.ID),
    "th": ("tha_Thai", "Thai", IsoCode639_1.TH),
    "uk": ("ukr_Cyrl", "Ukrainian", IsoCode639_1.UK),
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
    codes = [c.strip().lower() for c in raw.split(",") if c.strip().lower() in LANGUAGES]
    return codes or ["en", "es", "fr", "de"]


ENABLED_LANGS = parse_enabled_langs()

translator: ctranslate2.Translator | None = None
tokenizer: Any = None
detector: Any = None
model_lock = threading.Lock()

# Fast bilingual Opus-MT models (~70M params, ~75 MB int8) for 8-10x faster CPU inference.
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
OPUS_CACHE_MAX = 4
opus_cache: OrderedDict[tuple[str, str], tuple[ctranslate2.Translator, Any, threading.Lock]] = OrderedDict()
opus_cache_lock = threading.Lock()
opus_preparing: set[tuple[str, str]] = set()
opus_failed: set[tuple[str, str]] = set()


def _opus_dir(src: str, tgt: str) -> str:
    base = os.path.dirname(MODEL_DIR.rstrip("/")) or "/models"
    return os.path.join(base, f"opus-{src}-{tgt}-int8")


def _prepare_opus_bg(pair: tuple[str, str], model_id: str) -> None:
    out_dir = _opus_dir(*pair)
    try:
        os.makedirs(out_dir, exist_ok=True)
        print(f"[translate] Preparing fast Opus-MT {pair[0]}->{pair[1]} ({model_id})...", flush=True)
        subprocess.run(
            [
                "ct2-transformers-converter",
                "--model",
                model_id,
                "--output_dir",
                out_dir,
                "--quantization",
                "int8",
                "--force",
            ],
            check=True,
        )
        tok = AutoTokenizer.from_pretrained(model_id)
        tok.save_pretrained(out_dir)
        print(f"[translate] Fast Opus-MT {pair[0]}->{pair[1]} ready.", flush=True)
    except Exception as exc:
        print(f"[translate] Opus-MT {pair[0]}->{pair[1]} prep failed: {exc}", flush=True)
        shutil.rmtree(out_dir, ignore_errors=True)
        with opus_cache_lock:
            opus_failed.add(pair)
    finally:
        with opus_cache_lock:
            opus_preparing.discard(pair)


def get_opus_pair(src: str, tgt: str) -> tuple[ctranslate2.Translator, Any, threading.Lock] | None:
    pair = (src, tgt)
    model_id = OPUS_MODELS.get(pair)
    if not model_id:
        return None
    with opus_cache_lock:
        if pair in opus_failed:
            return None
        cached = opus_cache.get(pair)
        if cached is not None:
            opus_cache.move_to_end(pair)
            return cached

    out_dir = _opus_dir(src, tgt)
    if os.path.exists(os.path.join(out_dir, "model.bin")):
        try:
            tr = ctranslate2.Translator(
                out_dir,
                device="cpu",
                intra_threads=THREADS,
                inter_threads=INTER_THREADS,
            )
            tok = AutoTokenizer.from_pretrained(out_dir, local_files_only=True)
            entry = (tr, tok, threading.Lock())
            with opus_cache_lock:
                opus_cache[pair] = entry
                opus_cache.move_to_end(pair)
                while len(opus_cache) > OPUS_CACHE_MAX:
                    opus_cache.popitem(last=False)
            return entry
        except Exception as exc:
            print(f"[translate] Failed loading Opus-MT {src}->{tgt}: {exc}", flush=True)
            with opus_cache_lock:
                opus_failed.add(pair)
            return None

    with opus_cache_lock:
        if pair not in opus_preparing:
            opus_preparing.add(pair)
            threading.Thread(target=_prepare_opus_bg, args=(pair, model_id), daemon=True).start()
    return None


def ensure_model() -> None:
    model_bin = os.path.join(MODEL_DIR, "model.bin")
    tok_json = os.path.join(MODEL_DIR, "tokenizer.json")
    if os.path.exists(model_bin) and os.path.exists(tok_json):
        return

    os.makedirs(MODEL_DIR, exist_ok=True)
    print(f"[translate] Converting {MODEL_ID} to CTranslate2 int8 at {MODEL_DIR}...", flush=True)
    subprocess.run(
        [
            "ct2-transformers-converter",
            "--model",
            MODEL_ID,
            "--output_dir",
            MODEL_DIR,
            "--quantization",
            "int8",
            "--force",
        ],
        check=True,
    )
    tok = AutoTokenizer.from_pretrained(MODEL_ID)
    tok.save_pretrained(MODEL_DIR)

    hf_cache = os.environ.get("HF_HOME", "/tmp/hf_cache")
    if os.path.exists(hf_cache):
        shutil.rmtree(hf_cache, ignore_errors=True)
    print("[translate] Model ready.", flush=True)


def init_runtime() -> None:
    global translator, tokenizer, detector
    ensure_model()
    translator = ctranslate2.Translator(
        MODEL_DIR,
        device="cpu",
        intra_threads=THREADS,
        inter_threads=INTER_THREADS,
    )
    tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR, local_files_only=True)

    iso_codes = [LANGUAGES[c][2] for c in ENABLED_LANGS if LANGUAGES[c][2] is not None]
    if len(iso_codes) >= 2:
        detector = LanguageDetectorBuilder.from_iso_codes_639_1(*iso_codes).build()
    else:
        detector = LanguageDetectorBuilder.from_all_languages().build()
    print(f"[translate] Loaded NLLB-200 int8 ({THREADS} threads), langs={ENABLED_LANGS}", flush=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_runtime()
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
    """Split long paragraphs on sentence boundaries so NLLB's 512-token window doesn't truncate."""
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

    src_nllb = LANGUAGES[source_code][0]
    tgt_nllb = LANGUAGES[target_code][0]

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

    opus = get_opus_pair(source_code, target_code)
    if opus is not None:
        try:
            op_tr, op_tok, op_lock = opus
            with op_lock:
                encoded = op_tok(flat_chunks, truncation=True, max_length=450)
                tokenized = [op_tok.convert_ids_to_tokens(ids) for ids in encoded["input_ids"]]
            max_inp_len = max((len(t) for t in tokenized), default=16)
            max_dec_len = min(480, max(32, max_inp_len * 2 + 16))
            results = op_tr.translate_batch(
                tokenized,
                beam_size=BEAM_SIZE,
                max_batch_size=BATCH_TOKENS,
                batch_type="tokens",
                max_decoding_length=max_dec_len,
                no_repeat_ngram_size=3,
            )
            with op_lock:
                out_ids = [op_tok.convert_tokens_to_ids(res.hypotheses[0]) for res in results]
                translated_chunks = op_tok.batch_decode(out_ids, skip_special_tokens=True)
        except Exception as exc:
            print(f"[translate] Opus-MT {source_code}->{target_code} fallback to NLLB: {exc}", flush=True)
            opus = None

    if opus is None:
        with model_lock:
            tokenizer.src_lang = src_nllb
            encoded = tokenizer(flat_chunks, truncation=True, max_length=450)
            tokenized = [tokenizer.convert_ids_to_tokens(ids) for ids in encoded["input_ids"]]

        max_inp_len = max((len(t) for t in tokenized), default=16)
        max_dec_len = min(480, max(32, max_inp_len * 2 + 16))

        results = translator.translate_batch(
            tokenized,
            target_prefix=[[tgt_nllb]] * len(tokenized),
            beam_size=BEAM_SIZE,
            max_batch_size=BATCH_TOKENS,
            batch_type="tokens",
            max_decoding_length=max_dec_len,
            no_repeat_ngram_size=3,
        )

        with model_lock:
            out_ids: list[list[int]] = []
            for res in results:
                tokens = res.hypotheses[0]
                if tokens and tokens[0] == tgt_nllb:
                    tokens = tokens[1:]
                out_ids.append(tokenizer.convert_tokens_to_ids(tokens))
            translated_chunks = tokenizer.batch_decode(out_ids, skip_special_tokens=True)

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
        {"code": code, "name": LANGUAGES[code][1]}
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
    if target not in LANGUAGES:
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
            source = "en"

    if source not in LANGUAGES:
        source = "en"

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
