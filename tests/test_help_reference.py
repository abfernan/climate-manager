"""Keep the Help setting defaults and bounds aligned with backend validation."""
import ast
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "custom_components" / "climate_manager"


class HelpReferenceTests(unittest.TestCase):
    def test_documented_defaults_and_bounds(self):
        tree = ast.parse((ROOT / "policy.py").read_text())
        defaults = next(ast.literal_eval(n.value) for n in tree.body
                        if isinstance(n, ast.Assign) and any(
                            isinstance(t, ast.Name) and t.id == "SETTINGS" for t in n.targets))
        validator = next(n for n in tree.body
                         if isinstance(n, ast.FunctionDef) and n.name == "validate_settings")
        bounds = next(ast.literal_eval(n.value) for n in validator.body
                      if isinstance(n, ast.Assign) and any(
                          isinstance(t, ast.Name) and t.id == "bounds" for t in n.targets))
        js = (ROOT / "frontend" / "panel.js").read_text()
        for key, expected in (("GUIDE_SETTING_DEFAULTS", defaults),
                              ("GUIDE_SETTING_BOUNDS", {k: list(v) for k, v in bounds.items()})):
            match = re.search(r"const " + key + r"=(.*?);\n", js)
            self.assertIsNotNone(match)
            self.assertEqual(json.loads(match.group(1)), expected)
