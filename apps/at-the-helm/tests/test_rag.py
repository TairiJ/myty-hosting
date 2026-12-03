"""Unit and integration tests for the At The Helm RAG application."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

APP_DIR = Path(__file__).resolve().parents[1]
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

_TEST_IMPORT_DIR = tempfile.TemporaryDirectory()
os.environ.setdefault("HELM_DB_PATH", str(Path(_TEST_IMPORT_DIR.name) / "import_helm.db"))

import app as rag_app  # noqa: E402
from rag_engine import (  # noqa: E402
    HelmRAGEngine,
    detect_provider,
    estimate_tokens,
    recursive_chunk_text,
)


class AtTheHelmRAGTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "test_helm.db"
        self.engine = HelmRAGEngine(db_path=self.db_path)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_seeded_permitted_sources_and_chunks(self) -> None:
        imports = self.engine.list_imports()
        self.assertGreaterEqual(len(imports), 5)
        chunks = self.engine.list_chunks()
        self.assertGreaterEqual(len(chunks), 5)
        # Re-seeding is idempotent
        self.engine.seed_defaults()
        self.assertEqual(len(self.engine.list_imports()), len(imports))

    def test_recursive_chunker_targets_500_to_800_tokens(self) -> None:
        paragraph = (
            "Forward deployed engineering combines systems integration, cloud infrastructure, "
            "and citation-grounded retrieval workflows for enterprise delivery. "
        ) * 14
        long_doc = "\n\n".join(f"# Section {i}\n{paragraph}" for i in range(6))
        chunks = recursive_chunk_text(long_doc, target_min_tokens=500, target_max_tokens=800)
        self.assertGreaterEqual(len(chunks), 2)
        for chunk in chunks[:-1]:
            self.assertLessEqual(chunk["token_count"], 800)
            self.assertGreaterEqual(chunk["token_count"], 150)

    def test_import_rejects_disallowed_scope(self) -> None:
        with self.assertRaises(ValueError):
            self.engine.import_document(
                title="Scraped Paywalled Site",
                content="This content should be rejected by the scope policy guard.",
                license_scope="paywalled-scrape",
            )

    def test_import_creates_record_and_retrieves_new_source(self) -> None:
        rec = self.engine.import_document(
            title="C3 AI Federal FDE Brief",
            content=(
                "C3 AI Forward Deployed Engineers embed with federal agencies to deploy "
                "production AI pipelines, integrate enterprise datasets, and monitor latency."
            ),
            license_scope="public-docs",
            source_url="https://c3.ai/careers",
        )
        self.assertIsNotNone(rec)
        result = self.engine.ask(
            "What do C3 AI Forward Deployed Engineers do with federal agencies?"
        )
        self.assertFalse(result["refused"])
        self.assertEqual(result["import_record"]["import_id"], rec["import_id"])
        self.assertTrue(result["is_mocked"])
        self.assertIn("extractive-fallback", result["model_mode"])
        self.assertIn(rec["import_id"], result["answer"])

    def test_out_of_scope_question_is_refused(self) -> None:
        result = self.engine.ask(
            "What was the confidential Q4 net profit margin of Acme Aerospace Corp in 1998?"
        )
        self.assertTrue(result["refused"])
        self.assertEqual(result["model_mode"], "citation-guard-refusal")
        self.assertIn("Out-of-scope refusal", result["answer"])

    def test_provider_detection_for_gemini_and_openai_keys(self) -> None:
        self.assertEqual(detect_provider("AIzaSyFakeKey123", "auto"), "gemini")
        self.assertEqual(detect_provider("sk-proj-FakeKey123", "auto"), "openai")
        self.assertEqual(detect_provider("custom-key", "openai"), "openai")
        self.assertIsNone(detect_provider("", "auto"))

    def test_live_byok_routing_without_exposing_key(self) -> None:
        with patch("rag_engine._call_llm", return_value=("Vector-first saves RAM [imp-helm-arch-001-c00].", "gemini-2.5-flash")) as mock_call:
            res = self.engine.ask(
                "Why did At The Helm choose a vector-first architecture?",
                api_key="AIzaDummySessionKey999",
                provider="auto",
            )
        mock_call.assert_called_once()
        self.assertFalse(res["is_mocked"])
        self.assertEqual(res["provider_used"], "gemini")
        self.assertIn("live-gemini", res["model_mode"])
        self.assertNotIn("AIzaDummySessionKey999", str(res))

    def test_fastapi_endpoints_and_built_in_eval(self) -> None:
        orig_engine = rag_app.engine
        rag_app.engine = self.engine
        try:
            health = rag_app.health_check()
            self.assertEqual(health.status_code, 200)
            imports_payload = rag_app.get_imports()
            self.assertGreaterEqual(imports_payload["count"], 5)
            chunks_payload = rag_app.get_chunks(scope="open-license")
            self.assertGreater(chunks_payload["count"], 0)
            eval_payload = rag_app.run_built_in_eval(x_api_key=None, x_provider=None)
            self.assertEqual(eval_payload["passed"], eval_payload["total"])
            self.assertEqual(eval_payload["total"], 3)
        finally:
            rag_app.engine = orig_engine

    def test_estimate_tokens_positive(self) -> None:
        self.assertEqual(estimate_tokens(""), 0)
        self.assertGreater(estimate_tokens("Hello At The Helm RAG"), 3)


if __name__ == "__main__":
    unittest.main()
