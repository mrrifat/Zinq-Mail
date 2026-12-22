"""Zinq's own email translation service. Text never leaves the server."""
import hashlib
import json
import os
import re
import shutil
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException
from lingua import IsoCode639_1, LanguageDetectorBuilder
from lxml import html as lxml_html
from pydantic import BaseModel

import engine
from runs import INLINE_TOKEN_RE, HtmlRun, Run, Slot, collect, rebuild

MODEL_DIR = os.environ.get("MODEL_DIR", "/models")
CHAR_LIMIT = int(os.environ.get("LT_CHAR_LIMIT", "50000"))
API_KEY = os.environ.get("LT_API_KEY", "").strip()
MODEL = "tencent/Hy-MT3-1.8B-GGUF"
MODEL_SPEC = json.loads(Path(__file__).with_name("models.json").read_text())[MODEL]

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
}

URL_OR_EMAIL_RE = re.compile(r"^(https?://\S+|\S+@\S+\.\S+|[\d\s.,:/+\-()%$€£¥]+)$")


def parse_enabled_langs() -> list[str]:
    """LT_LOAD_ONLY limits the languages; empty means all."""
    wanted = {c.strip().lower() for c in os.environ.get("LT_LOAD_ONLY", "").split(",")}
    return [c for c in LANGUAGES if c in wanted] or list(LANGUAGES)


ENABLED_LANGS = parse_enabled_langs()
detector: Any = None


def load_model() -> Any:
    from llama_cpp import Llama

    return Llama(str(engine.model_path(MODEL_DIR, MODEL_SPEC)), n_ctx=6144, n_threads=engine.THREADS, verbose=False)


translator = engine.Engine(load_model)


def remove_retired_models() -> None:
    """The OPUS-MT files used before took about 3 GB. Nothing else is ever stored under these names."""
    for old in Path(MODEL_DIR).glob("opus-*-int8"):
        shutil.rmtree(old, ignore_errors=True)


def prepare_model() -> None:
    here = Path(__file__).parent
    for attempt in range(5):
        try:
            engine.prepare(MODEL_DIR, MODEL, MODEL_SPEC, [here / "licenses" / "Apache-2.0.txt", here / "NOTICE.md"])
            translator.start()
            print("[translate] ready", flush=True)
            remove_retired_models()
            return
        except Exception as exc:
            print(f"[translate] preparation failed: {type(exc).__name__}", flush=True)
            time.sleep(60 * (attempt + 1))


def init_runtime() -> None:
    global detector
    iso_codes = [LANGUAGES[c][1] for c in ENABLED_LANGS]
    detector = (LanguageDetectorBuilder.from_iso_codes_639_1(*iso_codes).build()
                if len(iso_codes) >= 2 else LanguageDetectorBuilder.from_all_languages().build())
    print(f"[translate] langs={ENABLED_LANGS}", flush=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_runtime()
    threading.Thread(target=prepare_model, daemon=True).start()
    yield


app = FastAPI(title="Zinq Translate", lifespan=lifespan)


class TranslateRequest(BaseModel):
    q: str
    subject: str = ""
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


def should_skip_segment(seg: str) -> bool:
    s = seg.strip()
    if not s or URL_OR_EMAIL_RE.match(s):
        return True
    return not any(ch.isalpha() for ch in s)


Translate = Any  # runs -> pieces for each run, or None (or nothing) for text that stays as it is


def translate_plain_text(text: str, translate_all: Translate) -> str:
    parts: list[str] = []  # joined they are the text; the ones in `at` get translated
    at: list[int] = []

    def add_lines(chunk: str) -> None:
        for line in re.split(r"(\n)", chunk):
            core = line.strip()
            if should_skip_segment(core):
                parts.append(line)
                continue
            start = line.index(core)
            at.append(len(parts) + 1)
            parts.extend([line[:start], core, line[start + len(core) :]])

    pos = 0
    for match in INLINE_TOKEN_RE.finditer(text):
        # Long links, also ones wrapped over lines, only cost time; short ones stay in their sentence.
        if len(match.group(0)) > 60 or "\n" in match.group(0):
            add_lines(text[pos : match.start()])
            parts.append(match.group(0))
            pos = match.end()
    add_lines(text[pos:])
    if at:
        for index, pieces in zip(at, translate_all([Run(parts[i]) for i in at])):
            if pieces:
                parts[index] = "".join(t for t, _ in pieces)
    return "".join(parts)


def item_run(item: HtmlRun | Slot) -> Run:
    return item.run if isinstance(item, HtmlRun) else Run(getattr(*item).strip())


def fill_html(doc: Any, items: list[HtmlRun | Slot], done: list[Any]) -> str:
    """Put translations into the document. Items without one yet keep their original text."""
    ready = [(item, pieces) for item, pieces in zip(items, done) if pieces]
    for item, pieces in ready:
        if not isinstance(item, HtmlRun):
            value = getattr(*item)
            lead = value[: len(value) - len(value.lstrip())]
            trail = value[len(value.rstrip()) :]
            setattr(*item, f"{lead}{''.join(t for t, _ in pieces)}{trail}")
    # From the end, so the positions of earlier runs in the same parent stay right.
    for item, pieces in reversed(ready):
        if isinstance(item, HtmlRun):
            rebuild(item, pieces)
    return lxml_html.tostring(doc, encoding="unicode")


def translate_html(raw_html: str, translate_all: Translate) -> str:
    try:
        doc = lxml_html.fromstring(raw_html)
    except Exception:
        return translate_plain_text(raw_html, translate_all)
    items = collect(doc, should_skip_segment)
    return fill_html(doc, items, translate_all([item_run(item) for item in items])) if items else raw_html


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


@app.get("/ready")
def ready() -> dict[str, bool]:
    return {"ready": translator.ready}


@app.post("/translate")
def translate(req: TranslateRequest) -> dict[str, Any]:
    """The translation, or how far it is and what is written so far. Callers repeat the request until it is done."""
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

    convert = translate_html if req.format == "html" else translate_plain_text
    answer: dict[str, Any] = {"detectedLanguage": detected} if detected else {}
    if source == target:
        return {**answer, "translatedText": req.q}

    def work(job: engine.Job) -> dict[str, str]:
        def every(show: bool) -> Translate:
            return lambda runs: translator.translate_runs(job, runs, target, LANGUAGES[target][0], show)

        out = {}
        if req.subject.strip():
            out["translatedSubject"] = job.subject = translate_plain_text(req.subject, every(False))
        out["translatedText"] = convert(req.q, every(True))
        return out

    key = hashlib.sha256(json.dumps([req.q, req.subject, source, target, req.format]).encode()).hexdigest()
    try:
        job = translator.ask(key, work)
    except engine.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Translation is unavailable right now", headers={"Retry-After": "30"}) from exc
    if job.result:
        return {**answer, **job.result}
    answer |= {"pending": True, "done": job.done, "total": job.total}
    written = job.so_far()
    if written:
        answer["partial"] = convert(req.q, lambda _: written)
    if job.subject:
        answer["partialSubject"] = job.subject
    return answer


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=5000, log_level="warning")
