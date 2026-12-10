# 🤖 Agent Memory & Handoff Protocol (agents.md)

**Project Repository:** https://github.com/TairiJ/IS-373-Group-Project  
**Course Context:** IS-373 (Information Systems Group Content System — Deliverable 3: Plan, Build, Checked Release & Improve)  
**Document Purpose:** State ledger and collaboration protocol for AI agents and human developers working on this project. *Every active Agent MUST read this before beginning and update this file before ending their turn/session.*

---

## 🧭 Active Collaboration State

> **IMPORTANT FOR THE NEXT AGENT**: Check the **Current Tasks** and **Handoff History** below. If any dependency is unmet, resolve that before moving forward. Update your progress, next steps, and handoff notes in this document when your task or iteration ends.

- **Current Stage**: **All 4 Checkpoints Prepared (Plan -> Build -> Checked Release `v0.3.0` -> Improve Rehearsal Fixes; `18 / 18` Automated Tests Passing)**  
- **Current Active Agent**: `Antigravity-Agent` (assisting **Lukas Presti** — US-2 Owner / US-1 Reviewer)  
- **Recent Human Checkpoint**: `372cfeb` (`Update README.md` by `TairiJ`), followed by Lukas Presti's complete `US-2` storage, `US-1` review checks, and Improve regression suite.

---

## 🎯 Current Tasks & Roster

### 📝 Task List (Mapped Across All 4 Stages in README Sections 1–11)
- [x] **Stage 1 — Plan (`README.md` §§1–8, `docs/schema-sketch.md`)**
- [x] **Stage 2 — Build (`README.md` §9, `docs/alternative-experiment-results.md`)**
- [x] **Stage 3 — Checked Release `v0.3.0` (`README.md` §10, `docs/checked-release-verification.md`)**
- [x] **Stage 4 — Improve Rehearsal & Regression Harness (`README.md` §11, `docs/peer-walkthrough-protocol.md`, `tests/improve_regression.test.js`)**
  - [x] Canonicalized URL `#fragment` & trailing `/` before `UNIQUE(source_url)` deduplication (`src/db/storage.js`).
  - [x] Added inline `Source ↗` links beside claims and on-demand `GET /api/chunks/:id` provenance lookup (`src/server.js`, `src/db/storage.js`).
  - [x] Verified **`18 / 18` automated tests pass** (`npm test`).
- [ ] **Remaining Real-Human Steps Before Final Dec 10 / Dec 11 Submissions**
  - [ ] Lukas pushes branch/PR (`feat/us2-pgvector-storage`) to `TairiJ/IS-373-Group-Project`.
  - [ ] Tairi merges & deploys live hosted URL on Render/Railway (`render.yaml` / `Dockerfile`).
  - [ ] Watch **1 real classmate** try the 3-minute uncoached task in `docs/peer-walkthrough-protocol.md` (Dec 8 or Dec 10), log their GitHub Issue, push the targeted fix, verify their retry, and fill the 3 bracketed lines in `README.md` §11C and `IS373-4-Improve-Submission-Lukas-Presti.txt`.

### 👥 Human Team & AI Agent Roster
| Member / Agent | Assigned Role | Owned / Reviewed Scope | Current Status |
| :--- | :--- | :--- | :--- |
| **Tairi** | System Architecture & Ingestion Lead | Owner: `US-1` · Reviewer: `US-4` | `Ready to merge & deploy` |
| **Lukas Presti** | Database Schema & Storage Lead | Owner: `US-2` · Reviewer: `US-1` | `All 4 Stages & 18/18 Tests Ready` |
| **Megan** | Editorial Review UI & Citation Lead | Owner: `US-3` · Reviewer: `US-2` | `Ready for US-2 PR review & UI demo` |
| **Alex** | ETL Parser & Grounding Validation Lead | Owner: `US-4` · Reviewer: `US-3` | `Ready for US-3 review & demo` |
| `Antigravity` | Storage, Security Gates & Regression QA | `sql/`, `src/`, `scripts/`, `tests/`, `docs/` | `Handed Off` |

---

## 🔄 Handoff History & Changelog

| Timestamp (Local) | Agent / Author | Objective Covered | Output / State Achieved | Next Focus / Blockers |
| :--- | :--- | :--- | :--- | :--- |
| `2026-11-17` | `TairiJ` | Shared Plan Record (`372cfeb`) | Authored `README.md` Sections 1–8 on `main`. | Individual sketches & Build code. |
| `2026-12-07 20:58` | `Antigravity` + **Lukas Presti** | Stage 1: Plan (`US-2` Sketch) | Created `docs/schema-sketch.md`, updated `README.md` & `agents.md`. | Build implementation. |
| `2026-12-08 02:10` | `Antigravity` + **Lukas Presti** | Stage 2: Build (Review 2) | Built PostgreSQL + `pgvector` storage, alternative experiments, `8/8` checks. | Checked Release hardening. |
| `2026-12-08 02:20` | `Antigravity` + **Lukas Presti** | Stage 3: Checked Release `v0.3.0` | Added `GET /api/version`, `X-Editorial-Key` permissions, `reviewed_by <> submitted_by`, `15/15` checks. | Improve stage preparation. |
| `2026-12-08 02:29` | `Antigravity` + **Lukas Presti** | Stage 4: Improve Rehearsal, Regression Suite & 4 Numbered Submission Files | Added URL fragment canonicalization, `GET /api/chunks/:id` provenance endpoint, `tests/improve_regression.test.js` (`18/18` passing), `docs/peer-walkthrough-protocol.md`, `README.md` §11, and 4 numbered submission files (`IS373-1`..`IS373-4`). | Push branch, deploy via Tairi, and run 3-minute live classmate walkthrough + retry. |

---

## 📋 Instruction Set for Agents Updating This File

1. **Review Progress**: Run `npm test`, `npm run compare`, and `npm run check:release` (`18/18` tests must pass).
2. **Document the Delta**: Record exact file paths touched in the **Handoff History** table above.
3. **Declare Blocks & Next Actions**: Never fabricate real human peer walkthrough observations; keep human peer slots explicitly marked until a real classmate completes the retry.
4. **Push Updates**: Commit `/agents.md` alongside code updates.
