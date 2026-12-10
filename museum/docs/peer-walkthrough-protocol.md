# Improve Checkpoint — Real Classmate Walkthrough Protocol & Issue Log

> **Course Integrity Rule:** Per IS-373 Studio guidelines, AI roleplay or simulated personas do **not** count as peer review. Use this 3-minute script with one **real classmate** outside our 4-person group (in class on Dec 8 / Dec 10 or asynchronously before Dec 11 at 11:59 p.m.), open a GitHub Issue for the exact friction or bug they hit, push a fix + regression check, and have them retry.

---

## 1. Uncoached Task Prompt to Hand Your Classmate
Send your classmate the live hosted URL (without explaining how the UI works) and give them **only** this 3-part prompt:

> *"Without any hints from us, please try to do these 3 things on our Content System:*
> *1. Ask the system: `Why does adding a WHERE filter return too few results from an approximate index?` and verify whether the answer's claim matches the original `pgvector` documentation and which human reviewer approved it.*
> *2. Switch the search dropdown to the `PostgreSQL Full-Text Keyword Search` alternative on that same question and see what changes.*
> *3. Without entering an editorial key, try to import a duplicate `https://github.com/pgvector/pgvector#querying` URL or click `Approve` on a chunk, and tell us what happens or anything that felt confusing."*

---

## 2. Pre-Walkthrough Rehearsal Fixes Already Shipped (`tests/improve_regression.test.js`)
*(Note: Logged honestly as **internal rehearsal fixes**, separate from the live classmate observation below.)*

1. **URL Fragment & Trailing-Slash Canonicalization (`src/db/storage.js`):**
   - *Problem spotted in rehearsal:* Submitting `https://github.com/pgvector/pgvector/#readme` and later `https://github.com/pgvector/pgvector#querying` with edited text bypassed `UNIQUE(source_url)` because the `#fragment` and trailing `/` differed.
   - *Fix & Regression Check:* Stripped `#fragment` and trailing `/` in `validatePermittedUrl()` while keeping per-chunk `#section_anchor` deep links (`tests/improve_regression.test.js` Check 1 — `HTTP 409` verified).
2. **Direct Source-Link Beside Every Claim & On-Demand `GET /api/chunks/:id` Endpoint (`src/server.js`, `src/db/storage.js`):**
   - *Problem spotted in rehearsal:* Reviewers had to look across to the right-hand inspector pane before seeing a direct `Source ↗` link next to each generated claim, and single-chunk lookups relied solely on preloaded browser memory.
   - *Fix & Regression Check:* Added an inline `Source ↗` anchor beside every claim citation button plus `GET /api/chunks/:id` (enforcing `404` on unapproved drafts for public visitors, `200` with full provenance once approved — `tests/improve_regression.test.js` Check 2).

---

## 3. Real Classmate Walkthrough Record (Fill In Immediately After 3-Minute Session)
- **Classmate Reviewer & Date:** `[FILL IN REAL CLASSMATE NAME & DATE, e.g., Dec 8 or Dec 10, 2026]`
- **Task Given (Uncoached):** Trace one claim to its permitted `pgvector` source passage, check reviewer provenance, and test duplicate/visitor import behavior.
- **Problem / Friction Observed (First Try):** `[FILL IN WHAT THEY ACTUALLY HIT + LINK GITHUB ISSUE: https://github.com/TairiJ/IS-373-Group-Project/issues/X]`
- **What Our Team Changed (Commit / PR & Test):** `[FILL IN COMMIT/PR LINK & WHAT CHANGED]`
- **What Happened on Classmate's Retry:** `[FILL IN ACTUAL RETRY OUTCOME]`

