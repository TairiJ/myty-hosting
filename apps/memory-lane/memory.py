"""Small, dependency-free recall engine for the MemoryLane demo.

Honest scope: this is keyword search (BM25) plus a hand-made list of related
words, so "jail" finds "prison". The real MemoryLane design uses embeddings and
a vector database (see docs/RAG_BLUEPRINT.md). This demo keeps the same shape
(ask, retrieve, cite) without a model, so it runs on a small server.
"""

from __future__ import annotations

import math
import re
from collections import Counter

STOPWORDS = frozenset(
    "a an and are as at be but by did do does for from had has have he her hers him his how i if in into is it its "
    "me my of on or our she so than that the their them then there they this to us was we were what when where which "
    "who whom why will with you your about tell say said".split()
)

# Words that mean nearly the same thing in this demo. First word is the label.
RELATED = [
    "prison jail penitentiary locked incarcerated custody court time sentence",
    "release free freed out walking gate",
    "family mother mom parent liberty",
    "plan goal dream future motive want wants wish hope",
    "friend ally buddy mate",
    "partner relationship bond love romantic romance together couple",
    "crime criminal heist score robbery smuggler smuggling drug conspiracy",
    "home house stay stays property place housing live",
    "past before history earlier background",
    "setting vice city keys leonida swamp bayou state",
    "character characters people meet faces",
    "unknown unsure open question unconfirmed",
]
_GROUP = {}
for _i, _line in enumerate(RELATED):
    for _w in _line.split():
        _GROUP[_w] = f"g{_i}"

_TOKEN = re.compile(r"[a-z0-9']+")


def _stem(w: str) -> str:
    for suffix in ("ing", "ed", "ly", "es", "s"):
        if len(w) > len(suffix) + 2 and w.endswith(suffix):
            return w[: -len(suffix)]
    return w


def tokens(text: str) -> list[str]:
    out = []
    for raw in _TOKEN.findall(text.lower()):
        raw = raw.strip("'")
        if raw and raw not in STOPWORDS:
            out.append(_stem(raw))
    return out


def _group_tokens(toks: list[str]) -> list[str]:
    # Group lookup uses stems and the raw word forms the stem came from.
    grouped = []
    for t in toks:
        g = _GROUP.get(t) or _GROUP.get(t + "s") or _GROUP.get(t + "e") or _GROUP.get(t + "ed")
        if g:
            grouped.append(g)
    return grouped


def _bm25(query: list[str], docs: list[list[str]], k1: float = 1.4, b: float = 0.75) -> list[float]:
    n = len(docs)
    if not n or not query:
        return [0.0] * n
    avg = sum(len(d) for d in docs) / n or 1.0
    df: Counter = Counter()
    for d in docs:
        df.update(set(d))
    scores = []
    for d in docs:
        tf = Counter(d)
        s = 0.0
        for q in set(query):
            if q not in tf:
                continue
            idf = math.log(1 + (n - df[q] + 0.5) / (df[q] + 0.5))
            f = tf[q]
            s += idf * f * (k1 + 1) / (f + k1 * (1 - b + b * len(d) / avg))
        scores.append(s)
    return scores


def recall(question: str, items: list[dict], limit: int = 4) -> list[dict]:
    """Rank items (dicts with title, text, tags) against a question.

    Returns up to `limit` hits: the item plus `score` and `matched` words.
    """
    q = tokens(question)
    if not q or not items:
        return []
    doc_tokens = [tokens(f"{i['title']} {i['text']} {i.get('search', '')} {' '.join(i.get('tags', []))}") for i in items]
    words = _bm25(q, doc_tokens)
    q_groups = _group_tokens(q)
    groups = _bm25(q_groups, [_group_tokens(d) for d in doc_tokens])
    tag_sets = [set(tokens(" ".join(i.get("tags", [])))) for i in items]
    hits = []
    for item, d, w, g, tags in zip(items, doc_tokens, words, groups, tag_sets):
        score = w + 0.6 * g + 0.8 * len(tags & set(q))
        if score <= 0:
            continue
        dset = set(d)
        matched = sorted({t for t in q if t in dset} | {t for t in q if _GROUP.get(t) and _GROUP[t] in set(_group_tokens(d))})
        hits.append({**item, "score": round(score, 3), "matched": matched})
    hits.sort(key=lambda h: h["score"], reverse=True)
    if not hits:
        return []
    floor = hits[0]["score"] * 0.25
    return [h for h in hits if h["score"] >= floor][:limit]
