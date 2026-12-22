"""The translation people see: slower and stronger than the quick engine, which covers for it.

Hy-MT3 1.8B runs through llama.cpp in this container, so mail stays on the server. It
writes roughly five to ten tokens a second, so work is queued: the same request is
sent again to ask for progress and the paragraphs that are ready, and work nobody asks about any more is dropped.
Text is only held in memory.
"""
import hashlib
import itertools
import json
import os
import re
import shutil
import tempfile
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Callable

from huggingface_hub import hf_hub_download

from runs import INLINE_TOKEN_RE, Piece, Run, sentence_spans

THREADS = int(os.environ.get("LT_BETTER_THREADS", "4"))
MAX_CHARS = int(os.environ.get("LT_BETTER_CHAR_LIMIT", "5000"))
# One runs at a time; the others already show the quick translation while they wait.
MAX_QUEUED = 5
ABANDONED_SECONDS = 10
KEEP_RESULT_SECONDS = 300
UNLOAD_SECONDS = 300
CHUNK_CHARS = 900
MARKER_RE = re.compile(r"</?x\d+>")


class Unavailable(Exception):
    """Not ready, or too much is waiting."""


class TooLong(Exception):
    pass


class Abandoned(Exception):
    pass


def model_path(directory: str, spec: dict[str, str]) -> Path:
    return Path(directory, f"hy-mt3-{spec['revision'][:12]}", spec["file"])


def prepare(directory: str, repo: str, spec: dict[str, str], notices: list[Path]) -> Path:
    """Download the pinned weights once and check them before they are used."""
    path = model_path(directory, spec)
    if Path(path.parent, "ready.json").exists():
        return path
    os.makedirs(directory, exist_ok=True)
    temporary = tempfile.mkdtemp(prefix=".hy-mt3-", dir=directory)
    try:
        file = hf_hub_download(repo_id=repo, filename=spec["file"], revision=spec["revision"], local_dir=temporary)
        with open(file, "rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != spec["sha256"]:
                raise ValueError("Checksum mismatch")
        for notice in notices:
            shutil.copy2(notice, temporary)
        Path(temporary, "ready.json").write_text(json.dumps(spec))
        os.replace(temporary, path.parent)
    finally:
        shutil.rmtree(temporary, ignore_errors=True)
    return path


def mark(run: Run) -> str:
    """Formatted parts as <x1>...</x1>, which the model carries over."""
    out, current = "", 0
    for ch, key in zip(run.text, run.keys):
        if key != current:
            out += (f"</x{current}>" if current else "") + (f"<x{key}>" if key else "")
            current = key
        out += ch
    return out + (f"</x{current}>" if current else "")


def unmark(text: str, keys: set[int]) -> list[Piece] | None:
    """Pieces of a marked translation, or None when a part is missing, repeated or empty."""
    pieces: list[Piece] = []
    seen: set[int] = set()
    pos = 0
    for match in re.finditer(r"<x(\d+)>(.*?)</x\1>", text, re.DOTALL):
        key, inner = int(match.group(1)), match.group(2)
        if key not in keys or key in seen or not inner.strip():
            return None
        seen.add(key)
        pieces += [(text[pos : match.start()], 0), (inner, key)]
        pos = match.end()
    pieces.append((text[pos:], 0))
    if seen != keys or any(MARKER_RE.search(t) for t, _ in pieces):
        return None
    return [p for p in pieces if p[0]]


def same_addresses(source: str, translated: str) -> bool:
    return all(translated.count(m.group(0)) >= source.count(m.group(0)) for m in INLINE_TOKEN_RE.finditer(source))


def chunks(run: Run) -> list[Run]:
    """Whole sentences, joined up to CHUNK_CHARS so the model sees their context."""
    out: list[tuple[int, int]] = []
    for a, b in sentence_spans(run.text, CHUNK_CHARS):
        if out and b - out[-1][0] <= CHUNK_CHARS:
            out[-1] = (out[-1][0], b)
        else:
            out.append((a, b))
    return [run.cut(a, b) for a, b in out]


class Job:
    def __init__(self, work: Callable[["Job"], dict[str, str]]):
        self.work = work
        self.asked = time.monotonic()
        self.finished = 0.0
        self.done = 0
        self.total = 0
        self.result: dict[str, str] | None = None
        self.partial: str | None = None
        self.subject: str | None = None
        self.draft: list[list[Piece]] | None = None
        self.drafted = False
        self.failed = False

    def check(self) -> None:
        if time.monotonic() - self.asked > ABANDONED_SECONDS:
            raise Abandoned


class BetterEngine:
    def __init__(self, load: Callable[[], Any], fast: Callable[[list[Run], str, str], list[list[Piece]]]):
        self.load = load
        self.fast = fast
        self.ready = False
        self.jobs: OrderedDict[str, Job] = OrderedDict()
        self.wake = threading.Condition()
        self.worker: threading.Thread | None = None
        self.model: Any = None
        # Set while no quick translation is running; readers wait for those, so they go first.
        self.quiet = threading.Event()
        self.quiet.set()

    def ask(self, key: str, size: int, work: Callable[[Job], dict[str, str]]) -> dict[str, Any]:
        """Start the work, or report on it when it is already known."""
        if size > MAX_CHARS:
            raise TooLong
        with self.wake:
            now = time.monotonic()
            for old, job in list(self.jobs.items()):
                if job.finished and now - job.finished > KEEP_RESULT_SECONDS:
                    del self.jobs[old]
            job = self.jobs.get(key)
            if job is None:
                waiting = sum(1 for j in self.jobs.values() if not j.finished)
                if not self.ready or waiting >= MAX_QUEUED:
                    raise Unavailable
                job = self.jobs[key] = Job(work)
                if self.worker is None:
                    self.worker = threading.Thread(target=self.run, daemon=True)
                    self.worker.start()
                self.wake.notify()
            job.asked = now
            if job.failed:
                del self.jobs[key]
                raise Unavailable
            return self.report(job)

    def report(self, job: Job) -> dict[str, Any]:
        if job.result is not None:
            return {"result": job.result}
        state: dict[str, Any] = {"done": job.done, "total": job.total}
        if job.partial is not None:
            state["partial"] = job.partial
            # True when nothing in it is left in the original language.
            state["complete"] = job.draft is not None
        if job.subject is not None:
            state["partialSubject"] = job.subject
        return state

    def run(self) -> None:
        while True:
            with self.wake:
                pending = next(((k, j) for k, j in self.jobs.items() if not j.finished), None)
                if pending is None:
                    if not self.wake.wait(timeout=UNLOAD_SECONDS):
                        self.model = None  # Give the memory back while nobody needs it.
                    continue
            key, job = pending
            try:
                job.check()
                if self.model is None:
                    self.model = self.load()
                job.result = job.work(job)
            except Abandoned:
                with self.wake:
                    self.jobs.pop(key, None)
            except Exception as exc:
                print(f"[translate] better translation failed: {type(exc).__name__}", flush=True)
                job.failed = True
            job.finished = time.monotonic()

    def generate(self, text: str, target_name: str) -> str | None:
        prompt = (
            f"Translate the following text into {target_name}. Note that you should only output "
            f"the translated result without any additional explanation:\n\n{text}"
        )
        # Bengali and Hindi need about one token per character.
        limit = min(2400, 60 + 2 * len(text))
        reply = self.model.create_chat_completion(
            [{"role": "user", "content": prompt}], temperature=0, max_tokens=limit
        )["choices"][0]
        out = (reply["message"]["content"] or "").strip()
        return out if out and reply["finish_reason"] == "stop" else None

    def cover(self, part: Run, source: str, target: str, target_name: str) -> list[Piece]:
        """For text the model got wrong: the quick translation, or else one formatted piece at a time."""
        try:
            return self.fast([part], source, target)[0]
        except Exception:
            pieces: list[Piece] = []
            for key, group in itertools.groupby(zip(part.text, part.keys), key=lambda x: x[1]):
                text = "".join(ch for ch, _ in group)
                core = text.strip()
                words = any(ch.isalpha() for ch in core) and not INLINE_TOKEN_RE.fullmatch(core)
                new = (self.generate(core, target_name) if words else None) or core
                pieces.append((text.replace(core, new, 1) if core else text, key))
            return pieces

    def translate_runs(
        self, job: Job, runs: list[Run], source: str, target: str, target_name: str,
        show: Callable[[list[list[Piece] | None]], str] | None = None,
    ) -> list[list[Piece]]:
        parts = [chunks(run) for run in runs]
        job.total = job.done + sum(len(run.text) for run in runs)
        known: dict[str, list[Piece]] = {}
        joiner = "" if target in {"zh", "ja"} else " "
        out: list[list[Piece]] = []
        for number, run_parts in enumerate(parts, 1):
            pieces: list[Piece] = []
            for part in run_parts:
                job.check()
                marked = mark(part)
                if marked not in known:
                    self.quiet.wait(timeout=5)
                    reply = self.generate(marked, target_name)
                    good = unmark(reply, set(part.keys) - {0}) if reply else None
                    if good and not same_addresses(part.text, "".join(t for t, _ in good)):
                        good = None
                    # The quick translation always keeps every link, so it covers the rest.
                    known[marked] = good or self.cover(part, source, target, target_name)
                if pieces and joiner:
                    pieces.append((joiner, 0))
                pieces += known[marked]
                job.done += len(part.text)
            out.append(pieces)
            if show and number < len(parts):
                job.partial = show([*out, *[None] * (len(parts) - number)])
        return out
