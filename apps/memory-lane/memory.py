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
    "birthday born birth anniversary date calendar celebrate",
    "favorite favourite love loves like likes enjoy hobby hobbies interest",
    "food drink coffee tea matcha order restaurant snack dessert meal",
    "gift present surprise flowers wishlist",
    "chat discord imessage message text call phone voice memo",
    "allergy allergic hate dislike avoid",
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


_MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
_ISO_DATE_RE = re.compile(r"\b(20\d{2}|19\d{2})-(\d{1,2})-(\d{1,2})\b")
_SLASH_DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(20\d{2}|19\d{2}))?\b")
_WORD_DATE_RE = re.compile(
    r"\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
    r"aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
    r"\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}|19\d{2}))?\b",
    re.I,
)


def extract_event_date(text: str, default_year: int = 2026) -> str | None:
    """Extract an ISO YYYY-MM-DD date from natural text, if present."""
    if not text:
        return None
    m = _ISO_DATE_RE.search(text)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m = _WORD_DATE_RE.search(text)
    if m:
        mo = _MONTHS[m.group(1).lower()]
        d = int(m.group(2))
        y = int(m.group(3)) if m.group(3) else default_year
        if 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m = _SLASH_DATE_RE.search(text)
    if m:
        mo, d = int(m.group(1)), int(m.group(2))
        y = int(m.group(3)) if m.group(3) else default_year
        if 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    return None


def infer_category(text: str, source_type: str = "note") -> str:
    """Classify a note into date, chat, voice, preference, or little_thing."""
    low = text.lower()
    if source_type in ("chat", "voice", "date"):
        if source_type == "chat" and extract_event_date(text):
            return "date"
        return source_type
    if extract_event_date(text) or any(w in low for w in ("birthday", "anniversary", "graduation", "trip", "flight")):
        return "date"
    if any(w in low for w in ("loves", "likes", "favorite", "favourite", "hobby", "hobbies", "prefers", "allergic", "coffee", "tea", "music")):
        return "preference"
    return "little_thing"


_CHAT_PREFIX_RE = re.compile(r"^(?:\[[^\]]+\]\s*|[A-Za-z0-9_ .-]{1,32}\s+(?:—|-)?\s*(?:Today|Yesterday|\d{1,2}/\d{1,2}/\d{2,4})?\s*(?:at\s+)?\d{1,2}:\d{2}(?:\s*[AP]M)?\s*:?\s*)")


def parse_ingest_entries(raw_text: str, source_type: str = "text") -> list[dict]:
    """Split pasted chats, voice memo transcripts, or date lists into structured notes."""
    text = (raw_text or "").strip()
    if not text:
        return []

    if source_type == "voice":
        chunks = [c.strip(" -•\t") for c in re.split(r"(?<=[.!?])\s+|\n+", text) if len(c.strip()) >= 8]
    else:
        chunks = []
        for line in text.splitlines():
            cleaned = _CHAT_PREFIX_RE.sub("", line.strip()).strip(" -•\t")
            if len(cleaned) >= 8:
                chunks.append(cleaned)
        if not chunks and len(text) >= 8:
            chunks = [text]

    entries = []
    for chunk in chunks[:25]:
        ev_date = extract_event_date(chunk)
        cat = infer_category(chunk, source_type if source_type in ("chat", "voice", "date") else "note")
        tags = []
        if source_type in ("chat", "voice", "dates"):
            tags.append(source_type.rstrip("s"))
        if ev_date:
            tags.append("date")
        if cat == "preference":
            tags.append("preference")
        entries.append({
            "title": chunk[:60].rstrip(" ,.;:") + ("…" if len(chunk) > 60 else ""),
            "body": chunk[:2000],
            "category": cat,
            "event_date": ev_date,
            "tags": tags[:5],
        })
    return entries
