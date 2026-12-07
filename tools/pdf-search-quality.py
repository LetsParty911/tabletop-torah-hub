#!/usr/bin/env python3
"""Read-only, English-only body-token quality candidate for the exact nine reviewed PDFs.
The edition-specific profiles must NOT be reused for different file hashes.
No database writes, raw text output, publication text artifacts, or public release."""
import hashlib
import importlib.util
import json
import pathlib
import re
import tempfile
import unicodedata

SPEC = importlib.util.spec_from_file_location("pilot", pathlib.Path(__file__).with_name("pdf-search-pilot.py"))
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)

# MD5 is a storage identity check, not a cryptographic trust mechanism.
# The nine layouts were visually reviewed; leading nonblank masthead lines are
# excluded from body search, not from the separate metadata catalogue.
PROFILES = {
    "In the Margins": ("39aaf45bc8caf1d9401ce059ccf34c22", (3,3,3)),
    "Insights from the Chizkuni": ("6b779db32f4066f21255a4893a2853f1", (7,)),
    "Parsha Pearls from the Ramban": ("ebe2dac084e403b7565ad8d801dc484b", (5,)),
    "Parsha Puzzles": ("93bf36f59e932d9d8ff3ae28b0b3cd18", (5,5)),
    "Parsha Questions & Answers": ("324fe3896cb63cb808c947294393893c", (4,4)),
    "Questions Beneath the Surface": ("121b71d0482dfccd22fda76274846e5a", (3,1,1,1)),
    "Stories for the Shabbos Table": ("1c7afef5410215612d454c80203a8eb6", (4,4,4)),
    "The Illustrated Parsha": ("22498c4e0dc75e1d5845de623e138dbf", (3,)),
    "Treasures from the Medrash": ("08c4005650bb54499be6d64822df0828", (3,)),
}
VARIANTS = {
    **pilot.ALIASES,
    "dreams":"dream", "dreamed":"dream", "brothers":"brother",
    "goblets":"goblet", "storehouses":"storehouse", "candles":"candle",
    "lamps":"lamp", "lights":"light", "mitzvot":"mitzvah",
    "mitzvos":"mitzvah", "mitzvahs":"mitzvah",
    "hanukkah":"chanukah", "hanukah":"chanukah", "chanukkah":"chanukah",
}
FOOTER = re.compile(
    r"©\s*20\d\d|all rights reserved|^free to print and share\b"
    r"|^modification, commercial use\b"
    r"|^another publication requires prior written permission\.?$"
    r"|^noncommercial printing and sharing permitted\b"
    r"|^provided the publication remains unaltered and attribution is retained\.?$"
    r"|^is retained\.?$|^issue no\.\s*\d+"
    r"|^torahforthetable\.com\s*(?:weekly divrei torah.*)?$"
    r"|^torah for the table series\s*[∙·•|]\s*torahforthetable\.com\s*\d+\s*/\s*\d+$"
    r"|^insights from the chizkuni\s+torahforthetable\.com\s*$", re.I)
COMBINED_SOURCE = re.compile(
    r"^torah for the table\s*[•·|]\s*torahforthetable\.com\s+sources:", re.I)

def english_tokens(text):
    normalized = "".join(c for c in unicodedata.normalize("NFKD", text).casefold()
                         if unicodedata.category(c) not in {"Mn", "Mc", "Me", "Cf"})
    return [VARIANTS.get(w, w) for w in re.findall(r"[^\W_]+", normalized)
            if re.fullmatch(r"[a-z0-9]+", w)]

def query_tokens(text):
    # Do not silently answer Hebrew or mixed-script queries with English-only matches.
    if re.search(r"[\u0590-\u05ff]", text):
        raise ValueError("hebrew_review_required")
    if len(text) > 200:
        raise ValueError("query_length_limit")
    terms = sorted(set(english_tokens(text)))
    if not 1 <= len(terms) <= 8 or any(len(t) > 100 for t in terms):
        raise ValueError("query_token_limit")
    return terms

def body_text(page, leading):
    lines = [line.strip() for line in page.splitlines() if line.strip()]
    if len(lines) <= leading:
        raise ValueError("layout_profile_mismatch")
    result = []
    for line in lines[leading:]:
        if FOOTER.search(line):
            continue
        # Preserve meaningful source references on the mixed branding/source line.
        if COMBINED_SOURCE.match(line):
            line = re.split(r"(?i)sources:", line, maxsplit=1)[1]
        result.append(line)
    return "\n".join(result)

def candidate(raw, profile):
    parts = raw.split("\f")
    if parts and not parts[-1].strip():
        parts.pop()
    if len(parts) != len(profile):
        raise ValueError("layout_profile_page_mismatch")
    pages = [sorted(set(english_tokens(body_text(p, leading))))
             for p, leading in zip(parts, profile)]
    if any(not 20 <= len(p) <= 5000 or max(map(len, p)) > 100 for p in pages):
        raise ValueError("candidate_token_limits")
    return pages

PROBES = ["dream","dreams","Yosef","Joseph","Pharaoh","grain famine","goblet Binyamin",
          "menorah","Hanukkah","Chanukah","copyright","reserved","torahforthetable","dreamer"]

def main():
    assert {s[0] for s in pilot.SAMPLES} == set(PROFILES)
    documents = []
    for sample in pilot.SAMPLES:
        title, _, count, size = sample
        md5, profile = PROFILES[title]
        with tempfile.TemporaryDirectory(prefix="tftt-quality-pilot-") as tmp:
            root = pathlib.Path(tmp)
            pdf = root / "source.pdf"
            pilot.fetch_sample(sample, pdf)
            if hashlib.md5(pdf.read_bytes(), usedforsecurity=False).hexdigest() != md5:
                raise ValueError("edition_hash_changed")
            original, metrics = pilot.extract(pdf, count, root)
            if metrics["status"] != "text_candidate":
                raise ValueError("source_quality_gate")
            pages = candidate((root / "text.txt").read_text(encoding="utf-8"), profile)
            documents.append(pages)
            print(json.dumps({"publication":title,"pages":len(pages),
                              "body_unique_terms_per_page":list(map(len,pages))}))
    assert len(documents) == 9 and sum(map(len,documents)) == 18
    stats = {}
    for probe in PROBES:
        terms = set(query_tokens(probe))
        hits = [sum(terms <= set(page) for page in pages) for pages in documents]
        stats[probe] = {"editions":sum(n > 0 for n in hits),"pages":sum(hits)}
    assert stats["dream"] == stats["dreams"]
    assert stats["Yosef"] == stats["Joseph"]
    assert stats["Hanukkah"] == stats["Chanukah"]
    for word in ("copyright","reserved","torahforthetable","dreamer"):
        assert stats[word]["pages"] == 0, "unexpected boilerplate or substring match"
    for word in ("dream","Yosef","grain famine","goblet Binyamin","menorah","Chanukah"):
        assert stats[word]["pages"] > 0, "positive probe lost"
    print(json.dumps({"probe_results":stats,"scope":"read-only English body-search candidate; not released"}))

if __name__ == "__main__":
    main()
