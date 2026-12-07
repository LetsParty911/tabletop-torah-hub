import importlib.util
import pathlib
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).with_name("pdf-search-pilot.py")
SPEC = importlib.util.spec_from_file_location("pilot", SCRIPT)
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)

def fixture_pdf(path):
    # Self-contained synthetic PDF; no publisher content or third-party data.
    content = b"BT /F1 12 Tf 50 700 Td (Yosef saw a dream in Miketz.) Tj ET"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
    ]
    data = b"%PDF-1.4\n"
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data += str(i).encode() + b" 0 obj\n" + obj + b"\nendobj\n"
    xref = len(data)
    data += b"xref\n0 6\n0000000000 65535 f \n"
    data += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets[1:])
    data += f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    path.write_bytes(data)

class PilotTests(unittest.TestCase):
    def test_complete_miketz_pilot_manifest(self):
        self.assertEqual(len(pilot.SAMPLES), 9)
        self.assertEqual(sum(sample[2] for sample in pilot.SAMPLES), 18)
        self.assertEqual({sample[0] for sample in pilot.SAMPLES}, {
            "In the Margins", "Insights from the Chizkuni",
            "Parsha Pearls from the Ramban", "Parsha Puzzles",
            "Parsha Questions & Answers", "Questions Beneath the Surface",
            "Stories for the Shabbos Table", "The Illustrated Parsha",
            "Treasures from the Medrash",
        })

    def test_normalization_and_exact_tokens(self):
        self.assertTrue(pilot.matches(pilot.tokens("Yosef in Mikeitz"), "Joseph Miketz"))
        self.assertFalse(pilot.matches(pilot.tokens("dreamer"), "dream"))
        self.assertFalse(pilot.matches(pilot.tokens("Yosef"), "Yosef Pharaoh"))
        self.assertFalse(pilot.matches(pilot.tokens("Yosef"), ""))
        self.assertTrue(pilot.matches(pilot.tokens("יוֹסֵף"), "יוסף"))
        self.assertTrue(pilot.matches(pilot.tokens("פַּרְעֹה"), "פרעה"))

    def test_poppler_extraction_and_limits(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = pathlib.Path(tmp)
            pdf = d / "fixture.pdf"
            fixture_pdf(pdf)
            pages, stats = pilot.extract(pdf, 1, d)
            self.assertEqual(stats["pages"], 1)
            self.assertTrue(pilot.matches(pages[0], "Joseph dream"))
            self.assertEqual(stats["status"], "insufficient_text_review")
            with self.assertRaisesRegex(ValueError, "page_count_changed"):
                pilot.extract(pdf, 2, d)
            pdf.write_bytes(b"NOT-A-PDF")
            with self.assertRaisesRegex(ValueError, "not_pdf"):
                pilot.extract(pdf, 1, d)

    def test_non_allowlisted_remote_file_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "not_allowlisted"):
                pilot.fetch_sample(("unknown", "../not-approved.pdf", 1, 10), pathlib.Path(tmp) / "out")

if __name__ == "__main__":
    unittest.main()
