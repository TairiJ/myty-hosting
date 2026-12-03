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
        self.assertIn('calculator', content.lower(), 'Missing calculator section')
        self.assertIn('id="calcResult"', content, 'Missing calculator display element')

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


    def test_calculator_del_resets_queue_after_eval(self):
        content = self.html_file.read_text(encoding='utf-8')
        # Verify doDel handles isError and justEvaled by calling doAC() to clear the operation queue
        self.assertIn('function doDel()', content)
        self.assertIn('if (isError || justEvaled) {\n          doAC();', content)

    def test_calculator_equals_does_not_repeat_after_result(self):
        content = self.html_file.read_text(encoding='utf-8')
        # Verify doEquals guards against repeated evaluation and clears operator
        self.assertIn('if (isError || operator === null || justEvaled || awaitingOperand || display === \'\') return;', content)
        self.assertIn('operator = null;', content)

    def test_calculator_equals_requires_second_operand(self):
        content = self.html_file.read_text(encoding='utf-8')
        # Verify doEquals requires an actual second operand before calculating
        self.assertIn('const cur = parseFloat(display);', content)

    def test_calculator_error_state_handling(self):
        content = self.html_file.read_text(encoding='utf-8')
        # Verify isError state variable exists
        self.assertIn('let isError', content)
        # Verify inputNum resets error state on number typing
        self.assertIn('if (isError) {\n          isError = false;\n          display = v;', content)
        # Verify guards against operators, decimals, and sci functions during error state
        self.assertIn('function inputDecimal() {\n        if (isError) return;', content)
        self.assertIn('function inputOp(rawOp) {\n        if (isError) return;', content)
        self.assertIn('function doSci(fn) {\n        if (isError) return;', content)

    def test_portfolio_and_rag_links_present(self):
        content = self.html_file.read_text(encoding='utf-8')
        self.assertIn('/portfolio/', content)
        self.assertIn('at-the-helm.myty.world', content)

        portfolio_html = self.root / 'src' / 'portfolio' / 'index.html'
        self.assertTrue(portfolio_html.exists(), 'src/portfolio/index.html mirror must exist')
        p_content = portfolio_html.read_text(encoding='utf-8')
        self.assertIn('Forward Deployed', p_content)
        self.assertIn('C3 AI', p_content)
        self.assertIn('In Progress', p_content)
        self.assertIn('https://at-the-helm.myty.world', p_content)


if __name__ == '__main__':
    unittest.main()
