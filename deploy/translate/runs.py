"""Sentences with formatting: read inline runs from HTML, and put bold, links etc. back after translation.

A run is one stretch of inline text ("Please <b>confirm</b> by <a>Friday</a>"). It is
translated as whole sentences, because translating each text node alone breaks grammar.
Every character of a run carries a key: 0 for the main style, 1..n for each formatted part.
"""
import copy
import itertools
import re
from dataclasses import dataclass, field
from typing import Any

import numpy as np

SKIP_HTML_TAGS = frozenset({"script", "style", "head", "noscript", "svg", "code", "pre", "title"})
INLINE_TOKEN_RE = re.compile(
    r"(\(\s*https?://[^)]+\)|\[\s*https?://[^\]]+\]|https?://[^\s<>\"')\]}]+|www\.[^\s<>\"')\]}]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})",
    re.IGNORECASE,
)
INLINE_TAGS = frozenset({
    "a", "abbr", "b", "big", "cite", "del", "em", "font", "i", "ins", "label", "mark",
    "q", "s", "small", "span", "strike", "strong", "sub", "sup", "u",
})
BLOCK_STYLE_RE = re.compile(r"display\s*:\s*(?!inline\s*(?:;|!|$))", re.IGNORECASE)
SENTENCE_END_RE = re.compile(r"(?<=[.!?।؟…])\s+|(?<=[。！？])\s*")
ABBREVIATION_RE = re.compile(
    r"(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Prof|St|No|Nr|Sr|Sra|Srta|Dra|Ud|Uds|Mme|Ing|Inc|Ltd|Co|vs|approx|z\.B|e\.g|i\.e|p\.ej|[A-Z])\.$"
)

Piece = tuple[str, int]


@dataclass
class Run:
    text: str
    keys: list[int] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.keys:
            self.keys = [0] * len(self.text)

    @property
    def plain(self) -> bool:
        return not any(self.keys)

    def cut(self, start: int, end: int) -> "Run":
        return Run(self.text[start:end], self.keys[start:end])


def sentence_spans(text: str, max_chars: int) -> list[tuple[int, int]]:
    """Start and end of every sentence; very long ones are cut at a space."""
    spans: list[tuple[int, int]] = []
    start = 0
    for match in SENTENCE_END_RE.finditer(text):
        if match.start() <= start or ABBREVIATION_RE.search(text[start : match.start()]):
            continue
        spans.append((start, match.start()))
        start = match.end()
    if start < len(text):
        spans.append((start, len(text)))
    out: list[tuple[int, int]] = []
    for a, b in spans:
        while b - a > max_chars:
            space = text.rfind(" ", a + max_chars // 2, a + max_chars)
            cut = space if space > 0 else a + max_chars
            out.append((a, cut))
            a = cut + (1 if space > 0 else 0)
        if b > a:
            out.append((a, b))
    return out


def key_weights(run: Run) -> np.ndarray:
    """One row per visible character, one column per key."""
    keys = [k for ch, k in zip(run.text, run.keys) if not ch.isspace()]
    weights = np.zeros((len(keys), max(run.keys) + 1))
    weights[np.arange(len(keys)), keys] = 1
    return weights


def token_weights(tokens: list[str], weights: np.ndarray) -> np.ndarray:
    """Average the character weights under each token. Special tokens get zeros."""
    sizes = [0 if t == "</s>" or t.startswith(">>") else len(t.replace("▁", "")) for t in tokens]
    scale = len(weights) / max(1, sum(sizes))
    out = np.zeros((len(tokens), weights.shape[1]))
    pos = 0
    for i, size in enumerate(sizes):
        if size:
            a = min(int(pos * scale), len(weights) - 1)
            b = max(a + 1, int(round((pos + size) * scale)))
            out[i] = weights[a:b].mean(axis=0)
            pos += size
    return out


def carry_weights(
    source: list[str], target: list[str], attention: list[list[float]] | None, weights: np.ndarray, text: str
) -> np.ndarray:
    """Character weights of the translated text, following the model's attention."""
    visible = sum(1 for ch in text if not ch.isspace())
    src = token_weights(source, weights)
    if attention:
        rows = np.asarray(attention)[: len(target), : len(source)] * (src.sum(axis=1) > 0)[: len(source)]
        rows = rows / np.maximum(rows.sum(axis=1, keepdims=True), 1e-9)
        tgt = rows @ src[: rows.shape[1]]
    else:
        tgt = np.repeat(src.mean(axis=0, keepdims=True), len(target), axis=0)
    sizes = [len(t.replace("▁", "")) if t != "</s>" else 0 for t in target[: len(tgt)]]
    chars = np.repeat(tgt, sizes, axis=0)
    if not len(chars):
        return np.zeros((visible, weights.shape[1]))
    return chars[np.minimum((np.arange(visible) * len(chars) / max(1, visible)).astype(int), len(chars) - 1)]


def place_keys(text: str, weights: np.ndarray, needed: list[int]) -> list[Piece]:
    """Give every formatted part one stretch of whole words, so no link is ever lost."""
    words = [m.span() for m in re.finditer(r"[^\s\u3000-\u9fff\uff00-\uffef]+|[\u3000-\u9fff\uff00-\uffef]", text)]
    if not words:
        return [(text, 0)]
    scores = np.zeros((len(words), weights.shape[1]))
    pos = 0
    for i, (a, b) in enumerate(words):
        scores[i] = weights[pos : pos + b - a].mean(axis=0) if b > a else 0
        pos += b - a
    owner = [0] * len(words)
    # Short parts first: they have the fewest words to choose from.
    for key in sorted(needed, key=lambda k: scores[:, k].sum()):
        best, best_range = -np.inf, None
        for i in range(len(words)):
            total = 0.0
            for j in range(i, len(words)):
                if owner[j]:
                    break
                total += scores[j, key] - 0.5
                if total > best:
                    best, best_range = total, (i, j)
        if best_range is None:
            return []
        for i in range(best_range[0], best_range[1] + 1):
            owner[i] = key
    pieces: list[Piece] = []
    cursor = 0
    i = 0
    while i < len(words):
        j = i
        while j + 1 < len(words) and owner[j + 1] == owner[i]:
            j += 1
        a, b = words[i][0], words[j][1]
        if owner[i]:
            # Closing punctuation belongs outside a link or bold part.
            while b - a > 1 and text[b - 1] in ".,;:!?。，；：！？।)":
                b -= 1
            if text[cursor:a]:
                pieces.append((text[cursor:a], 0))
            pieces.append((text[a:b], owner[i]))
            cursor = b
        i = j + 1
    if text[cursor:]:
        pieces.append((text[cursor:], 0))
    return pieces


# ---- HTML ----

@dataclass
class HtmlRun:
    run: Run
    lead: str
    trail: str
    parent: Any
    before: int  # index of the child in front of the run, -1 for the parent's own text
    count: int  # children that belong to the run
    chains: list[tuple[Any, ...]]  # the inline elements around each key


def _tag(el: Any) -> str:
    return el.tag.lower() if isinstance(el.tag, str) else ""


def _inline(el: Any) -> bool:
    for node in el.iter():
        if _tag(node) not in INLINE_TAGS or BLOCK_STYLE_RE.search(node.get("style") or ""):
            return False
    return True


def _texts(el: Any, chain: tuple[Any, ...], out: list[tuple[str, tuple[Any, ...]]]) -> None:
    chain = chain + (el,)
    if el.text:
        out.append((el.text, chain))
    for child in el:
        _texts(child, chain, out)
        if child.tail:
            out.append((child.tail, chain))


def _in_link(chain: tuple[Any, ...]) -> bool:
    return any(_tag(el) == "a" for el in chain)


def _letters(text: str) -> int:
    return sum(ch.isalpha() for ch in text)


def _build(parent: Any, before: int, count: int, texts: list[tuple[str, tuple[Any, ...]]]) -> HtmlRun | None:
    sizes: dict[tuple[int, ...], int] = {}
    for text, chain in texts:
        if not _in_link(chain):
            ident = tuple(id(el) for el in chain)
            sizes[ident] = sizes.get(ident, 0) + _letters(text)
    if not sizes or max(sizes.values()) == 0:
        return None  # Only links side by side (a menu): each is its own text.
    # The least formatted text is the main style, so bold or colour never leaks into it.
    base = min((k for k in sizes if sizes[k]), key=lambda k: (len(k), -sizes[k]))
    chains: list[tuple[Any, ...]] = [()]
    raw, keys = "", []
    for text, chain in texts:
        if tuple(id(el) for el in chain) == base:
            key, chains[0] = 0, chain
        elif not text.strip():
            key = 0
        else:
            chains.append(chain)
            key = len(chains) - 1
        for ch in text:
            if ch.isspace():
                if raw and raw[-1] == " ":
                    continue
                ch = " "
            raw += ch
            keys.append(key)
    start = len(raw) - len(raw.lstrip())
    end = len(raw.rstrip())
    return HtmlRun(Run(raw[start:end], keys[start:end]), raw[:start], raw[end:], parent, before, count, chains)


def collect(doc: Any, skip: Any) -> tuple[list[HtmlRun], list[tuple[Any, str]]]:
    """Formatted runs, and single text slots as (element, "text" or "tail")."""
    runs: list[HtmlRun] = []
    slots: list[tuple[Any, str]] = []

    def add_slot(el: Any, attr: str) -> None:
        value = getattr(el, attr)
        if value and value.strip() and not skip(value.strip()):
            slots.append((el, attr))

    def walk(el: Any) -> None:
        if _tag(el) in SKIP_HTML_TAGS or not _tag(el):
            return
        children = list(el)
        before = -1
        while before < len(children):
            end = before + 1
            while end < len(children) and _inline(children[end]):
                end += 1
            anchor, attr = (el, "text") if before < 0 else (children[before], "tail")
            group = children[before + 1 : end]
            texts: list[tuple[str, tuple[Any, ...]]] = []
            if getattr(anchor, attr):
                texts.append((getattr(anchor, attr), ()))
            for child in group:
                _texts(child, (), texts)
                if child.tail:
                    texts.append((child.tail, ()))
            run = _build(el, before, len(group), texts) if sum(1 for t, _ in texts if _letters(t)) > 1 else None
            if run:
                runs.append(run)
            else:
                add_slot(anchor, attr)
                for child in group:
                    for node in child.iter():
                        add_slot(node, "text")
                        if node is not child:
                            add_slot(node, "tail")
                    add_slot(child, "tail")
            if end < len(children):
                walk(children[end])
            before = end

    walk(doc)
    return runs, slots


def rebuild(target: HtmlRun, pieces: list[Piece]) -> None:
    """Replace the run's nodes. Call for the last run of a parent first."""
    parent = target.parent
    for child in list(parent)[target.before + 1 : target.before + 1 + target.count]:
        parent.remove(child)
    pieces = [(target.lead, 0), *pieces, (target.trail, 0)]
    first = ""
    index = target.before + 1
    open_chain: list[tuple[Any, Any]] = []  # (original element, its copy)
    last_top: Any = None

    pieces = [piece for piece in pieces if piece[0]]
    for n, (text, key) in enumerate(pieces):
        chain = target.chains[key]
        if not text.strip():
            # A space takes the formatting shared by its neighbours.
            following = target.chains[pieces[n + 1][1]] if n + 1 < len(pieces) else ()
            shared = [o for (o, _), f in itertools.takewhile(lambda p: p[0][0] is p[1], zip(open_chain, following))]
            chain = tuple(shared)
        depth = 0
        while depth < len(open_chain) and depth < len(chain) and open_chain[depth][0] is chain[depth]:
            depth += 1
        del open_chain[depth:]
        for original in chain[depth:]:
            node = copy.copy(original)
            for child in list(node):
                node.remove(child)
            node.text = node.tail = None
            if open_chain:
                open_chain[-1][1].append(node)
            else:
                parent.insert(index, node)
                index += 1
                last_top = node
            open_chain.append((original, node))
        if open_chain:
            holder = open_chain[-1][1]
            if len(holder):
                holder[-1].tail = (holder[-1].tail or "") + text
            else:
                holder.text = (holder.text or "") + text
        elif last_top is not None:
            last_top.tail = (last_top.tail or "") + text
        else:
            first += text
    if target.before < 0:
        parent.text = first
    else:
        parent[target.before].tail = first
