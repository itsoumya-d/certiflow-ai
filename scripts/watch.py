#!/usr/bin/env python3
"""Daily source watch: monitors official regulatory and compliance references for drift."""

from __future__ import annotations

import datetime as dt
import difflib
import hashlib
import json
import os
import pathlib
import re
import sys
import urllib.request

ROOT = pathlib.Path(os.environ.get("WATCH_ROOT", pathlib.Path(__file__).resolve().parent.parent))


def strip_markup(text: str) -> str:
    cleaned = re.sub(r"<script[\s\S]*?</script>", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"<style[\s\S]*?</style>", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def fetch_source_text(url: str, fixtures_dir: pathlib.Path | None = None) -> str | None:
    if fixtures_dir and fixtures_dir.exists():
        slug = re.sub(r"[^a-zA-Z0-9]+", "_", url).strip("_")[:60]
        fixture_file = fixtures_dir / f"{slug}.txt"
        if fixture_file.exists():
            return fixture_file.read_text(encoding="utf-8")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "CertiFlow-ComplianceWatch/1.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except Exception as exc:
        print(f"WARN: could not fetch {url}: {exc}", file=sys.stderr)
        return None


def run_watch(root: pathlib.Path = ROOT, fixtures_dir: pathlib.Path | None = None) -> dict:
    lock_path = root / "sources.lock.json"
    if not lock_path.exists():
        print("sources.lock.json not found, exiting cleanly.", file=sys.stderr)
        return {"updated": 0, "errors": 0}

    lock_data = json.loads(lock_path.read_text(encoding="utf-8"))
    jurisdiction = lock_data.get("jurisdiction", "GLOBAL")
    sources = lock_data.get("sources", [])

    watch_dir = root / "watch"
    country_watch_dir = watch_dir / jurisdiction
    country_watch_dir.mkdir(parents=True, exist_ok=True)

    latest_file = watch_dir / "latest.json"
    latest: dict = {}
    if latest_file.exists():
        try:
            latest = json.loads(latest_file.read_text(encoding="utf-8"))
        except Exception:
            latest = {}

    today_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    changes: list[dict] = []
    errors = 0

    for src in sources:
        url = src.get("url")
        rule_id = src.get("rule_id", "UNKNOWN")
        if not url:
            continue
        raw = fetch_source_text(url, fixtures_dir=fixtures_dir)
        if raw is None:
            errors += 1
            continue

        clean = strip_markup(raw)
        new_hash = sha256_hex(clean)
        prev_entry = latest.get(url, {})
        old_hash = prev_entry.get("hash")

        if old_hash and old_hash != new_hash:
            old_text = prev_entry.get("text", "")
            diff_lines = list(difflib.unified_diff(
                old_text.splitlines()[:50], clean.splitlines()[:50],
                fromfile="previous", tofile="current", lineterm=""
            ))
            changes.append({
                "rule_id": rule_id,
                "url": url,
                "old_hash": old_hash,
                "new_hash": new_hash,
                "diff": "\n".join(diff_lines[:25]),
            })

        latest[url] = {
            "rule_id": rule_id,
            "hash": new_hash,
            "text": clean[:1000],
            "last_checked": today_str,
        }

    if changes:
        dated_path = country_watch_dir / f"{today_str}.json"
        payload = {
            "jurisdiction": jurisdiction,
            "date": today_str,
            "changes": changes,
        }
        dated_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"Recorded {len(changes)} source change(s) in {dated_path}")

    latest_file.write_text(json.dumps(latest, indent=2), encoding="utf-8")
    return {"updated": len(changes), "errors": errors}


if __name__ == "__main__":
    f_dir = pathlib.Path(os.environ["WATCH_FIXTURES"]) if "WATCH_FIXTURES" in os.environ else None
    run_watch(fixtures_dir=f_dir)
    sys.exit(0)
