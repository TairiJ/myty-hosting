"""FastAPI server for the lightweight At The Helm RAG application."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from rag_engine import HelmRAGEngine, PERMITTED_SCOPES

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = Path(os.environ.get("HELM_DB_PATH", str(BASE_DIR / "data" / "helm_rag.db")))

engine = HelmRAGEngine(db_path=DB_PATH)

app = FastAPI(
    title="At The Helm — Lightweight RAG Studio",
    version="1.0.0",
    description="Citation-grounded RAG application with recursive chunking, import records, and BYOK Gemini/OpenAI support.",
)


class ImportRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    content: str = Field(..., min_length=20)
    source_type: str = Field(default="user-upload")
    license_scope: str = Field(default="user-supplied")
    source_url: str = Field(default="")


class AskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    top_k: int = Field(default=3, ge=1, le=6)
    scope: str | None = Field(default=None)
    import_id: str | None = Field(default=None)
    provider: str | None = Field(default="auto")


@app.get("/")
def serve_home() -> FileResponse:
    """Serve the At The Helm dashboard UI."""
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health_check() -> JSONResponse:
    """Return service health and corpus counts for Traefik/Docker verification."""
    stats = engine.get_stats()
    return JSONResponse(
        {
            "status": "ok",
            "service": "at-the-helm-rag",
            "permitted_scopes": sorted(PERMITTED_SCOPES),
            "server_default_key_configured": bool(
                os.environ.get("GEMINI_API_KEY") or os.environ.get("OPENAI_API_KEY")
            ),
            **stats,
        }
    )


@app.get("/api/imports")
def get_imports() -> dict[str, Any]:
    """Return all recorded source imports."""
    imports = engine.list_imports()
    return {"count": len(imports), "imports": imports}


@app.get("/api/chunks")
def get_chunks(import_id: str | None = None, scope: str | None = None) -> dict[str, Any]:
    """Return stored chunks with optional import_id or license_scope filtering."""
    chunks = engine.list_chunks(import_id=import_id, scope=scope)
    return {"count": len(chunks), "chunks": chunks}


@app.post("/api/import")
def create_import(payload: ImportRequest) -> dict[str, Any]:
    """Import a permitted text/markdown document and chunk it recursively."""
    try:
        record = engine.import_document(
            title=payload.title,
            content=payload.content,
            source_type=payload.source_type,
            license_scope=payload.license_scope,
            source_url=payload.source_url,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    chunks = engine.list_chunks(import_id=record["import_id"])
    return {"import_record": record, "chunks_created": len(chunks), "sample_chunk": chunks[0] if chunks else None}


@app.post("/api/import-file")
async def import_file(
    file: UploadFile = File(...),
    title: str = Form(default=""),
    license_scope: str = Form(default="user-supplied"),
    source_url: str = Form(default=""),
) -> dict[str, Any]:
    """Import an uploaded .txt, .md, or .pdf file into the RAG knowledge base."""
    raw_bytes = await file.read()
    filename = file.filename or "uploaded-source.txt"
    resolved_title = title.strip() or filename

    if filename.lower().endswith(".pdf"):
        try:
            from io import BytesIO
            from pypdf import PdfReader

            reader = PdfReader(BytesIO(raw_bytes))
            text = "\n\n".join(page.extract_text() or "" for page in reader.pages).strip()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=f"Could not extract PDF text: {exc}") from exc
    else:
        text = raw_bytes.decode("utf-8", errors="replace")

    try:
        record = engine.import_document(
            title=resolved_title,
            content=text,
            source_type="user-file-upload",
            license_scope=license_scope,
            source_url=source_url,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    chunks = engine.list_chunks(import_id=record["import_id"])
    return {"import_record": record, "chunks_created": len(chunks), "sample_chunk": chunks[0] if chunks else None}


@app.post("/api/ask")
def ask_question(
    payload: AskRequest,
    x_api_key: str | None = Header(default=None),
    x_provider: str | None = Header(default=None),
) -> dict[str, Any]:
    """Run retrieval + optional BYOK Gemini/OpenAI synthesis and return full trace."""
    try:
        return engine.ask(
            question=payload.question,
            top_k=payload.top_k,
            scope=payload.scope,
            import_id=payload.import_id,
            api_key=x_api_key,
            provider=x_provider or payload.provider,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/eval")
def run_built_in_eval(
    x_api_key: str | None = Header(default=None),
    x_provider: str | None = Header(default=None),
) -> dict[str, Any]:
    """Run the three Build Guide retrieval evaluation queries and report pass status."""
    cases = [
        {
            "id": "eval-1-vector-vs-graph",
            "question": "Why did At The Helm choose a vector-first architecture over a standalone graph database?",
            "expected_import": "imp-helm-arch-001",
            "expect_refusal": False,
        },
        {
            "id": "eval-2-career-fde",
            "question": "What did LinkedIn 2025 and Stanford AI Index 2026 report about AI engineering and Forward Deployed Engineer roles?",
            "expected_import": "imp-career-mkt-002",
            "expect_refusal": False,
        },
        {
            "id": "eval-3-out-of-scope-refusal",
            "question": "What was the confidential Q4 net profit margin of Acme Aerospace Corp in 1998?",
            "expected_import": None,
            "expect_refusal": True,
        },
    ]
    results = []
    passed = 0
    for case in cases:
        res = engine.ask(
            question=case["question"],
            top_k=3,
            api_key=x_api_key,
            provider=x_provider,
        )
        if case["expect_refusal"]:
            ok = bool(res["refused"])
        else:
            ok = (not res["refused"]) and (
                res["import_record"] is not None
                and res["import_record"]["import_id"] == case["expected_import"]
            )
        if ok:
            passed += 1
        results.append({
            "id": case["id"],
            "question": case["question"],
            "passed": ok,
            "refused": res["refused"],
            "top_import_id": res["import_record"]["import_id"] if res["import_record"] else None,
            "top_score": res["retrieved_passages"][0]["score"] if res["retrieved_passages"] else 0.0,
            "model_mode": res["model_mode"],
        })
    return {"passed": passed, "total": len(cases), "results": results}
