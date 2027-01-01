"""P34: add the sharper 360 px cover copies next to the existing ones.

Run offline in the authorized sandbox, never in the website runtime.
Defaults to dry-run. Storage API only, ADD ONLY:
  * never updates or deletes an original or an existing copy (x-upsert: false);
  * skips every cover whose 360 px copy already exists;
  * only covers that already have a current 160 px copy are handled, because the
    site offers the 360 px copy only beside a current 160 px copy;
  * the original PNG is downloaded and its md5 must equal the listed ETag
    (the same immutable version the site matches), else that cover is skipped;
  * no database reads or writes: the site finds the copies in the storage listing.
Every added file is appended to the manifest CSV and checked on its public URL.
"""
import argparse
import csv
import datetime
import hashlib
import io
import json
import os
import re
from pathlib import Path

import requests
from PIL import Image

BUCKET = "pdf-thumbs"
MEDIUM_MAX_BYTES = 98304  # MEDIUM_THUMB_MAX_BYTES in src/lib/verified-thumbnails.ts
SMALL_MAX_BYTES = 24576
BOX = (360, 466)

parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
parser.add_argument("--manifest", default="covers_manifest.csv")
parser.add_argument("--limit", type=int, default=0, help="at most this many new copies (0 = all)")
args = parser.parse_args()

url = os.environ.get("EXT_SUPABASE_URL")
key = os.environ.get("EXT_SUPABASE_SERVICE_ROLE_KEY")
if not url or not key:
    raise SystemExit("External admin credentials unavailable; no writes")
session = requests.Session()
session.headers.update({"apikey": key, "Authorization": "Bearer " + key,
                        "Accept-Encoding": "gzip, deflate"})


def listing():
    found, offset = [], 0
    while True:
        response = session.post(f"{url}/storage/v1/object/list/{BUCKET}",
            json={"prefix": "", "offset": offset, "limit": 1000,
                  "sortBy": {"column": "name", "order": "asc"}}, timeout=30)
        response.raise_for_status()
        page = response.json()
        found.extend(o for o in page if o.get("id") is not None)
        if len(page) < 1000:
            return found
        offset += 1000


def version_of(obj):
    etag = ((obj.get("metadata") or {}).get("eTag") or "").replace('"', "").lower()
    return etag if re.fullmatch(r"[a-f0-9]{32}", etag) else None


def render(png):
    image = Image.open(io.BytesIO(png))
    image = image.convert("RGBA") if image.mode in ("RGBA", "LA", "P") else image.convert("RGB")
    image.thumbnail(BOX, Image.Resampling.LANCZOS)
    for quality in (86, 78):
        out = io.BytesIO()
        image.save(out, format="WEBP", quality=quality, method=6)
        data = out.getvalue()
        if 0 < len(data) <= MEDIUM_MAX_BYTES:
            return data, image.size
    return None, image.size


objects = listing()
by_name = {o["name"]: o for o in objects}
plans, skipped = [], {"existing": 0, "no_small": 0, "no_version": 0, "changed": 0, "too_big": 0}
for obj in objects:
    match = re.fullmatch(r"([a-f0-9-]{36})\.png", obj["name"])
    if not match:
        continue
    pid, version = match.group(1), version_of(obj)
    if not version:
        skipped["no_version"] += 1
        continue
    small = (by_name.get(f"{pid}.{version}.small.webp") or {}).get("metadata") or {}
    if small.get("mimetype") != "image/webp" or not 0 < (small.get("size") or 0) <= SMALL_MAX_BYTES:
        skipped["no_small"] += 1
        continue
    path = f"{pid}.{version}.medium.webp"
    if path in by_name:
        skipped["existing"] += 1
        continue
    plans.append((pid, version, path))
if args.limit:
    plans = plans[: args.limit]
print(json.dumps({"mode": "apply" if args.apply else "dry-run", "objects": len(objects),
                  "toAdd": len(plans), "skipped": skipped}))

manifest = Path(args.manifest)
new_file = not manifest.exists()
added = 0
with manifest.open("a", newline="") as handle:
    writer = csv.writer(handle)
    if new_file:
        writer.writerow(["id", "version", "path", "bytes", "width", "height", "added_at_utc", "public_check"])
    for pid, version, path in plans:
        original = session.get(f"{url}/storage/v1/object/{BUCKET}/{pid}.png", timeout=30)
        original.raise_for_status()
        if hashlib.md5(original.content).hexdigest() != version:
            skipped["changed"] += 1
            print(json.dumps({"id": pid, "skip": "original changed since listing"}))
            continue
        data, size = render(original.content)
        if data is None:
            skipped["too_big"] += 1
            print(json.dumps({"id": pid, "skip": "over size budget"}))
            continue
        if not args.apply:
            print(json.dumps({"path": path, "bytes": len(data), "size": size, "dryRun": True}))
            continue
        response = session.post(f"{url}/storage/v1/object/{BUCKET}/{path}", data=data,
            headers={"Content-Type": "image/webp", "Cache-Control": "max-age=31536000",
                     "x-upsert": "false"}, timeout=30)
        if response.status_code in (400, 409) and "exists" in response.text.lower():
            skipped["existing"] += 1
            continue
        response.raise_for_status()
        public = requests.get(f"{url}/storage/v1/object/public/{BUCKET}/{path}",
                              headers={"Accept-Encoding": "gzip, deflate"}, timeout=30)
        check = "ok" if public.status_code == 200 and public.content == data else f"mismatch {public.status_code}"
        writer.writerow([pid, version, path, len(data), size[0], size[1],
                         datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), check])
        handle.flush()
        added += 1
print(json.dumps({"added": added, "skipped": skipped}))
