import importlib.util
import pathlib
import unittest

SPEC = importlib.util.spec_from_file_location("quality", pathlib.Path(__file__).with_name("pdf-search-quality.py"))
quality = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(quality)

class QualityTests(unittest.TestCase):
    def test_variants_and_exact_terms(self):
        self.assertEqual(quality.query_tokens("Joseph dreamed"), quality.query_tokens("Yosef dreams"))
        self.assertEqual(quality.query_tokens("Hanukkah"), ["chanukah"])
        self.assertEqual(quality.query_tokens("Pharaoh"), ["paroh"])
        self.assertNotIn("dream", quality.english_tokens("dreamer"))
        self.assertNotIn("brother", quality.english_tokens("brotherhood"))

    def test_hebrew_and_query_bounds(self):
        for text in ("", "a b c d e f g h i", "x" * 201, "יוסף", "Yosef יוסף"):
            with self.assertRaises(ValueError):
                quality.query_tokens(text)

    def test_body_exclusion_preserves_torah_and_sources(self):
        raw = ("Publication masthead\nPharaoh had dreams and stored grain.\n"
               "TORAH FOR THE TABLE • TorahForTheTable.com    Sources: Bereishis 41:42\n"
               "© 2026 Torah For The Table Inc. All rights reserved.\n"
               "Free to print and share for noncommercial use.\n"
               "The dream concerns responsibility, not the word reserved in a footer.")
        # Do not apply a global stopword list: a substantive use of "reserved" survives.
        terms = quality.english_tokens(quality.body_text(raw, 1))
        for word in ("paroh","dream","grain","bereishis","responsibility","reserved"):
            self.assertIn(word, terms)
        for word in ("masthead","copyright","torahforthetable","noncommercial"):
            self.assertNotIn(word, terms)

    def test_page_profile_limits(self):
        self.assertEqual(len(quality.PROFILES),9)
        self.assertEqual(sum(len(p[1]) for p in quality.PROFILES.values()),18)
        with self.assertRaisesRegex(ValueError,"page_mismatch"):
            quality.candidate("one page\f",(0,0))

if __name__ == "__main__":
    unittest.main()
