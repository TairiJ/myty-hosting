import unittest
from pathlib import Path


class MuseumWebsiteTests(unittest.TestCase):
    def test_museum_source_exists(self):
        root = Path(__file__).parents[1]
        self.assertTrue((root / "museum" / "index.html").exists())
        self.assertTrue((root / "museum" / "src" / "main.jsx").exists())

    def test_multistage_dockerfile(self):
        root = Path(__file__).parents[1]
        dockerfile = (root / "Dockerfile").read_text(encoding="utf-8")
        self.assertIn("FROM node:", dockerfile)
        self.assertIn("RUN npm run build", dockerfile)
        self.assertIn("FROM httpd:", dockerfile)

    def test_domain_routes_exist(self):
        root = Path(__file__).parents[1]
        compose = (root / "deploy" / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("myty.world", compose)
        self.assertIn("qa.myty.world", compose)