"""Translation with one model: tencent/Hy-MT3-1.8B through llama.cpp.

It writes roughly five to ten tokens a second on the server, so the same request is
sent again to ask for progress and for what is written so far, and work that nobody
asks about any more is dropped. Several emails take turns, one piece of text each.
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
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator

from huggingface_hub import hf_hub_download

from runs import INLINE_TOKEN_RE, Piece, Run, sentence_spans

THREADS = int(os.environ.get("LT_THREADS", "4"))
# Text after this stays in the original language: it would keep the server busy for too long.
MAX_CHARS = int(os.environ.get("LT_TRANSLATE_CHARS", "20000"))
MAX_JOBS = 20
ABANDONED_SECONDS = 10
KEEP_RESULT_SECONDS = 300
CHUNK_CHARS = 900
MARKER_RE = re.compile(r"</?x\d+>")
UNFINISHED_MARKER_RE = re.compile(r"</?x?\d*$")


class Unavailable(Exception):
    """Not ready, too much is waiting, or it failed."""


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
    def __init__(self) -> None:
        self.asked = time.monotonic()
        self.finished = 0.0
        self.done = 0
        self.total = 0
        self.subject: str | None = None
        self.pieces: list[list[Piece]] = []  # finished runs of the body
        self.writing: list[Piece] = []  # the run being written
        self.result: dict[str, str] | None = None

    def check(self) -> None:
        if time.monotonic() - self.asked > ABANDONED_SECONDS:
            raise Abandoned

    def so_far(self) -> list[list[Piece]]:
        writing = self.writing
        return [*self.pieces, *([writing] if writing else [])]


class Engine:
    def __init__(self, load: Callable[[], Any]):
        self.load = load
        self.model: Any = None
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        self.turns = threading.Condition()
        self.waiting: list[Job] = []
        self.busy = False

    @property
    def ready(self) -> bool:
        return self.model is not None

    def start(self) -> None:
        """The model stays in memory, so a reader never waits for it to load."""
        self.model = self.load()

    def ask(self, key: str, work: Callable[[Job], dict[str, str]]) -> Job:
        """Start the work, or find it when it is already known."""
        with self.lock:
            now = time.monotonic()
            for old, job in list(self.jobs.items()):
                if job.finished and now - job.finished > KEEP_RESULT_SECONDS:
                    del self.jobs[old]
            job = self.jobs.get(key)
            if job is None:
                if not self.ready or sum(1 for j in self.jobs.values() if not j.finished) >= MAX_JOBS:
                    raise Unavailable
                job = self.jobs[key] = Job()
                threading.Thread(target=self.run, args=(key, job, work), daemon=True).start()
            job.asked = now
            if job.finished and job.result is None:
                del self.jobs[key]
                raise Unavailable
            return job

    def run(self, key: str, job: Job, work: Callable[[Job], dict[str, str]]) -> None:
        try:
            job.result = work(job)
        except Abandoned:
            with self.lock:
                self.jobs.pop(key, None)
        except Exception as exc:
            print(f"[translate] translation failed: {type(exc).__name__}", flush=True)
        job.finished = time.monotonic()

    @contextmanager
    def turn(self, job: Job) -> Iterator[None]:
        """One text at a time; whoever has the least translated goes first, so everyone sees a start soon."""
        with self.turns:
            self.waiting.append(job)
            try:
                while self.busy or min(self.waiting, key=lambda j: j.done) is not job:
                    self.turns.wait(timeout=1)
                    job.check()
                self.busy = True
            finally:
                self.waiting.remove(job)
                self.turns.notify_all()
        try:
            yield
        finally:
            with self.turns:
                self.busy = False
                self.turns.notify_all()

    def generate(self, text: str, target_name: str, progress: Callable[[str], None]) -> str | None:
        prompt = (
            f"Translate the following text into {target_name}. Note that you should only output "
            f"the translated result without any additional explanation:\n\n{text}"
        )
        # Bengali and Hindi need about one token per character.
        limit = min(2400, 60 + 2 * len(text))
        out, reason = "", None
        for part in self.model.create_chat_completion(
            [{"role": "user", "content": prompt}], temperature=0, max_tokens=limit, stream=True
        ):
            choice = part["choices"][0]
            out += choice["delta"].get("content") or ""
            reason = choice["finish_reason"] or reason
            progress(out)
        return out.strip() if out.strip() and reason == "stop" else None

    def translate_part(self, job: Job, part: Run, target_name: str, progress: Callable[[str], None]) -> list[Piece]:
        def write(text: str) -> str | None:
            def step(out: str) -> None:
                job.check()
                progress(out)

            with self.turn(job):
                return self.generate(text, target_name, step)

        reply = write(mark(part))
        pieces = unmark(reply, set(part.keys) - {0}) if reply else None
        if pieces and same_addresses(part.text, "".join(t for t, _ in pieces)):
            return pieces
        # A link or address went missing: translate what is around them, one formatted part at a time.
        pieces = []
        for key, group in itertools.groupby(zip(part.text, part.keys), key=lambda x: x[1]):
            for n, text in enumerate(INLINE_TOKEN_RE.split("".join(ch for ch, _ in group))):
                core = text.strip()
                new = write(core) if n % 2 == 0 and any(ch.isalpha() for ch in core) else None
                if text:
                    pieces.append((text.replace(core, MARKER_RE.sub("", new), 1) if new else text, key))
        return pieces

    def translate_runs(self, job: Job, runs: list[Run], target: str, target_name: str, show: bool) -> list[list[Piece] | None]:
        job.total = job.done + min(MAX_CHARS, sum(len(run.text) for run in runs))
        limit = job.done + MAX_CHARS
        known: dict[str, list[Piece]] = {}
        joiner = "" if target in {"zh", "ja"} else " "
        out: list[list[Piece] | None] = []
        for run in runs:
            if job.done >= limit:
                out.append(None)
                continue
            pieces: list[Piece] = []
            for part in chunks(run):
                job.check()
                if pieces and joiner:
                    pieces.append((joiner, 0))

                def progress(text: str) -> None:
                    if show:
                        clean = UNFINISHED_MARKER_RE.sub("", MARKER_RE.sub("", text))
                        job.writing = [*pieces, (clean, 0)] if clean.strip() else []

                marked = mark(part)
                if marked not in known:
                    known[marked] = self.translate_part(job, part, target_name, progress)
                pieces += known[marked]
                job.done += len(part.text)
            out.append(pieces)
            if show:
                job.pieces.append(pieces)
                job.writing = []
        return out
