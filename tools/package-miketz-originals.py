#!/usr/bin/env python3
"""Package exact published TFTT Originals without modifying the PDFs."""
import hashlib
import importlib.util
import pathlib
import tempfile
import zipfile

SPEC = importlib.util.spec_from_file_location("pilot", pathlib.Path(__file__).with_name("pdf-search-pilot.py"))
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)
EXPECTED_MD5 = {
  "In the Margins": "39aaf45bc8caf1d9401ce059ccf34c22",
  "Insights from the Chizkuni": "6b779db32f4066f21255a4893a2853f1",
  "Parsha Pearls from the Ramban": "ebe2dac084e403b7565ad8d801dc484b",
  "Parsha Puzzles": "93bf36f59e932d9d8ff3ae28b0b3cd18",
  "Parsha Questions & Answers": "324fe3896cb63cb808c947294393893c",
  "Questions Beneath the Surface": "121b71d0482dfccd22fda76274846e5a",
  "Stories for the Shabbos Table": "1c7afef5410215612d454c80203a8eb6",
  "The Illustrated Parsha": "22498c4e0dc75e1d5845de623e138dbf",
  "Treasures from the Medrash": "08c4005650bb54499be6d64822df0828"
}

def main():
    assert len(pilot.SAMPLES) == len(EXPECTED_MD5) == 9
    assert sum(s[2] for s in pilot.SAMPLES) == 18
    with tempfile.TemporaryDirectory(prefix="tftt-public-originals-") as root:
        root = pathlib.Path(root)
        output = pathlib.Path("TFTT_Miketz_5787_Nine_Originals.zip")
        files = []
        for i,sample in enumerate(pilot.SAMPLES,1):
            title, key, count, size = sample
            work = root / str(i)
            work.mkdir()
            pdf = work / pathlib.Path(key).name
            pilot.fetch_sample(sample,pdf)
            data = pdf.read_bytes()
            assert len(data) == size
            assert hashlib.md5(data, usedforsecurity=False).hexdigest() == EXPECTED_MD5[title], "Published version changed; reconcile before packaging"
            _,metrics = pilot.extract(pdf,count,work)
            assert metrics["status"] == "text_candidate"
            files.append((pdf,title.replace("&","and")+" - Miketz 5787.pdf"))
            print(f"Verified {title}: {count} pages, {size} bytes")
        with zipfile.ZipFile(output,"w",compression=zipfile.ZIP_DEFLATED) as archive:
            for pdf,name in files:
                archive.write(pdf,name)
        with zipfile.ZipFile(output) as archive:
            assert len(archive.namelist()) == 9 and archive.testzip() is None
            for pdf,name in files:
                assert archive.read(name) == pdf.read_bytes()
        print(f"Verified ZIP: {len(files)} unchanged PDFs, 18 pages, {output.stat().st_size} bytes")
if __name__ == "__main__":
    main()
