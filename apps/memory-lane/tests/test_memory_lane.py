import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app  # noqa: E402
from memory import recall  # noqa: E402
from starter_kb import PERSONAS, STARTER  # noqa: E402


class MemoryLaneTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.app = create_app(self.tmp.name, testing=True)
        self.c = self.app.test_client()

    def register(self, client=None, name="alex_test", pw="correct-horse-1"):
        return (client or self.c).post("/api/register", json={"username": name, "password": pw})

    # ---- knowledge base ----
    def test_both_characters_have_starter_knowledge(self):
        for who in PERSONAS:
            self.assertGreaterEqual(len([s for s in STARTER if s["who"] in (who, "both")]), 10)

    def test_starter_ids_unique_and_nonempty(self):
        ids = [s["id"] for s in STARTER]
        self.assertEqual(len(ids), len(set(ids)))
        for s in STARTER:
            self.assertTrue(s["title"] and s["text"] and s["source"])

    # ---- recall engine ----
    def test_related_words_find_prison_for_jail(self):
        items = [s for s in STARTER if s["who"] in ("lucia", "both")]
        top = recall("Why was Lucia in jail?", items)[0]
        self.assertEqual(top["id"], "s-lucia-1")

    def test_unrelated_question_returns_nothing(self):
        self.assertEqual(recall("pizza recipe", STARTER), [])

    # ---- guests ----
    def test_guest_playing_jason_asks_about_lucia(self):
        self.assertEqual(self.c.post("/api/persona", json={"persona": "jason"}).status_code, 200)
        r = self.c.post("/api/recall", json={"q": "Why was Lucia in prison?", "persona": "jason"}).get_json()
        self.assertEqual(r["scope"], "starter")
        self.assertFalse(r["signed_in"])
        self.assertEqual(r["hits"][0]["id"], "s-lucia-1")
        self.assertTrue(all(h["kind"] == "starter" for h in r["hits"]))

    def test_notes_are_about_the_partner_not_the_player(self):
        as_jason = self.c.post("/api/recall", json={"q": "Cal Hampton friend", "persona": "jason"}).get_json()
        self.assertNotIn("s-jason-3", [h["id"] for h in as_jason["hits"]])
        as_lucia = self.c.post("/api/recall", json={"q": "Cal Hampton friend", "persona": "lucia"}).get_json()
        self.assertEqual(as_lucia["hits"][0]["id"], "s-jason-3")

    def test_demo_notes_list_matches_what_recall_searches(self):
        notes = self.c.get("/api/demo-notes?persona=jason").get_json()["notes"]
        ids = {n["id"] for n in notes}
        self.assertIn("s-lucia-1", ids)
        self.assertNotIn("s-jason-1", ids)
        self.assertEqual(self.c.get("/api/demo-notes?persona=nobody").status_code, 400)

    def test_pronouns_find_the_right_note_and_read_as_you(self):
        r = self.c.post("/api/recall", json={"q": "How does she see me?", "persona": "jason"}).get_json()
        self.assertEqual(r["hits"][0]["id"], "s-lucia-3")
        self.assertIn("a life with you", r["hits"][0]["text"])

    def test_every_suggested_prompt_gets_an_answer(self):
        for who, persona in PERSONAS.items():
            for prompt in persona["prompts"]:
                r = self.c.post("/api/recall", json={"q": prompt, "persona": who}).get_json()
                self.assertTrue(r["hits"], f"{who}: no answer for {prompt!r}")

    def test_guest_cannot_use_notes(self):
        self.assertEqual(self.c.get("/api/notes").status_code, 401)
        self.assertEqual(self.c.post("/api/notes", json={"body": "hello there"}).status_code, 401)

    def test_bad_persona_rejected(self):
        self.assertEqual(self.c.post("/api/persona", json={"persona": "tommy"}).status_code, 400)

    # ---- accounts ----
    def test_register_login_logout(self):
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(self.c.get("/api/me").get_json()["user"]["username"], "alex_test")
        self.c.post("/api/logout", json={})
        self.assertIsNone(self.c.get("/api/me").get_json()["user"])
        bad = self.c.post("/api/login", json={"username": "alex_test", "password": "wrong-password-1"})
        self.assertEqual(bad.status_code, 401)
        ok = self.c.post("/api/login", json={"username": "ALEX_TEST", "password": "correct-horse-1"})
        self.assertEqual(ok.status_code, 200)

    def test_password_and_username_rules(self):
        self.assertEqual(self.register(name="ab").status_code, 400)
        self.assertEqual(self.register(name="has space").status_code, 400)
        self.assertEqual(self.register(pw="short").status_code, 400)

    def test_duplicate_username(self):
        self.register()
        self.assertEqual(self.register(client=self.app.test_client()).status_code, 409)

    def test_password_is_not_stored_in_plain_text(self):
        self.register(pw="correct-horse-1")
        raw = Path(self.app.config["DB_PATH"]).read_bytes()
        self.assertNotIn(b"correct-horse-1", raw)

    def test_login_is_rate_limited(self):
        codes = [self.c.post("/api/login", json={"username": "nobody", "password": "x" * 12}).status_code for _ in range(12)]
        self.assertIn(429, codes)

    # ---- own notes ----
    def test_signed_in_user_adds_and_recalls_own_notes(self):
        self.register()
        self.c.post("/api/persona", json={"persona": "lucia"})
        r = self.c.post("/api/notes", json={"title": "Sunset deal", "body": "Agreed to split the cooking on weekends.", "tags": "chores, weekend"})
        self.assertEqual(r.status_code, 201)
        hit = self.c.post("/api/recall", json={"q": "who does the cooking", "persona": "lucia", "scope": "mine"}).get_json()
        self.assertEqual(hit["hits"][0]["kind"], "mine")
        self.assertEqual(hit["hits"][0]["title"], "Sunset deal")
        both = self.c.post("/api/recall", json={"q": "cooking and prison", "persona": "lucia", "scope": "both"}).get_json()
        kinds = {h["kind"] for h in both["hits"]}
        self.assertEqual(kinds, {"mine", "starter"})

    def test_notes_are_private_between_users_and_characters(self):
        self.register()
        self.c.post("/api/notes", json={"body": "A secret plan about the lighthouse.", "persona": "lucia"})
        other = self.app.test_client()
        self.register(client=other, name="someone_else")
        r = other.post("/api/recall", json={"q": "lighthouse", "persona": "lucia", "scope": "mine"}).get_json()
        self.assertEqual(r["hits"], [])
        self.assertEqual(other.get("/api/notes").get_json()["notes"], [])
        mine_as_jason = self.c.post("/api/recall", json={"q": "lighthouse", "persona": "jason", "scope": "mine"}).get_json()
        self.assertEqual(mine_as_jason["hits"], [])

    def test_cannot_delete_someone_elses_note(self):
        self.register()
        nid = self.c.post("/api/notes", json={"body": "Only mine to remove."}).get_json()["note"]["id"]
        other = self.app.test_client()
        self.register(client=other, name="someone_else")
        self.assertEqual(other.delete(f"/api/notes/{nid}", json={}).status_code, 404)
        self.assertEqual(self.c.delete(f"/api/notes/{nid}", json={}).status_code, 200)

    def test_note_limits(self):
        self.register()
        self.assertEqual(self.c.post("/api/notes", json={"body": "x"}).status_code, 400)
        self.assertEqual(self.c.post("/api/notes", json={"body": "y" * 2001}).status_code, 400)

    def test_delete_account_removes_notes(self):
        self.register()
        self.c.post("/api/notes", json={"body": "Remember the lighthouse."})
        self.assertEqual(self.c.delete("/api/account", json={}).status_code, 200)
        raw = Path(self.app.config["DB_PATH"]).read_bytes()
        self.assertNotIn(b"lighthouse", raw)
        self.assertEqual(self.c.post("/api/login", json={"username": "alex_test", "password": "correct-horse-1"}).status_code, 401)

    # ---- safety ----
    def test_json_required_for_changes(self):
        self.assertEqual(self.c.post("/api/login", data="username=a&password=b").status_code, 415)

    def test_cross_site_origin_blocked(self):
        r = self.c.post("/api/persona", json={"persona": "jason"}, headers={"Origin": "https://evil.example"})
        self.assertEqual(r.status_code, 403)

    def test_security_headers(self):
        r = self.c.get("/health")
        self.assertIn("script-src 'self'", r.headers["Content-Security-Policy"])
        self.assertEqual(r.headers["X-Content-Type-Options"], "nosniff")

    def test_session_cookie_flags(self):
        self.register()
        cookie = [h for h in self.c.post("/api/logout", json={}).headers.getlist("Set-Cookie")]
        self.assertTrue(any("HttpOnly" in c and "SameSite=Lax" in c for c in cookie))

    def test_static_page_served(self):
        self.assertEqual(self.c.get("/").status_code, 200)
        self.assertEqual(self.c.get("/static/app.js").status_code, 200)
        self.assertEqual(self.c.get("/static/app.css").status_code, 200)

    def test_page_has_no_inline_script_and_labels_demo_as_public(self):
        html = (Path(__file__).resolve().parents[1] / "static" / "index.html").read_text(encoding="utf-8")
        import re
        for tag in re.findall(r"<script\b[^>]*>", html):
            self.assertIn("src=", tag, "Inline scripts are blocked by the CSP")
        self.assertIn("This is a public demo", html)
        self.assertEqual(html.count("<h1"), 2)  # one per view; only one is visible at a time

    def test_auto_date_and_category_extraction_and_ingest(self):
        self.register()
        n = self.c.post("/api/notes", json={"body": "Her birthday is October 14 and she loves iced oat matcha."}).get_json()["note"]
        self.assertEqual(n["event_date"], "2026-10-14")
        self.assertEqual(n["category"], "date")

        ing = self.c.post("/api/ingest", json={
            "source_type": "chat",
            "raw_text": "[9:15 PM] Taylor: Don't forget our anniversary is 06/03!\n[9:16 PM] Taylor: Also allergic to peanuts.",
        })
        self.assertEqual(ing.status_code, 201)
        data = ing.get_json()
        self.assertEqual(data["count"], 2)
        dates = [item["event_date"] for item in data["notes"] if item["event_date"]]
        self.assertIn("2026-06-03", dates)

        hit = self.c.post("/api/recall", json={"q": "when is our anniversary", "scope": "mine"}).get_json()
        self.assertTrue(any("06/03" in h["text"] for h in hit["hits"]))


if __name__ == "__main__":
    unittest.main()
