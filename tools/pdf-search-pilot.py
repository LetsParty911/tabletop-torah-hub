#!/usr/bin/env python3
"""Read-only TFTT PDF extraction and search pilot. No secrets, database writes,
external AI, persistent extracted text, OCR, or public search endpoint."""
import argparse
import collections
import json
import pathlib
import re
import resource
import subprocess
import tempfile
import unicodedata
import urllib.parse
import urllib.request

BASE = "https://kwdeyzumetmjcvtbqnzl.supabase.co/storage/v1/object/public/pdfs/"
MAX_BYTES = 16 * 1024 * 1024
MAX_TEXT_BYTES = 1024 * 1024
MAX_PAGES = 12
# Verified published TFTT-owned catalogue editions and storage object sizes.
# A replaced file is held for re-verification rather than silently substituted.
SAMPLES = [
    ("In the Margins", "Mikeitz/1796643694442_TFTT_In_the_Margins_Mikaitz_5787.pdf", 3, 129887),
    ("Insights from the Chizkuni", "Mikeitz/1796611458408_Chizkuni_Insights_Miketz_5787.pdf", 1, 128155),
    ("Parsha Pearls from the Ramban", "Mikeitz/1796616357038_TFTT_Ramban_Mikaitz_5787_R5.pdf", 1, 67927),
    ("Parsha Puzzles", "Mikeitz/1796607679429_TFTT_Parsha_Puzzles_Miketz_5787.pdf", 2, 1336085),
    ("Parsha Questions & Answers", "Mikeitz/1796607645228_Parshas_Miketz_Questions_and_Answers_5787_TFTT.pdf", 2, 927897),
    ("Questions Beneath the Surface", "Mikeitz/1796568710020_TFTT_Questions_Beneath_the_Surface_Miketz_5787.pdf", 4, 479988),
    ("Stories for the Shabbos Table", "Mikeitz/1796679284972_Stories_For_The_Shabbos_Table_Mikeitz_5787.pdf", 3, 5566391),
    ("The Illustrated Parsha", "Mikeitz/1796575426287_TFTT_The_Illustrated_Parsha_Miketz_5787.pdf", 1, 4368754),
    ("Treasures from the Medrash", "Mikeitz/1796617102772_Treasures_from_the_Medrash_Mikeitz_5787.pdf", 1, 5853372),
]
ALIASES = {
    "miketz": "mikeitz", "mikketz": "mikeitz", "mikaitz": "mikeitz",
    "vayeitzei": "vayetzei", "bereshit": "bereishis",
    "shabbat": "shabbos", "midrash": "medrash",
    "joseph": "yosef", "moses": "moshe",
    "jacob": "yaakov", "yaakov": "yaakov",
    "pharaoh": "paroh", "paro": "paroh",
}
PROBES = ["Yosef", "Joseph", "Pharaoh", "dream", "Miketz", "יוסף", "פרעה", "חלום"]

def tokens(text):
    # Keep Hebrew letters, discard niqqud/cantillation and bidi formatting.
    normalized = "".join(ch for ch in unicodedata.normalize("NFKD", text).casefold()
                         if unicodedata.category(ch) not in {"Mn", "Mc", "Me", "Cf"})
    words = re.findall(r"[^\W_]+", normalized, flags=re.UNICODE)
    return [ALIASES.get(w, w) for w in words]

def matches(page_tokens, query):
    q = set(tokens(query))
    return bool(q) and q <= set(page_tokens)

def limit_child_output():
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_TEXT_BYTES, MAX_TEXT_BYTES))
    resource.setrlimit(resource.RLIMIT_CPU, (20, 20))

def poppler(args, output):
    with open(output, "wb") as f:
        subprocess.run(args, stdout=f, stderr=subprocess.DEVNULL, check=True,
                       timeout=25, preexec_fn=limit_child_output)
    if output.stat().st_size > MAX_TEXT_BYTES:
        raise ValueError("output_limit")
    return output.read_text(encoding="utf-8", errors="replace")

def extract(path, expected_pages, directory):
    if path.stat().st_size > MAX_BYTES or path.stat().st_size < 5:
        raise ValueError("file_size")
    with path.open("rb") as f:
        if f.read(5) != b"%PDF-":
            raise ValueError("not_pdf")
    info = poppler(["pdfinfo", str(path)], directory / "info.txt")
    match = re.search(r"^Pages:\s+(\d+)\s*$", info, flags=re.MULTILINE)
    if not match:
        raise ValueError("page_count_missing")
    pages = int(match.group(1))
    if not 1 <= pages <= MAX_PAGES or pages != expected_pages:
        raise ValueError("page_count_changed_or_limit")
    raw = poppler(["pdftotext", "-enc", "UTF-8", "-layout", str(path), "-"], directory / "text.txt")
    parts = raw.split("\f")
    if parts and not parts[-1].strip():
        parts.pop()
    # Page boundaries are important for later page-aware search.
    if len(parts) != pages:
        raise ValueError("page_boundary_mismatch")
    result = [tokens(p) for p in parts]
    usable = sum(len(set(p)) >= 20 and sum(len(w) for w in p) >= 100 for p in result)
    hebrew = sum(bool(re.search(r"[\u05D0-\u05EA]", w)) for p in result for w in p)
    replacement_chars = raw.count("\ufffd")
    metrics = {
        "pages": pages, "pages_with_substantial_text": usable,
        "tokens": sum(map(len, result)), "hebrew_tokens": hebrew,
        "replacement_characters": replacement_chars,
        "status": "text_candidate" if usable == pages and replacement_chars == 0 else
                  "partial_text_review" if usable > 0 else "insufficient_text_review",
    }
    return result, metrics

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("redirect_not_allowed")

def fetch_sample(sample, target):
    _, key, _, size = sample
    if sample not in SAMPLES or not 1 <= size <= MAX_BYTES:
        raise ValueError("not_allowlisted")
    url = BASE + urllib.parse.quote(key, safe="/")
    request = urllib.request.Request(url, headers={"User-Agent": "TFTT-ReadOnly-PDF-Index-Pilot/1.0"})
    opener = urllib.request.build_opener(NoRedirect())
    with opener.open(request, timeout=20) as response:
        if response.status != 200:
            raise ValueError("http_status")
        length = response.headers.get("Content-Length")
        if length is not None and (not length.isdigit() or int(length) != size):
            raise ValueError("catalogue_size_changed")
        data = response.read(size + 1)
        if len(data) != size:
            raise ValueError("catalogue_size_changed")
        target.write_bytes(data)

def run_live():
    aggregate = collections.Counter()
    probes = collections.Counter()
    failures = 0
    for sample in SAMPLES:
        label, _, pages, size = sample
        try:
            with tempfile.TemporaryDirectory(prefix="tftt-index-pilot-") as tmp:
                directory = pathlib.Path(tmp)
                path = directory / "sample.pdf"
                fetch_sample(sample, path)
                extracted, metrics = extract(path, pages, directory)
                aggregate[metrics["status"]] += 1
                for q in PROBES:
                    if any(matches(p, q) for p in extracted):
                        probes[q] += 1
                # Do not emit text, file contents, snippets or credentials.
                print(json.dumps({"publication": label, "expected_bytes": size, **metrics}, ensure_ascii=False), flush=True)
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            failures += 1
            print(json.dumps({"publication": label, "status": "failed", "error_type": type(error).__name__}), flush=True)
    print(json.dumps({"samples": len(SAMPLES), "failed": failures, "classifications": dict(aggregate),
                      "probe_matching_editions": dict(probes),
                      "note": "Token counts are preliminary, not a visual/source quality certification."}, ensure_ascii=False))
    # Extraction errors block release; image-heavy samples are review items, not errors.
    return 1 if failures or not aggregate["text_candidate"] else 0

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True,
                        help="Read the nine explicitly allowlisted public original PDFs")
    parser.parse_args()
    raise SystemExit(run_live())

if __name__ == "__main__":
    main()
