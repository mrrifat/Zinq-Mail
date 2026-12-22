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


Slot = tuple[Any, str]


def collect(doc: Any, skip: Any) -> list[HtmlRun | Slot]:
    """In reading order: formatted runs, and single text slots as (element, "text" or "tail")."""
    items: list[HtmlRun | Slot] = []

    def add_slot(el: Any, attr: str) -> None:
        value = getattr(el, attr)
        if value and value.strip() and not skip(value.strip()):
            items.append((el, attr))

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
                items.append(run)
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
    return items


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
