#!/usr/bin/env python3
"""Read-only Storage snapshot, run outside the web app on an encrypted owner-controlled volume.
No upload, deletion, policy or database operations. Uses the existing authorized
legacy service-role environment in the owner's secure runtime; never send keys to chat.
This is an object backup component, NOT a complete database or site backup.
"""
import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected redirect; credentials were not forwarded")

def write_json(path, value):
    with path.open("x", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, sort_keys=True, indent=2)

def digest_file(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()

def object_key(bucket, name):
    return hashlib.sha256((bucket + "\0" + name).encode("utf-8")).hexdigest()

class Storage:
    def __init__(self, project, key):
        if not re.fullmatch(r"[a-z0-9]{20}", project):
            raise ValueError("Expected an exact hosted project ref")
        if not key:
            raise ValueError("Authorized service-role environment is required")
        self.base = "https://" + project + ".supabase.co/storage/v1"
        self.headers = {"apikey": key, "Authorization": "Bearer " + key,
                        "Accept-Encoding": "identity", "Cache-Control": "no-cache"}
        self.opener = build_opener(NoRedirect())

    def request(self, path, body=None):
        payload = None if body is None else json.dumps(body).encode()
        headers = dict(self.headers)
        if payload is not None:
            headers["Content-Type"] = "application/json"
        return self.opener.open(Request(self.base + path, data=payload, headers=headers), timeout=60)

    def json(self, path, body=None):
        with self.request(path, body) as f:
            return json.load(f)

    def inventory(self):
        buckets = self.json("/bucket")
        result = {}
        if not isinstance(buckets, list):
            raise ValueError("Unexpected bucket response")
        for bucket in buckets:
            bid = bucket["id"]
            if not isinstance(bucket.get("public"), bool):
                raise ValueError("Unknown visibility")
            folders, visited = [""], set()
            while folders:
                prefix = folders.pop()
                if prefix in visited:
                    raise ValueError("Duplicate folder listing")
                visited.add(prefix)
                offset = 0
                while True:
                    rows = self.json("/object/list/" + quote(bid, safe=""),
                        {"prefix": prefix, "limit": 1000, "offset": offset,
                         "sortBy": {"column": "name", "order": "asc"}})
                    if not isinstance(rows, list):
                        raise ValueError("Unexpected object listing")
                    for row in rows:
                        name = (prefix + "/" if prefix else "") + row["name"]
                        if row.get("id") is None:
                            folders.append(name)
                            continue
                        meta = row.get("metadata") or {}
                        size = meta.get("size")
                        if not isinstance(size, int) or isinstance(size, bool) or size < 0:
                            raise ValueError("Invalid object size; stop")
                        k = object_key(bid, name)
                        if k in result:
                            raise ValueError("Duplicate object; inventory may have changed")
                        result[k] = {"bucket": bid, "name": name, "public": bucket["public"],
                            "size": size, "id": row["id"], "updated_at": row.get("updated_at"),
                            "metadata": meta}
                    if len(rows) < 1000:
                        break
                    offset += len(rows)
        return sorted(buckets, key=lambda b: b["id"]), result

    def download(self, row, destination):
        if any(part in ("", ".", "..") for part in row["name"].split("/")):
            raise ValueError("Ambiguous storage object path; stop")
        path = "/object/authenticated/" + quote(row["bucket"], safe="") + "/" + quote(row["name"], safe="/")
        h, size = hashlib.sha256(), 0
        with self.request(path) as src, destination.open("xb") as out:
            while chunk := src.read(1024 * 1024):
                size += len(chunk)
                if size > row["size"]:
                    raise ValueError("Object grew during backup")
                h.update(chunk)
                out.write(chunk)
        if size != row["size"] or digest_file(destination) != h.hexdigest():
            raise ValueError("Object size or local checksum verification failed")
        return h.hexdigest()

def snapshot(store, target, expected_objects=None, expected_bytes=None):
    # Never overwrite a previous snapshot. Object names are hashed for local
    # filesystem safety; the private manifest maps them to their exact names.
    target.mkdir(mode=0o700, exist_ok=False)
    objects = target / "objects"
    objects.mkdir(mode=0o700)
    buckets, before = store.inventory()
    if expected_objects is not None and len(before) != expected_objects:
        raise RuntimeError("Object count differs from independent inventory")
    if expected_bytes is not None and sum(r["size"] for r in before.values()) != expected_bytes:
        raise RuntimeError("Object bytes differ from independent inventory")
    write_json(target / "inventory.initial.json", {"buckets": buckets, "objects": before})
    manifest = {}
    for k, row in sorted(before.items()):
        manifest[k] = {**row, "sha256": store.download(row, objects / k)}
    end_buckets, after = store.inventory()
    if buckets != end_buckets or before != after:
        raise RuntimeError("Source inventory changed; snapshot incomplete, retain for review")
    write_json(target / "manifest.json", {"buckets": buckets, "objects": manifest})
    for k, row in manifest.items():
        if (objects / k).stat().st_size != row["size"] or digest_file(objects / k) != row["sha256"]:
            raise RuntimeError("Final local verification failed")
    write_json(target / "STORAGE_SNAPSHOT_COMPLETE.json", {
        "objects": len(manifest), "bytes": sum(r["size"] for r in manifest.values()),
        "manifest_sha256": digest_file(target / "manifest.json"),
        "scope": "Storage objects and inventory only; database and restore test outstanding"})
    print(f"Storage snapshot verified: {len(manifest)} objects.")

def self_test():
    import tempfile
    class Fake:
        def __init__(self, drift=False):
            self.calls, self.drift = 0, drift
        def inventory(self):
            self.calls += 1
            row = {"bucket":"private","name":"folder/../odd.pdf","public":False,
                   "size":3,"id":"1","updated_at":"later" if self.drift and self.calls>1 else "first","metadata":{}}
            return [{"id":"private","public":False}], {object_key(row["bucket"],row["name"]):row}
        def download(self, row, dest):
            dest.write_bytes(b"abc")
            return digest_file(dest)
    with tempfile.TemporaryDirectory() as d:
        good = Path(d) / "good"
        snapshot(Fake(), good, 1, 3)
        assert (good / "STORAGE_SNAPSHOT_COMPLETE.json").is_file()
        for count, size in [(2, 3), (1, 4)]:
            mismatch = Path(d) / f"mismatch-{count}-{size}"
            try:
                snapshot(Fake(), mismatch, count, size)
            except RuntimeError:
                assert not (mismatch / "STORAGE_SNAPSHOT_COMPLETE.json").exists()
            else:
                raise AssertionError("Inventory mismatch was not detected")
        bad = Path(d) / "bad"
        try:
            snapshot(Fake(drift=True), bad)
        except RuntimeError:
            assert not (bad / "STORAGE_SNAPSHOT_COMPLETE.json").exists()
        else:
            raise AssertionError("Drift was not detected")
    print("Local snapshot self-test passed")

def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project")
    parser.add_argument("--destination", type=Path)
    parser.add_argument("--encrypted-volume-confirmed", action="store_true")
    parser.add_argument("--expected-objects", type=int)
    parser.add_argument("--expected-bytes", type=int)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    if not (args.project and args.destination and args.encrypted_volume_confirmed):
        parser.error("Project, a new directory on an encrypted volume, and explicit confirmation are required")
    if args.expected_objects is None or args.expected_objects < 0 or args.expected_bytes is None or args.expected_bytes < 0:
        parser.error("Independent expected object count and byte total are required")
    snapshot(Storage(args.project, os.environ.get("EXT_SUPABASE_SERVICE_ROLE_KEY")), args.destination,
             args.expected_objects, args.expected_bytes)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # No response body, key, private filename, URL or credentials in logs.
        print(f"Snapshot stopped ({type(exc).__name__}); no completion marker issued.", file=sys.stderr)
        sys.exit(1)
