#!/usr/bin/env python3
"""One-time encrypted handoff for the nine approved public originals.
No production credentials, plaintext tokens, or raw PDF text in CI output.
Only encrypted payloads are emitted; the private key never enters GitHub.
"""
import base64
import hashlib
import importlib.util
import json
import pathlib
import subprocess
import tempfile

SCRIPT = pathlib.Path(__file__).with_name("pdf-search-pilot.py")
SPEC = importlib.util.spec_from_file_location("pilot", SCRIPT)
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)

MANIFEST = [["In the Margins","0f80d083-0969-4f2d-8cc2-0900ba92c0fd","39aaf45bc8caf1d9401ce059ccf34c22"],["Insights from the Chizkuni","1c883acf-6c34-43ad-a523-ea5f19ac1d0e","6b779db32f4066f21255a4893a2853f1"],["Parsha Pearls from the Ramban","f0d80133-77d6-4ff4-9c50-6947b7d819cf","ebe2dac084e403b7565ad8d801dc484b"],["Parsha Puzzles","0e0c63b5-9bae-4aa7-a19f-d3d09573c215","93bf36f59e932d9d8ff3ae28b0b3cd18"],["Parsha Questions & Answers","72aadf1b-6637-49ce-988c-809448f5bb1d","324fe3896cb63cb808c947294393893c"],["Questions Beneath the Surface","bdea09c2-2c1d-437f-a4f4-d9c919e8dde1","121b71d0482dfccd22fda76274846e5a"],["Stories for the Shabbos Table","008ec33a-e7c0-4826-b60c-e26dd9d1ab0c","1c7afef5410215612d454c80203a8eb6"],["The Illustrated Parsha","f5037cf3-a24a-47f6-9cee-6c999f15c066","22498c4e0dc75e1d5845de623e138dbf"],["Treasures from the Medrash","ed9d38ec-56b6-432d-95ff-9a9a39db49ee","08c4005650bb54499be6d64822df0828"]]
PUBLIC_KEY = "mQENBGsXONsBCADND5/csS0C5/bFvxJwAWz75Su5WATQbYPjHnT6noZAw7K/XGwrtuMPUy2jsthLD3m0tp1wC3PJuxzMU9bzLjNFmUHMkMtYN/HohVnwAR8zU+Cx6mNcKaZUVWDVXtbUxUumc3FPS3uCCGUpiOUQYfX6qbQGk8o6giE2mq5/ljQtum//RotvFDUJ2qGsIzyjfz0ezx3sVH3S0cbSD8ENO9J7p+A8WQRwfpApNgNDf5FlynTpD8Kd+8jgthjz0Wppeff0bu25TkoxK2eI5IJOWIgM6g3YN651YLf1JVdnRQdOqz1Ve8prOuXIffS4iiEEqWziwgY1+17v582PbiRrlgivABEBAAG0QFRGVFQgdGVtcG9yYXJ5IGluZGV4IHRyYW5zZmVyIDxpbmRleC1waWxvdEB0b3JhaGZvcnRoZXRhYmxlLmNvbT6JAVQEEwEKAD4WIQS6sJmsdTKG2+GCmqTHVtnfmyHDWgUCaxc42wIbDQUJAAFRgAULCQgHAgYVCgkICwIEFgIDAQIeAQIXgAAKCRDHVtnfmyHDWgGkB/0f5OkvKg5w7G6Cv0idUZz79xiZ77CyUSUMjG9Xu50zTO3ewRSUg3iAkeB9hXK5XaR8bx/oPuHajif2gNdwKfH4xVxu8AkZmCASrvWHwg1DPyswYcc/UNikh1O55w8GifAaDTxX2UGXCoaWZl1/HknJ12KpGbr76rBBUAgeDluskBMR2NPHd6iuuQnn6JPpbiOfUcsigEUqpv1p79R0L1fjPBJiyiW5y0NiGC8DcMyo5/vT2XdcA7bRod0G5d95prZOl/2ieWyNXSTQm1hvpEEtmHY17uijQJEXecVvD2L8cjQlVrcvi+mYfSVeXK9xbwzsLwOVVqcdVRTWvyc8I0SC"
FINGERPRINT = "BAB099AC753286DBE1829AA4C756D9DF9B21C35A"

def main():
    samples = {s[0]: s for s in pilot.SAMPLES}
    assert len(samples) == len(MANIFEST) == 9
    assert set(samples) == {m[0] for m in MANIFEST}
    with tempfile.TemporaryDirectory(prefix="tftt-protected-handoff-") as tmp:
        root = pathlib.Path(tmp)
        gnupg = root / "gnupg"
        gnupg.mkdir(mode=0o700)
        gpg = ["gpg", "--homedir", str(gnupg), "--batch", "--no-tty"]
        subprocess.run(gpg + ["--import"], input=base64.b64decode(PUBLIC_KEY, validate=True),
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        for i, (name, pdf_id, md5) in enumerate(MANIFEST):
            work = root / str(i)
            work.mkdir()
            pdf = work / "source.pdf"
            pilot.fetch_sample(samples[name], pdf)
            data = pdf.read_bytes()
            if hashlib.md5(data, usedforsecurity=False).hexdigest() != md5:
                raise ValueError("storage_etag_mismatch")
            pages, metrics = pilot.extract(pdf, samples[name][2], work)
            if metrics["status"] != "text_candidate":
                raise ValueError("text_quality_gate")
            unique = [sorted(set(p)) for p in pages]
            if any(not p or len(p) > 5000 or any(len(t) > 100 for t in p) for p in unique):
                raise ValueError("page_token_limits")
            envelope = json.dumps({"pdf_id": pdf_id, "md5": md5,
                "sha256": hashlib.sha256(data).hexdigest(), "pages": unique},
                ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            if len(envelope) > 1048576:
                raise ValueError("payload_limit")
            encrypted = subprocess.run(gpg + ["--trust-model", "always",
                "--recipient", FINGERPRINT, "--cipher-algo", "AES256",
                "--compress-algo", "zlib", "--encrypt", "--output", "-"],
                input=envelope, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                check=True, timeout=30).stdout
            if not encrypted:
                raise ValueError("encryption_failed")
            # Keep lines bounded for CI log transport; no plaintext data.
            payload = base64.b64encode(encrypted).decode("ascii")
            chunks = [payload[j:j+3000] for j in range(0, len(payload), 3000)]
            for j, chunk in enumerate(chunks):
                print(f"TFTT_ENCRYPTED_V1 {pdf_id} {j+1}/{len(chunks)} {chunk}", flush=True)
            print(f"Verified and encrypted: {name}; pages={len(pages)}", flush=True)
    print("TFTT_ENCRYPTED_BATCH_COMPLETE 9", flush=True)

if __name__ == "__main__":
    main()
