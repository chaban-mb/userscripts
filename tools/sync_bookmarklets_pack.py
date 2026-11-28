#!/usr/bin/env python3
"""Synchronize a bookmarklets.json manifest into lib/BookmarkletToolbarPacks.js."""

import argparse
import json
import re
import urllib.request
from pathlib import Path

HOST_CHARS_RE = re.compile(r"^[a-z0-9.-]+(?::\d+)?$", re.IGNORECASE)
MATCH_PATTERN_RE = re.compile(r"^(\*|https?)://([^/]+)(/.*)$", re.IGNORECASE)


def is_valid_match_pattern(pattern: str) -> bool:
    """Validates Violentmonkey/Chrome @match syntax (mirrors BookmarkletToolbarCore)."""
    if not isinstance(pattern, str):
        return False
    trimmed = pattern.strip()
    if not trimmed:
        return False
    if trimmed == "<all_urls>":
        return True
    m = MATCH_PATTERN_RE.match(trimmed)
    if not m:
        return False
    host = m.group(2).lower()
    if host == "*":
        return True
    if host.startswith("*."):
        base = host[2:]
        return bool(base) and not base.startswith(".") and not base.endswith(".") and ".." not in base and bool(HOST_CHARS_RE.match(base))
    if "*" in host:
        return False
    return not host.startswith(".") and not host.endswith(".") and ".." not in host and bool(HOST_CHARS_RE.match(host))

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = REPO_ROOT.parent / "bookmarklets" / "bookmarklets.json"
DEFAULT_OUTPUT = REPO_ROOT / "lib" / "BookmarkletToolbarPacks.js"

USERSCRIPT_HEADER = """// ==UserScript==
// @name         Bookmarklet Toolbar Bundled Packs
// @namespace    https://musicbrainz.org/user/chaban
// @version      1.0.0
// @description  Bundled bookmarklet pack definitions for Site Bookmarklet Toolbar.
// @author       chaban
// @license      MIT
// ==/UserScript==
"""


def validate_manifest(data: dict) -> dict:
    """Validates a bookmarklets.json schemaVersion 1 manifest and returns it."""
    if not isinstance(data, dict):
        raise ValueError("Manifest root must be a JSON object.")

    if data.get("schemaVersion") != 1:
        raise ValueError(f"Unsupported or missing schemaVersion: {data.get('schemaVersion')!r} (expected 1).")

    for field in ("id", "name", "version"):
        val = data.get(field)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(f"Manifest field '{field}' must be a non-empty string.")

    for opt_field in ("author", "description", "homepage"):
        if opt_field in data and data[opt_field] is not None:
            if not isinstance(data[opt_field], str):
                raise ValueError(f"Manifest field '{opt_field}' must be a string.")

    scripts = data.get("scripts")
    if not isinstance(scripts, list) or not scripts:
        raise ValueError("Manifest 'scripts' must be a non-empty list.")

    seen_ids = set()
    for idx, script in enumerate(scripts):
        if not isinstance(script, dict):
            raise ValueError(f"scripts[{idx}] must be an object.")

        for req_str in ("id", "name", "code"):
            s_val = script.get(req_str)
            if not isinstance(s_val, str) or not s_val.strip():
                raise ValueError(f"scripts[{idx}].{req_str} must be a non-empty string.")

        script_id = script["id"]
        if script_id in seen_ids:
            raise ValueError(f"Duplicate script id '{script_id}' at scripts[{idx}].")
        seen_ids.add(script_id)

        for opt_str in ("label", "description", "folder", "author"):
            if opt_str in script and script[opt_str] is not None:
                if not isinstance(script[opt_str], str):
                    raise ValueError(f"scripts[{idx}].{opt_str} must be a string.")

        match_patterns = script.get("match")
        if not isinstance(match_patterns, list) or not match_patterns:
            raise ValueError(f"scripts[{idx}].match must be a non-empty list of match pattern strings.")
        for m_idx, pattern in enumerate(match_patterns):
            if not isinstance(pattern, str) or not is_valid_match_pattern(pattern):
                raise ValueError(f"scripts[{idx}].match[{m_idx}] must be a valid @match pattern string.")

    return data


def load_manifest(source: str | Path | None = None, url: str | None = None) -> dict:
    """Loads and validates a bookmarklets.json manifest from a file path or HTTP/HTTPS URL."""
    if url:
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/json", "User-Agent": "userscripts-sync-bookmarklets-pack/1.0"},
        )
        with urllib.request.urlopen(req, timeout=30) as response:
            raw_text = response.read().decode("utf-8")
    else:
        src_path = Path(source) if source is not None else DEFAULT_SOURCE
        if not src_path.exists():
            raise FileNotFoundError(f"Manifest file not found: {src_path}")
        raw_text = src_path.read_text(encoding="utf-8")

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON in manifest: {exc}") from exc

    return validate_manifest(parsed)


def render_packs_module(manifests: list[dict]) -> str:
    """Renders validated bookmarklet manifests into the BookmarkletToolbarPacks.js module string."""
    if not isinstance(manifests, list) or not manifests:
        raise ValueError("manifests must be a non-empty list of manifest dicts.")

    validated = [validate_manifest(m) for m in manifests]
    serialized_packs = json.dumps(validated, indent=4, ensure_ascii=False)

    return (
        f"{USERSCRIPT_HEADER}\n"
        f"const BUNDLED_BOOKMARKLET_PACKS = {serialized_packs};\n\n"
        "try {\n"
        "    if (typeof module === 'object' && module && module.exports) {\n"
        "        module.exports = BUNDLED_BOOKMARKLET_PACKS;\n"
        "    }\n"
        "} catch {}\n"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync one or more bookmarklets.json manifests into lib/BookmarkletToolbarPacks.js."
    )
    parser.add_argument(
        "--source",
        action="append",
        type=Path,
        default=None,
        help="Path to local bookmarklets.json (repeatable; default: ../bookmarklets/bookmarklets.json)",
    )
    parser.add_argument(
        "--url",
        action="append",
        default=None,
        help="HTTP/HTTPS URL to fetch bookmarklets.json from (repeatable; overrides default --source)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Destination JS library path (default: lib/BookmarkletToolbarPacks.js)",
    )
    args = parser.parse_args(argv)

    manifests: list[dict] = []
    if args.url:
        for url in args.url:
            manifests.append(load_manifest(url=url))
    if args.source:
        for src in args.source:
            manifests.append(load_manifest(source=src))
    if not manifests:
        manifests.append(load_manifest(source=DEFAULT_SOURCE))

    js_content = render_packs_module(manifests)

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(js_content, encoding="utf-8")
    summary = ", ".join(f"'{m['id']}' ({len(m['scripts'])} scripts)" for m in manifests)
    print(f"Synced {len(manifests)} pack(s): {summary} -> {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
