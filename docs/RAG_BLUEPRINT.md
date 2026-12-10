# Project Blueprint — Interpersonal Communication & Context RAG

> **Status:** Blueprint (Part 1). No private data is stored in this repository and none may be added. See [AGENTS.md, Section 7](../AGENTS.md#7-private-data-fence-hard-rules).
> **Working name:** *MemoryLane*.
> **Replaces:** the retired "At The Helm" RAG studio.
> **Where it runs:** the real app runs **only on your own machine**. Anything shown publicly at `memory-lane.myty.world` is a demo built on public, non-private data (starter knowledge about two fictional game characters plus whatever notes a visitor chooses to type in).

---

## 1. Core Concept

A **local-first Personal Communication & Relationship Context Engine**, modelled on a clinical longitudinal case-file: the history is the evidence, and every answer points back to it.

Instead of generic advice about how to reply to a significant other, the system indexes months of communication history to:

- **Decode subtext** by comparing a new message with how similar moments went before.
- **Track recurring emotional patterns** across weeks and months.
- **Recall past agreements** exactly as they were made.
- **Draft replies in your own texting voice**, grounded in how you really write.

Everything runs on your own machine. No private message leaves it.

---

## 2. System Architecture & Data Pipeline

```mermaid
flowchart LR
    subgraph Sources["Case File (local only)"]
        A[Chat exports<br/>iMessage / WhatsApp / Discord]
        B[Voice memos]
        C[Personal notes<br/>boundaries, compromises, dates]
    end
    B -->|faster-whisper, local| T[Transcripts]
    A --> S[Session chunker]
    T --> S
    C --> N[Note parser]
    S --> M[Metadata tagger<br/>date, sender, topic, tone]
    N --> M
    M --> E[Local embeddings<br/>sentence-transformers]
    E --> Q[(Qdrant, local)]
    Q --> R[Hybrid retrieval<br/>dense + keyword + filters]
    R --> L[Ollama, local LLM]
    Y[(Your sent messages<br/>style collection)] --> L
    L --> O[Answer with citations<br/>or draft replies]
```

### 2.1 Data sources: the "case file"

| Source | What it adds | How it is prepared |
|---|---|---|
| **Chat exports** (iMessage, WhatsApp, Discord) | The conversation history | Chunked by **conversation session / time window**, never by single line, so context stays intact |
| **Voice-memo transcripts** | Things said out loud | Transcribed locally with Whisper (`faster-whisper`); the audio never leaves the machine |
| **Structured personal notes** | Agreed boundaries, past compromises, gift ideas, triggers, stressful calendar milestones | Written as short, dated entries; each one becomes its own chunk |

**Chunking rule.** A new session starts when the gap between messages exceeds a threshold (start with 4 hours). Each chunk keeps its timestamps and sender labels inside the text, is capped at roughly 500 tokens, and overlaps the next chunk by a few messages so a thought is never cut in half.

### 2.2 Chunk metadata

Every chunk carries the fields below, so a question can filter before it searches.

| Field | Example | Used for |
|---|---|---|
| `date` | `2026-10-14` | Compare this month against last quarter |
| `sender` | `me` / `partner` / `note` | Separate your words from theirs |
| `topic` | `chores`, `family-visit`, `plans` | Narrow to one subject |
| `emotional_tone` | `warm`, `neutral`, `stressed`, `tense`, `playful` | Find similar moments |
| `source` | `imessage`, `whatsapp`, `voice`, `note` | Trust and citation |
| `session_id` | `s-0412` | Link a chunk back to its full conversation |

`topic` and `emotional_tone` are **estimates** produced locally at ingest time. They are search aids, not facts, and the app must say so.

### 2.3 Retrieval strategy

1. **Metadata filtering.** Narrow by `date`, `sender`, `topic` and `emotional_tone` first. A "this month vs last quarter" question runs two filtered searches and compares them.
2. **Hybrid search.** Combine two signals and merge the rankings:
   - *Dense vectors* for meaning and subtext (`sentence-transformers`).
   - *Keyword / sparse search* for exact names, dates and recurring phrases.
3. **Style grounding.** A **separate collection** holds only your own sent messages. Before any draft, the system retrieves examples of your natural syntax, punctuation and slang and passes them to the model as the voice to match.

### 2.4 Collections

| Collection | Contents | Search type |
|---|---|---|
| `case_file` | Session chunks from chats and voice transcripts | Hybrid (dense + sparse) + filters |
| `agreements` | Dated notes: boundaries, compromises, milestones | Hybrid + filters |
| `my_voice` | Your own sent messages only | Dense, used for style examples |

### 2.5 Local stack and the Qdrant decision

| Layer | Choice |
|---|---|
| Embeddings | `sentence-transformers` (small English model to start) |
| Vector store | **Qdrant**, running locally in Docker |
| Generation | **Ollama** with an instruct model that fits your hardware |
| Speech to text | `faster-whisper`, local |

**Why Qdrant over ChromaDB:** the retrieval plan depends on filtering by date, sender, topic and tone while also running hybrid dense-plus-keyword search. Qdrant supports both natively (payload filters, sparse vectors, rank fusion), where ChromaDB would need the keyword half built by hand. ChromaDB is simpler for a first prototype; Qdrant is the better fit for this design.

---

## 3. Example Queries It Solves

**Subtext detection.**
> "They just texted 'I'm fine, just tired' after I brought up weekend plans. Check our last 3 months of texts. Is this normal work exhaustion, or the same pattern from when they got overwhelmed before their family visited?"

*Flow:* filter to the last 3 months, search for similar phrasing and the preceding context, pull the "before the family visit" sessions, and compare. The answer cites the specific sessions it relied on.

**Conflict resolution.**
> "We're arguing about chores again. Pull up the exact compromise we agreed on back in October."

*Flow:* filter `agreements` and `case_file` to October, `topic = chores`, keyword search on "chores" and "agreed". The answer quotes the exact messages with dates.

**Voice-matched drafting.**
> "Draft three replies that acknowledge their stress from Tuesday without sounding formal or robotic."

*Flow:* retrieve Tuesday's session for context, retrieve examples from `my_voice`, then generate three drafts in your phrasing.

---

## 4. Privacy and Safety

- **Local only.** Embeddings, vector store, speech-to-text and the language model all run on your machine. The app makes no outbound calls.
- **Data stays out of the repo.** Real data lives in a folder outside this repository and is mounted **read-only** into the local containers. This repo ignores `data/`, `*.json` exports and vector database folders (`.gitignore`, `.dockerignore`, `.antigravityignore`).
- **Agents are fenced off.** AI coding agents may work from the schema and synthetic test data only. They never read the real files.
- **Real data never goes on the server.** The Droplet may host a public demo with synthetic data only. If the real app is ever exposed beyond your machine, it must sit behind authentication, and doing so weakens the local-first promise.
- **Citations on every claim.** Answers link back to the messages they came from. If the evidence is thin, the app says so instead of guessing.
- **Not a therapist or a verdict.** The app surfaces patterns and drafts; it does not diagnose the other person's feelings, and nothing is ever sent automatically. You stay the author of every message.
- **Their messages, handled with care.** The history includes another person's words. Keep the index private, do not share it, and delete it when the relationship or the project ends.

---

## 5. Build Phases

| Phase | Goal | Done when |
|---|---|---|
| **0. Fixtures** | Synthetic, made-up conversations for tests and demos | Tests run with zero real data |
| **1. Ingest** | Parse one export, chunk by session, tag metadata, store in Qdrant | A chunk can be looked up with its metadata |
| **2. Retrieve** | Metadata filters + hybrid search + citations | Both example "recall" queries return the right sessions on fixtures |
| **3. Voice** | `my_voice` collection and drafting | Drafts reflect a sample voice in tests |
| **4. Interface** | Soft, calm UI behind a login | Usable on a phone |
| **5. Voice memos** | Local Whisper transcription | A memo appears in search with a citation |

---

## 6. Open Questions

- Which chat platform comes first (iMessage, WhatsApp or Discord)?
- Which Ollama model fits the hardware that will run it?
- ~~Should the public subdomain host a demo?~~ Decided: yes. `memory-lane.myty.world` hosts a demo with a Jason/Lucia starter knowledge base and sign-in. The real, private app still never runs on the Droplet.
- What is the final product name?
