"""MemoryLane demo server: pick Jason or Lucia, search starter knowledge,
sign in, then add and recall your own notes.

A public demo. It stores only a username, a password hash and the notes a
visitor types in. Real private data never belongs here (see AGENTS.md).
"""

from __future__ import annotations

import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, g, jsonify, request, send_from_directory, session
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

from memory import extract_event_date, infer_category, parse_ingest_entries, recall
from starter_kb import PERSONAS, notes_for

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

MAX_USERS = 1000
MAX_NOTES_PER_USER = 200
MAX_TITLE = 120
MAX_BODY = 2000
MAX_TAGS = 5
USERNAME_RE = re.compile(r"^[a-z0-9_-]{3,24}$")
DUMMY_HASH = generate_password_hash("not-a-real-password")


def create_app(data_dir: str | os.PathLike | None = None, testing: bool = False) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)  # type: ignore[assignment]

    data = Path(data_dir or os.environ.get("MEMORY_LANE_DATA", BASE_DIR / "data"))
    data.mkdir(parents=True, exist_ok=True)
    app.config.update(
        DB_PATH=str(data / "memory_lane.db"),
        TESTING=testing,
        SECRET_KEY=_load_secret(data),
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=not testing and os.environ.get("MEMORY_LANE_INSECURE_COOKIES") != "1",
        PERMANENT_SESSION_LIFETIME=60 * 60 * 24 * 14,
        MAX_CONTENT_LENGTH=64 * 1024,
    )
    attempts: dict[str, list[float]] = {}
    _init_db(app.config["DB_PATH"])

    def db() -> sqlite3.Connection:
        if "db" not in g:
            g.db = sqlite3.connect(app.config["DB_PATH"])
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys = ON")
            g.db.execute("PRAGMA secure_delete = ON")
        return g.db

    @app.teardown_appcontext
    def _close(_exc):
        conn = g.pop("db", None)
        if conn is not None:
            conn.close()

    # ---------- guards ----------
    @app.before_request
    def _guard():
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if not request.is_json:
                return _err("Send JSON.", 415)
            origin = request.headers.get("Origin")
            if origin and origin.split("://", 1)[-1] != request.host:
                return _err("Cross-site request blocked.", 403)

    @app.after_request
    def _headers(resp):
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' https://fonts.googleapis.com; "
            "font-src https://fonts.gstatic.com; img-src 'self' data:; "
            "script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
        )
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "same-origin"
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    def throttle(bucket: str, limit: int = 10, window: int = 600) -> bool:
        key = f"{bucket}:{request.remote_addr}"
        now = time.time()
        recent = [t for t in attempts.get(key, []) if now - t < window]
        recent.append(now)
        attempts[key] = recent
        return len(recent) > limit

    def current_user():
        uid = session.get("uid")
        if not uid:
            return None
        return db().execute("SELECT id, username, persona FROM users WHERE id = ?", (uid,)).fetchone()

    def need_user():
        user = current_user()
        if user is None:
            return None, _err("Sign in first.", 401)
        return user, None

    # ---------- pages ----------
    @app.get("/")
    def home():
        return send_from_directory(STATIC_DIR, "index.html")

    @app.get("/static/<path:name>")
    def assets(name):
        return send_from_directory(STATIC_DIR, name)

    @app.get("/health")
    def health():
        return jsonify(status="ok", service="memory-lane")

    # ---------- session ----------
    @app.get("/api/me")
    def me():
        user = current_user()
        return jsonify(
            personas={
                k: {"name": v["name"], "partner": v["partner_name"], "blurb": v["blurb"], "prompts": v["prompts"]}
                for k, v in PERSONAS.items()
            },
            user=None if user is None else {"username": user["username"], "persona": user["persona"]},
            persona=(user["persona"] if user else session.get("persona")),
        )

    @app.post("/api/persona")
    def set_persona():
        persona = (request.get_json(silent=True) or {}).get("persona")
        if persona not in PERSONAS:
            return _err("Pick Jason or Lucia.", 400)
        session["persona"] = persona
        user = current_user()
        if user:
            db().execute("UPDATE users SET persona = ? WHERE id = ?", (persona, user["id"]))
            db().commit()
        return jsonify(persona=persona)

    @app.post("/api/register")
    def register():
        if throttle("auth"):
            return _err("Too many tries. Wait a few minutes and try again.", 429)
        body = request.get_json(silent=True) or {}
        username = str(body.get("username", "")).strip().lower()
        password = str(body.get("password", ""))
        if not USERNAME_RE.match(username):
            return _err("Usernames are 3 to 24 characters: letters, numbers, - or _.", 400)
        if not 10 <= len(password) <= 200:
            return _err("Passwords need at least 10 characters.", 400)
        conn = db()
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] >= MAX_USERS:
            return _err("The demo is full right now. Try again later.", 503)
        persona = session.get("persona") if session.get("persona") in PERSONAS else "lucia"
        try:
            cur = conn.execute(
                "INSERT INTO users (username, pw_hash, persona, created_at) VALUES (?, ?, ?, ?)",
                (username, generate_password_hash(password), persona, _now()),
            )
            conn.commit()
        except sqlite3.IntegrityError:
            return _err("That username is taken.", 409)
        session.clear()
        session.permanent = True
        session["uid"] = cur.lastrowid
        session["persona"] = persona
        return jsonify(user={"username": username, "persona": persona}), 201

    @app.post("/api/login")
    def login():
        if throttle("auth"):
            return _err("Too many tries. Wait a few minutes and try again.", 429)
        body = request.get_json(silent=True) or {}
        username = str(body.get("username", "")).strip().lower()
        password = str(body.get("password", ""))
        row = db().execute("SELECT id, pw_hash, persona FROM users WHERE username = ?", (username,)).fetchone()
        ok = check_password_hash(row["pw_hash"] if row else DUMMY_HASH, password)
        if not (row and ok):
            return _err("That username and password don't match.", 401)
        session.clear()
        session.permanent = True
        session["uid"] = row["id"]
        session["persona"] = row["persona"]
        return jsonify(user={"username": username, "persona": row["persona"]})

    @app.post("/api/logout")
    def logout():
        persona = session.get("persona")
        session.clear()
        if persona:
            session["persona"] = persona
        return jsonify(ok=True)

    @app.delete("/api/account")
    def delete_account():
        user, bad = need_user()
        if bad:
            return bad
        conn = db()
        conn.execute("DELETE FROM notes WHERE user_id = ?", (user["id"],))
        conn.execute("DELETE FROM users WHERE id = ?", (user["id"],))
        conn.commit()
        session.clear()
        return jsonify(ok=True)

    # ---------- notes ----------
    @app.get("/api/notes")
    def list_notes():
        user, bad = need_user()
        if bad:
            return bad
        persona = _persona_arg(user)
        rows = db().execute(
            "SELECT id, title, body, tags, category, event_date, created_at FROM notes WHERE user_id = ? AND persona = ? ORDER BY id DESC",
            (user["id"], persona),
        ).fetchall()
        return jsonify(persona=persona, notes=[_note(r) for r in rows])

    @app.post("/api/notes")
    def add_note():
        user, bad = need_user()
        if bad:
            return bad
        body = request.get_json(silent=True) or {}
        title = str(body.get("title", "")).strip()[:MAX_TITLE]
        text = str(body.get("body", "")).strip()
        if len(text) < 3:
            return _err("Write a sentence or two first.", 400)
        if len(text) > MAX_BODY:
            return _err(f"Notes can be up to {MAX_BODY} characters.", 400)
        tags = _clean_tags(body.get("tags", ""))
        raw_date = str(body.get("event_date") or "").strip()
        event_date = raw_date if re.match(r"^\d{4}-\d{2}-\d{2}$", raw_date) else extract_event_date(text)
        raw_cat = str(body.get("category") or "").strip().lower()
        category = raw_cat if raw_cat in ("date", "preference", "chat", "voice", "little_thing") else infer_category(text)
        if event_date and "date" not in tags and len(tags) < MAX_TAGS:
            tags.append("date")
        persona = body.get("persona") if body.get("persona") in PERSONAS else user["persona"]
        conn = db()
        if conn.execute("SELECT COUNT(*) FROM notes WHERE user_id = ?", (user["id"],)).fetchone()[0] >= MAX_NOTES_PER_USER:
            return _err(f"You've reached {MAX_NOTES_PER_USER} notes. Delete one to add another.", 409)
        cur = conn.execute(
            "INSERT INTO notes (user_id, persona, title, body, tags, category, event_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (user["id"], persona, title or text[:50], text, ",".join(tags), category, event_date, _now()),
        )
        conn.commit()
        row = conn.execute("SELECT id, title, body, tags, category, event_date, created_at FROM notes WHERE id = ?", (cur.lastrowid,)).fetchone()
        return jsonify(note=_note(row)), 201

    @app.post("/api/ingest")
    def ingest_notes():
        user, bad = need_user()
        if bad:
            return bad
        body = request.get_json(silent=True) or {}
        source_type = str(body.get("source_type") or "text").strip().lower()
        if source_type not in ("text", "chat", "voice", "dates"):
            return _err("Unsupported source_type.", 400)
        raw_text = str(body.get("raw_text") or "").strip()
        if len(raw_text) < 8:
            return _err("Paste at least a short message, transcript, or date entry first.", 400)
        persona = body.get("persona") if body.get("persona") in PERSONAS else user["persona"]
        entries = parse_ingest_entries(raw_text, source_type=source_type)
        if not entries:
            return _err("Could not find any memorable lines to save.", 400)
        conn = db()
        existing = conn.execute("SELECT COUNT(*) FROM notes WHERE user_id = ?", (user["id"],)).fetchone()[0]
        if existing + len(entries) > MAX_NOTES_PER_USER:
            return _err(f"That would exceed {MAX_NOTES_PER_USER} notes. Delete some or paste fewer lines.", 409)
        created = []
        now = _now()
        for entry in entries:
            cur = conn.execute(
                "INSERT INTO notes (user_id, persona, title, body, tags, category, event_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (user["id"], persona, entry["title"], entry["body"], ",".join(entry["tags"]), entry["category"], entry["event_date"], now),
            )
            row = conn.execute("SELECT id, title, body, tags, category, event_date, created_at FROM notes WHERE id = ?", (cur.lastrowid,)).fetchone()
            created.append(_note(row))
        conn.commit()
        return jsonify(count=len(created), notes=created), 201

    @app.delete("/api/notes/<int:note_id>")
    def delete_note(note_id: int):
        user, bad = need_user()
        if bad:
            return bad
        cur = db().execute("DELETE FROM notes WHERE id = ? AND user_id = ?", (note_id, user["id"]))
        db().commit()
        if cur.rowcount == 0:
            return _err("That note isn't there.", 404)
        return jsonify(ok=True)

    @app.get("/api/demo-notes")
    def demo_notes():
        persona = request.args.get("persona")
        if persona not in PERSONAS:
            return _err("Pick Jason or Lucia.", 400)
        return jsonify(persona=persona, notes=notes_for(persona))

    # ---------- recall ----------
    @app.post("/api/recall")
    def do_recall():
        body = request.get_json(silent=True) or {}
        question = str(body.get("q", "")).strip()[:300]
        if len(question) < 2:
            return _err("Ask a question first.", 400)
        user = current_user()
        persona = body.get("persona") if body.get("persona") in PERSONAS else (session.get("persona") or "lucia")
        scope = body.get("scope") if body.get("scope") in ("starter", "mine", "both") else "both"
        if user is None:
            scope = "starter"
        items: list[dict] = []
        if scope in ("starter", "both"):
            items += notes_for(persona)
        if user is not None and scope in ("mine", "both"):
            rows = db().execute(
                "SELECT id, title, body, tags, category, event_date, created_at FROM notes WHERE user_id = ? AND persona = ?", (user["id"], persona)
            ).fetchall()
            items += [
                {"id": f"n-{r['id']}", "kind": "mine", "title": r["title"], "text": r["body"],
                 "tags": [t for t in r["tags"].split(",") if t],
                 "category": r["category"], "event_date": r["event_date"],
                 "search": f"{r['category']} {r['event_date'] or ''}",
                 "source": "Your note", "created_at": r["created_at"]}
                for r in rows
            ]
        hits = recall(_with_names(question, persona), items)
        return jsonify(persona=persona, scope=scope, signed_in=user is not None, hits=hits, searched=len(items))

    return app


# ---------- helpers ----------
_ME = re.compile(r"\b(me|my|mine|myself|us|our|we|i)\b", re.I)
_THEM = re.compile(r"\b(she|her|hers|he|him|his|they|them|their)\b", re.I)


def _with_names(question: str, persona: str) -> str:
    """Let "How does she see me?" find notes: add the two names when pronouns show up."""
    extra = []
    if _ME.search(question):
        extra.append(PERSONAS[persona]["name"])
    if _THEM.search(question):
        extra.append(PERSONAS[persona]["partner_name"])
    return question + " " + " ".join(extra) if extra else question


def _err(message: str, status: int):
    return jsonify(error=message), status


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _clean_tags(raw) -> list[str]:
    parts = raw if isinstance(raw, list) else str(raw).split(",")
    tags = []
    for p in parts:
        t = re.sub(r"[^a-z0-9 -]", "", str(p).lower()).strip()[:24]
        if t and t not in tags:
            tags.append(t)
    return tags[:MAX_TAGS]


def _note(row) -> dict:
    return {
        "id": row["id"], "title": row["title"], "body": row["body"],
        "tags": [t for t in row["tags"].split(",") if t],
        "category": row["category"] if "category" in row.keys() else "little_thing",
        "event_date": row["event_date"] if "event_date" in row.keys() else None,
        "created_at": row["created_at"],
    }


def _persona_arg(user) -> str:
    p = request.args.get("persona")
    return p if p in PERSONAS else user["persona"]


def _load_secret(data: Path) -> str:
    env = os.environ.get("MEMORY_LANE_SECRET")
    if env:
        return env
    path = data / ".secret"
    if path.exists():
        return path.read_text().strip()
    value = secrets.token_hex(32)
    path.write_text(value)
    os.chmod(path, 0o600)
    return value


def _init_db(path: str) -> None:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            pw_hash TEXT NOT NULL,
            persona TEXT NOT NULL DEFAULT 'lucia',
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            persona TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            tags TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL DEFAULT 'little_thing',
            event_date TEXT,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, persona);
        """
    )
    cols = {r[1] for r in conn.execute("PRAGMA table_info(notes)").fetchall()}
    if "category" not in cols:
        conn.execute("ALTER TABLE notes ADD COLUMN category TEXT NOT NULL DEFAULT 'little_thing'")
    if "event_date" not in cols:
        conn.execute("ALTER TABLE notes ADD COLUMN event_date TEXT")
    conn.commit()
    conn.close()


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=8000, debug=False)
