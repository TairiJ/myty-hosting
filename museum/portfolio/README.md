# RAG Knowledge Museum

The React/Vite Three.js experience is available at `/portfolio/`. The page starts with a RAG-style search interface and transitions into a scroll-driven, four-surface wireframe archive. Approved source passages are loaded from the existing `/api/chunks` service and mapped to searchable entries. New Q&A entries are validated and saved in browser `localStorage` so they persist on that device and immediately appear in search and the 3D archive. The storage adapter is isolated in `src/knowledgeBase.js` for future replacement by a hosted database.

## Development

```bash
cd portfolio
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173/portfolio/`.

## Build and serve with the existing Node application

```bash
cd portfolio
npm install
npm run build
cd ..
npm start
```

Open `http://localhost:8000/portfolio/`. The existing museum at `/` and its API remain available. Portfolio static output is written to `public/portfolio` and served by the current Node server.

## Data notes

The initial archive imports approved passages from `/api/chunks`; it does not invent example portfolio records. Local additions contain a question, answer, category, source reference, confidence metadata, and creation time. They are browser-local prototype records; they do not upload documents or sync between browsers/users. Use a protected backend/vector database adapter before treating entries as shared or authoritative.

## Interactions

- Search by question, answer, category, or source reference; retrieved results show a match score and source citation.
- Use **＋ ADD TO DATABASE** to create a persistent local Q&A entry.
- Scroll the gallery to fly forward through entries mounted on the left/right walls, ceiling, and floor.
- Click an exhibit to inspect the full answer and source; **Ask follow-up in RAG** returns to the search hero with a prefilled prompt.
- The depth rail jumps to entries. **2D ARCHIVE INDEX** provides a searchable, keyboard-operable alternative.
