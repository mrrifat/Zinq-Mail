import hashlib
import itertools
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

import better
from runs import INLINE_TOKEN_RE, HtmlRun, Piece, Run, Slot, carry_weights, collect, key_weights, place_keys, rebuild, sentence_spans

MODEL_DIR = os.environ.get("MODEL_DIR", "/models")
CHAR_LIMIT = int(os.environ.get("LT_CHAR_LIMIT", "50000"))
THREADS = int(os.environ.get("LT_THREADS", "2"))
INTER_THREADS = int(os.environ.get("LT_INTER_THREADS", "2"))
BEAM_SIZE = int(os.environ.get("LT_BEAM_SIZE", "2"))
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

URL_OR_EMAIL_RE = re.compile(r"^(https?://\S+|\S+@\S+\.\S+|[\d\s.,:/+\-()%$€£¥]+)$")


def parse_enabled_langs() -> list[str]:
    raw = os.environ.get("LT_LOAD_ONLY", "en,es,fr,de,pt,it,nl,pl,ru,tr,ar,zh,ja,ko,vi,id,hi,bn").strip()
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
    ("en", "id"): "Helsinki-NLP/opus-mt-en-id",
    ("id", "en"): "Helsinki-NLP/opus-mt-id-en",
    ("ja", "en"): "Helsinki-NLP/opus-mt-ja-en",
    ("ko", "en"): "Helsinki-NLP/opus-mt-ko-en",
    ("en", "nl"): "Helsinki-NLP/opus-mt-en-nl",
    ("nl", "en"): "Helsinki-NLP/opus-mt-nl-en",
    ("en", "pl"): "Helsinki-NLP/opus-mt-en-sla",
    ("pl", "en"): "Helsinki-NLP/opus-mt-pl-en",
    ("en", "ru"): "Helsinki-NLP/opus-mt-en-ru",
    ("ru", "en"): "Helsinki-NLP/opus-mt-ru-en",
    ("en", "tr"): "Helsinki-NLP/opus-mt-tc-big-en-tr",
    ("tr", "en"): "Helsinki-NLP/opus-mt-tr-en",
    ("en", "vi"): "Helsinki-NLP/opus-mt-en-vi",
    ("vi", "en"): "Helsinki-NLP/opus-mt-vi-en",
}
# The reviewed quick models into these languages are unusable, so only the better one writes them.
BETTER_ONLY_TARGETS = {"ja", "ko"}
# Models with several target languages need to be told which one.
TARGET_TOKENS = {("en", "bn"): ">>ben<<", ("en", "pl"): ">>pol<<"}
ENABLED_LANGS = [
    c for c in CONFIGURED_LANGS
    if c == "en" or ((c, "en") in OPUS_MODELS and (("en", c) in OPUS_MODELS or c in BETTER_ONLY_TARGETS))
]
MODEL_MANIFEST = json.loads(Path(__file__).with_name("models.json").read_text())
# Each loaded model takes about 150 MB; all of them would crowd the container's memory limit.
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


BETTER_MODEL = "tencent/Hy-MT3-1.8B-GGUF"


def load_better_model() -> Any:
    from llama_cpp import Llama

    # Both engines together would crowd the server's memory; quick models reload in under a second.
    with opus_cache_lock:
        opus_cache.clear()
    path = better.model_path(MODEL_DIR, MODEL_MANIFEST[BETTER_MODEL])
    return Llama(str(path), n_ctx=6144, n_threads=better.THREADS, verbose=False)


better_engine = better.BetterEngine(load_better_model, lambda runs, src, tgt: translate_runs(runs, src, tgt))


def prepare_better() -> None:
    here = Path(__file__).parent
    for attempt in range(3):
        try:
            better.prepare(MODEL_DIR, BETTER_MODEL, MODEL_MANIFEST[BETTER_MODEL], [here / "licenses" / "Apache-2.0.txt", here / "NOTICE.md"])
            better_engine.ready = True
            print("[translate] better translation ready", flush=True)
            return
        except Exception as exc:
            print(f"[translate] better translation preparation failed: {type(exc).__name__}", flush=True)
            time.sleep(60 * (attempt + 1))


def preload_all() -> None:
    # First, because it does most of the work and the quick models can take a while on a new server.
    prepare_better()
    preload_models()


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
        threading.Thread(target=preload_all, daemon=True).start()
    yield


app = FastAPI(title="Zinq Translate", lifespan=lifespan)


class TranslateRequest(BaseModel):
    q: str
    source: str = "auto"
    target: str
    format: str = "text"
    quality: str = "fast"
    # Only for quality "better": translated in the same job as the text.
    subject: str = ""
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


def tidy_repeats(source: str, translated: str) -> str:
    """Single words into Chinese sometimes come back repeated ("商店商店商店")."""
    if len(source.split()) > 3:
        return translated
    match = re.fullmatch(r"(\S{2,8}?)(?:\s*\1)+\S?", translated.strip())
    return match.group(1) if match else translated


def has_letters(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


def load_route(source_code: str, target_code: str) -> list[tuple[tuple[str, str], tuple[ctranslate2.Translator, Any, threading.Lock]]]:
    route = translation_route(source_code, target_code)
    # Start preparation of both bridge legs before reporting a temporary failure.
    entries = [get_opus_pair(src, tgt) for src, tgt in route]
    if any(entry is None for entry in entries):
        raise HTTPException(status_code=503, detail="Translation model is preparing; try again shortly", headers={"Retry-After": "15"})
    return list(zip(route, entries))


def translate_sentences(sentences: list[Run], source_code: str, target_code: str) -> list[list[Piece]]:
    """Translate whole sentences. An empty list means a formatted part could not be placed."""
    # Plain sentences that repeat (footers, buttons) are translated once.
    index: dict[str, int] = {}
    unique: list[Run] = []
    where: list[int] = []
    labels: list[int] = []
    for run in sentences:
        run, label = relabel(run)
        labels.append(label)
        if run.plain and run.text in index:
            where.append(index[run.text])
            continue
        if run.plain:
            index[run.text] = len(unique)
        where.append(len(unique))
        unique.append(run)
    if not unique:
        return []
    texts = [run.text for run in unique]
    weights = [None if run.plain else key_weights(run) for run in unique]
    attention = any(w is not None for w in weights)
    for (src, tgt), (op_tr, op_tok, op_lock) in load_route(source_code, target_code):
        try:
            with op_lock:
                token = TARGET_TOKENS.get((src, tgt))
                inputs = [f"{token} {text}" for text in texts] if token else texts
                encoded = op_tok(inputs, truncation=False)
                if any(len(ids) > 450 for ids in encoded["input_ids"]):
                    raise HTTPException(status_code=400, detail="Text segment is too long for translation")
                tokenized = [op_tok.convert_ids_to_tokens(ids) for ids in encoded["input_ids"]]
                max_inp_len = max((len(t) for t in tokenized), default=16)
                results = op_tr.translate_batch(
                    tokenized, beam_size=BEAM_SIZE, max_batch_size=BATCH_TOKENS,
                    batch_type="tokens", max_decoding_length=min(480, max(32, max_inp_len * 2 + 16)),
                    no_repeat_ngram_size=3, return_attention=attention,
                )
                out_ids = [op_tok.convert_tokens_to_ids(res.hypotheses[0]) for res in results]
                texts = [
                    tidy_repeats(before, after)
                    for before, after in zip(texts, op_tok.batch_decode(out_ids, skip_special_tokens=True))
                ]
        except HTTPException:
            raise
        except Exception as exc:
            print(f"[translate] OPUS-MT inference failed: {type(exc).__name__}", flush=True)
            raise HTTPException(status_code=503, detail="Translation is unavailable right now") from exc
        for i, w in enumerate(weights):
            if w is not None:
                att = getattr(results[i], "attention", None)
                weights[i] = carry_weights(tokenized[i], results[i].hypotheses[0], att[0] if att else None, w, texts[i])
    done = [
        [(text, 0)] if w is None else place_keys(text, w, sorted(set(run.keys) - {0}))
        for run, text, w in zip(unique, texts, weights)
    ]
    return [[(t, label or k) for t, k in done[i]] for i, label in zip(where, labels)]


def split_literals(run: Run, max_literal: int) -> list[tuple[bool, Run]]:
    """Cut out URLs and addresses longer than max_literal; shorter ones stay in their sentence."""
    out: list[tuple[bool, Run]] = []
    pos = 0
    for match in INLINE_TOKEN_RE.finditer(run.text):
        if match.end() - match.start() <= max_literal:
            continue
        if match.start() > pos:
            out.append((False, run.cut(pos, match.start())))
        out.append((True, run.cut(match.start(), match.end())))
        pos = match.end()
    if pos < len(run.text):
        out.append((False, run.cut(pos, len(run.text))))
    return out


def as_pieces(run: Run) -> list[Piece]:
    return [("".join(ch for ch, _ in group), key) for key, group in itertools.groupby(zip(run.text, run.keys), key=lambda x: x[1])]


def translate_runs(runs: list[Run], source_code: str, target_code: str, max_literal: int = 60) -> list[list[Piece]]:
    """Fast translation of each run; formatted parts keep their key."""
    if source_code == target_code:
        return [as_pieces(run) for run in runs]
    joiner = "" if target_code in {"zh", "ja"} else " "
    sentences: list[Run] = []
    plans: list[list[Any]] = []  # pieces to copy, or the index of a sentence
    for run in runs:
        plan: list[Any] = []
        for literal, part in split_literals(run, max_literal):
            if literal or not has_letters(part.text):
                plan.append(as_pieces(part))
                continue
            lead = len(part.text) - len(part.text.lstrip())
            end = len(part.text.rstrip())
            if lead:
                plan.append([(part.text[:lead], 0)])
            core = part.cut(lead, end)
            for n, (a, b) in enumerate(sentence_spans(core.text, 700)):
                if n and joiner:
                    plan.append([(joiner, 0)])
                sentence = core.cut(a, b)
                if has_letters(sentence.text):
                    plan.append(len(sentences))
                    sentences.append(sentence)
                else:
                    plan.append(as_pieces(sentence))
            if end < len(part.text):
                plan.append([(part.text[end:], 0)])
        plans.append(plan)

    translated = translate_sentences(sentences, source_code, target_code)
    # Retry apart where an address changed or a formatted part found no place.
    redo: list[Run] = []
    redo_at: list[tuple[int, int]] = []
    for i, (sentence, pieces) in enumerate(zip(sentences, translated)):
        text = "".join(t for t, _ in pieces)
        literals = [m.group(0) for m in INLINE_TOKEN_RE.finditer(sentence.text)]
        if pieces and all(text.count(lit) >= sentence.text.count(lit) for lit in literals):
            continue
        parts = [part for _, whole in split_literals(sentence, 0) for part in split_keys(whole)]
        redo_at.append((i, len(parts)))
        redo.extend(parts)
    if redo:
        again = iter(translate_runs(redo, source_code, target_code, 0))
        for i, count in redo_at:
            translated[i] = [piece for _ in range(count) for piece in next(again)]

    out: list[list[Piece]] = []
    for plan in plans:
        pieces: list[Piece] = []
        for step in plan:
            pieces.extend(translated[step] if isinstance(step, int) else step)
        out.append(pieces)
    return out


def split_keys(run: Run) -> list[Run]:
    parts, pos = [], 0
    for text, _ in as_pieces(run):
        parts.append(run.cut(pos, pos + len(text)))
        pos += len(text)
    return parts


def relabel(run: Run) -> tuple[Run, int]:
    """A run with a single key is plain; remember the key to put it back."""
    key = run.keys[0] if run.keys and len(set(run.keys)) == 1 else 0
    return (Run(run.text) if key else run), key


def translate_segments(segments: list[str], source_code: str, target_code: str) -> list[str]:
    if not segments or source_code == target_code:
        return segments
    if source_code not in LANGUAGES or target_code not in LANGUAGES:
        raise HTTPException(status_code=400, detail=f"Unsupported language pair: {source_code} -> {target_code}")
    keep = [should_skip_segment(seg) for seg in segments]
    done = iter(translate_runs([Run(seg) for seg, k in zip(segments, keep) if not k], source_code, target_code))
    return [seg if k else "".join(t for t, _ in next(done)) for seg, k in zip(segments, keep)]


def translate_plain_text(text: str, source_code: str, target_code: str, translate_all: Any = None) -> str:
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
    if translate_all:
        done = translate_all([Run(seg) for seg in segments], source_code, target_code)
        translated = [seg if pieces is None else "".join(t for t, _ in pieces) for seg, pieces in zip(segments, done)]
    else:
        translated = translate_segments(segments, source_code, target_code)
    for (p_idx, l_idx, lead), tr in zip(line_refs, translated):
        part_lines[p_idx][l_idx] = f"{lead}{tr}"
    return "".join("\n".join(lines) for lines in part_lines)


def item_run(item: HtmlRun | Slot) -> Run:
    return item.run if isinstance(item, HtmlRun) else Run(getattr(*item).strip())


def fill_html(doc: Any, items: list[HtmlRun | Slot], done: list[list[Piece] | None]) -> str:
    """Put translations into the document. Items without one yet keep their original text."""
    ready = [(item, pieces) for item, pieces in zip(items, done) if pieces is not None]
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


def translate_html(raw_html: str, source_code: str, target_code: str, translate_all: Any = None) -> str:
    try:
        doc = lxml_html.fromstring(raw_html)
    except Exception:
        return translate_plain_text(raw_html, source_code, target_code, translate_all)
    items = collect(doc, should_skip_segment)
    if not items:
        return raw_html
    done = (translate_all or translate_runs)([item_run(item) for item in items], source_code, target_code)
    return fill_html(doc, items, done)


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


def better_response(req: TranslateRequest, source: str, target: str) -> dict[str, Any]:
    """The finished translation, or how far it is and what is ready so far.

    Callers repeat the request until it is done.
    """
    convert = translate_html if req.format == "html" else translate_plain_text

    def work(job: better.Job) -> dict[str, str]:
        def every(show: Any = None) -> Any:
            return lambda runs, src, tgt: better_engine.translate_runs(job, runs, src, tgt, LANGUAGES[tgt][0], show)

        def so_far(done: list[list[Piece] | None]) -> str:
            rest = job.draft or [None] * len(done)
            return convert(req.q, source, target, lambda *_: [new or old for new, old in zip(done, rest)])

        out = {}
        if req.subject.strip():
            out["translatedSubject"] = job.subject = translate_plain_text(req.subject, source, target, every())
        out["translatedText"] = convert(req.q, source, target, every(so_far))
        return out

    visible = re.sub(r"<[^>]*>", "", req.q) if req.format == "html" else req.q
    key = hashlib.sha256(json.dumps([req.q, req.subject, source, target, req.format]).encode()).hexdigest()
    try:
        state = better_engine.ask(key, len(visible) + len(req.subject), work)
    except better.TooLong as exc:
        raise HTTPException(status_code=413, detail="Text is too long for the better translation") from exc
    except better.Unavailable as exc:
        raise HTTPException(status_code=503, detail="The better translation is busy", headers={"Retry-After": "30"}) from exc
    if "result" in state:
        return dict(state["result"])
    job = better_engine.jobs.get(key)
    if job and not job.drafted:
        # The quick translation is there at once; better paragraphs replace it one by one.
        job.drafted = True
        better_engine.quiet.clear()
        try:
            def draft(runs: list[Run], src: str, tgt: str) -> list[list[Piece]]:
                job.draft = translate_runs(runs, src, tgt)
                return job.draft

            text = convert(req.q, source, target, draft)
            subject = translate_plain_text(req.subject, source, target) if req.subject.strip() else None
            job.subject = job.subject or subject
            job.partial = text
        except HTTPException:
            pass  # No quick model for this language, or it is still being prepared.
        finally:
            better_engine.quiet.set()
        state = better_engine.report(job)
        if "result" in state:
            return dict(state["result"])
    return {"pending": True, **state}


@app.get("/better")
def better_available() -> dict[str, bool]:
    return {"ready": better_engine.ready}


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

    if req.quality == "better":
        resp = better_response(req, source, target)
        if detected:
            resp["detectedLanguage"] = detected
        return resp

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
