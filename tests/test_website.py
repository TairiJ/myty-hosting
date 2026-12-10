import unittest
from pathlib import Path


class WebsiteValidationTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).parents[1]
        self.html_file = self.root / 'src' / 'index.html'

    def test_html_file_exists_and_is_not_empty(self):
        self.assertTrue(self.html_file.exists(), 'src/index.html must exist')
        self.assertGreater(self.html_file.stat().st_size, 500, 'src/index.html should not be empty')

    def test_html_structure(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('<!doctype html>', content.lower(), 'Missing doctype declaration')
        self.assertIn('<html', content.lower(), 'Missing html tag')
        self.assertIn('<head>', content.lower(), 'Missing head tag')
        self.assertIn('<body>', content.lower(), 'Missing body tag')

    def test_site_identity_and_components(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('myty.world', content, 'Missing reference to myty.world')

    def test_landing_page_pitch_sections_exist(self):
        content = self.html_file.read_text(encoding='utf-8')
        for section_id in ('id="work"', 'id="rag"', 'id="craft"', 'id="code"', 'id="contact"'):
            self.assertIn(section_id, content, f'Landing page is missing {section_id}')
        self.assertIn('href="/portfolio/"', content, 'Landing page must link to the portfolio')
        self.assertIn('docs/RAG_BLUEPRINT.md', content, 'RAG section must link to the public blueprint')
        self.assertIn('https://museum.myty.world', content, 'Landing page must link to the Museum')

    def test_rag_demo_is_interactive_and_clearly_synthetic(self):
        content = self.html_file.read_text(encoding='utf-8')
        for case in ('subtext', 'agreement', 'draft'):
            self.assertIn(f'data-case="{case}"', content, f'Demo is missing the {case} question')
        self.assertIn('made-up messages', content, 'Demo must say it uses made-up messages')
        self.assertIn('is not a real person', content, 'Demo must say the demo contact is fictional')

    def test_images_have_alt_text_and_exist_locally(self):
        import re
        content = self.html_file.read_text(encoding='utf-8')
        self.assertEqual(len(re.findall(r'<h1[\s>]', content)), 1, 'Page must have exactly one h1')
        for tag in re.findall(r'<img\b[^>]*>', content):
            self.assertRegex(tag, r'alt="[^"]+"', f'Image without alt text: {tag}')
            src = re.search(r'src="([^"]+)"', tag).group(1)
            if not src.startswith(('http://', 'https://', 'data:')):
                self.assertTrue((self.html_file.parent / src).is_file(), f'Image file missing: {src}')

    def test_public_code_never_shows_an_empty_loading_state(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertGreaterEqual(content.count('class="repo-card"'), 2, 'Public code needs static fallback cards')
        self.assertNotIn('Loading current public projects', content)

    def test_name_is_ty_and_top_of_page_has_no_music_or_barber_lines(self):
        import re
        content = self.html_file.read_text(encoding='utf-8')
        self.assertNotRegex(content, r'\bTizz\b', 'The name on the page is Ty')
        top = content[content.index('<body>'):content.index('id="work"')]
        for word in ('barber', 'melodic', 'artist'):
            self.assertNotIn(word, top.lower(), f'"{word}" should stay out of the top of the page for now')
        self.assertNotIn('<figure', top, 'The hero has no photo')
        self.assertNotIn('Barbering &amp; Style', content, 'Say hello no longer offers barbering and style')
        self.assertIn('open.spotify.com', content)
        self.assertIn('music.apple.com', content)

    def test_menu_order(self):
        import re
        content = self.html_file.read_text(encoding='utf-8')
        nav = re.search(r'<nav class="site-nav".*?</nav>', content, re.S).group(0)
        labels = re.findall(r'<a [^>]*>([^<]+)</a>', nav)
        self.assertEqual(labels, ['Portfolio', 'Museum', 'Work', 'Code', 'RAG app', 'Craft', 'Say hello'])

    def test_alex_demo_accepts_typed_questions(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('id="askAlexInput"', content)
        self.assertIn('id="kbList"', content, 'The demo lists what it knows about Alex')
        self.assertIn('My Forward Deployed AI Engineer portfolio', content)

    def test_qa_environment_is_visibly_marked(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('id="qaStrip"', content)
        self.assertIn("indexOf('qa.')", content)

    def test_calculator_has_been_removed(self):
        content = self.html_file.read_text(encoding='utf-8').lower()
        for leftover in ('id="calculator"', 'id="calcresult"', 'calc-key', 'calchistory', 'creator calculator'):
            self.assertNotIn(leftover, content, f'Calculator remnant still on the page: {leftover}')

    def test_dockerfile_exists(self):
        dockerfile = self.root / 'Dockerfile'
        self.assertTrue(dockerfile.exists(), 'Dockerfile must exist in root')
        content = dockerfile.read_text(encoding='utf-8')
        self.assertIn('FROM', content, 'Dockerfile must contain FROM instruction')
        self.assertIn('COPY', content, 'Dockerfile must contain COPY instruction')


    def test_documentation_integrity(self):
        required_docs = [
            self.root / 'AGENTS.md',
            self.root / 'docs' / 'ARCHITECTURE.md',
            self.root / 'docs' / 'AGILE_WORKFLOW.md',
            self.root / 'docs' / 'HOSTING_STRATEGY.md',
            self.root / 'docs' / 'BACKLOG.md',
            self.root / '.github' / 'PULL_REQUEST_TEMPLATE.md',
            self.root / '.github' / 'ISSUE_TEMPLATE' / 'feature_request.md',
            self.root / '.github' / 'ISSUE_TEMPLATE' / 'bug_report.md',
            self.root / '.github' / 'ISSUE_TEMPLATE' / 'task.md',
        ]
        for doc in required_docs:
            self.assertTrue(doc.exists(), f'Missing required documentation file: {doc}')
            self.assertGreater(doc.stat().st_size, 50, f'Documentation file should not be empty: {doc}')


    def test_private_data_fence_is_in_place(self):
        required = ['data/', '*.json', 'qdrant_storage/', 'chroma/']
        agent_ignore = (self.root / '.antigravityignore').read_text(encoding='utf-8')
        for pattern in required:
            self.assertIn(pattern, agent_ignore, f'.antigravityignore must list {pattern}')
        git_ignore = (self.root / '.gitignore').read_text(encoding='utf-8')
        for pattern in ('data/', 'qdrant_storage/', 'chroma/'):
            self.assertIn(pattern, git_ignore, f'.gitignore must list {pattern}')
        docker_ignore = (self.root / '.dockerignore').read_text(encoding='utf-8')
        self.assertIn('data/', docker_ignore, '.dockerignore must list data/')
        agents = (self.root / 'AGENTS.md').read_text(encoding='utf-8')
        self.assertIn('Private Data Fence', agents, 'AGENTS.md must keep the Private Data Fence section')
        self.assertIn('NEVER Ingest Private Data', agents)

    def test_portfolio_and_rag_links_present(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('/portfolio/', content)
        self.assertIn('memory-lane.myty.world', content)

        portfolio_html = self.root / 'src' / 'portfolio' / 'index.html'
        self.assertTrue(portfolio_html.exists(), 'src/portfolio/index.html mirror must exist')
        p_content = portfolio_html.read_text(encoding='utf-8')
        self.assertIn('Forward Deployed', p_content)
        self.assertIn('C3 AI', p_content)
        self.assertIn('In Progress', p_content)
        self.assertIn('https://memory-lane.myty.world', p_content)
        self.assertNotIn('rag.myty.world', p_content)


class MuseumWebsiteTests(unittest.TestCase):
    def test_museum_source_exists(self):
        root = Path(__file__).parents[1]
        self.assertTrue((root / "museum" / "index.html").exists())
        self.assertTrue((root / "museum" / "src" / "main.jsx").exists())

    def test_multistage_dockerfile(self):
        root = Path(__file__).parents[1]
        dockerfile = (root / "Dockerfile.museum").read_text(encoding="utf-8")
        self.assertIn("FROM node:", dockerfile)
        self.assertIn("RUN npm run build", dockerfile)
        self.assertIn("FROM httpd:", dockerfile)

    def test_root_dockerfile_still_serves_landing_page(self):
        root = Path(__file__).parents[1]
        dockerfile = (root / "Dockerfile").read_text(encoding="utf-8")
        self.assertIn("COPY src/", dockerfile)
        self.assertNotIn("museum", dockerfile)

    def test_domain_routes_exist(self):
        root = Path(__file__).parents[1]
        compose = (root / "deploy" / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("myty.world", compose)
        self.assertIn("qa.myty.world", compose)
        self.assertIn("museum.myty.world", compose)


if __name__ == '__main__':
    unittest.main()
