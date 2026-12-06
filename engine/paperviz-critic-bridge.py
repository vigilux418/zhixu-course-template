#!/usr/bin/env python3
"""Optional fail-closed validator & PaperVizAgent-style Critic bridge for zx visual bundles.

Core authoring in Zhixu requires Node 26 only and zero Python dependencies.
This optional helper serves two purposes:
  1. Validate any Critic JSON review file against the fail-closed contract:
       python engine/paperviz-critic-bridge.py validate <critic-bundle.json> <review.json>
  2. Emit a ready-to-send prompt payload for optional upstream PaperVizAgent / multimodal API
     comparison (without defaulting to 'No changes needed.' on missing images or errors):
       python engine/paperviz-critic-bridge.py prompt <critic-bundle.json>

Adapted in part from Google Research's PaperVizAgent protocol (Apache-2.0):
  https://github.com/google-research/papervizagent
  Referenced upstream files (main @ e088a8fff74cc363b6897c0843631fff76484908, verified 2026-12-05):
    - agents/critic_agent.py
    - utils/paperviz_processor.py
    - LICENSE
See skills/zhixu-course/NOTICE and skills/zhixu-course/LICENSE-APACHE-2.0.txt for attribution,
modifications, and full Apache License 2.0 text.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

REQUIRED_REVIEW_KEYS = (
    "visionVerified",
    "verdict",
    "inspectedShots",
    "scores",
    "findings",
    "revisions",
)
SCORE_KEYS = ("faithfulness", "readability", "pedagogy", "aesthetics")
VALID_VERDICTS = ("pass", "revise", "pending")


def _has_image_magic(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff") or data.startswith(b"\x89PNG\r\n\x1a\n")


def _is_initial_shot(item: dict, name: str) -> bool:
    if isinstance(item.get("initial"), bool):
        return item["initial"]
    label = str(item.get("name", "")).strip().lower()
    return label in ("initial", "初始") or name.endswith("-initial.jpg") or name.endswith("-initial.png")


def _shot_categories(item: dict, name: str) -> set[str]:
    cats: set[str] = set()
    width = item.get("width")
    tone = str(item.get("tone", "")).strip().lower()
    if isinstance(width, (int, float)) and not isinstance(width, bool):
        if width <= 360:
            cats.add("narrow")
        if width >= 600:
            if tone == "dark":
                cats.add("wide-dark")
            elif tone == "light":
                cats.add("wide-light-initial" if _is_initial_shot(item, name) else "wide-light-interactive")
    return cats


def validate_review(bundle_path: Path, review_path: Path) -> tuple[bool, list[str]]:
    errors: list[str] = []
    if not bundle_path.is_file():
        return False, [f"missing critic bundle: {bundle_path}"]
    if not review_path.is_file():
        return False, [f"missing review file: {review_path}"]

    try:
        bundle_bytes = bundle_path.read_bytes()
        bundle = json.loads(bundle_bytes.decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        return False, [f"invalid critic bundle JSON: {exc}"]
    try:
        review = json.loads(review_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return False, [f"invalid review JSON: {exc}"]
    if not isinstance(bundle, dict) or not isinstance(review, dict):
        return False, ["bundle and review must both be JSON objects"]

    if bundle.get("ok") is not True:
        errors.append("deterministic replay bundle ok !== true")

    bundle_id = bundle.get("id")
    if bundle_id and review.get("id") != bundle_id:
        errors.append(f"review id {review.get('id')!r} does not match bundle id {bundle_id!r}")

    actual_bundle_sha = hashlib.sha256(bundle_bytes).hexdigest()
    has_bundle_html_sha = isinstance(bundle.get("htmlSha256"), str) and bool(bundle["htmlSha256"])
    if has_bundle_html_sha or "htmlSha256" in review:
        if review.get("htmlSha256") != bundle.get("htmlSha256"):
            errors.append(
                f"review htmlSha256 {review.get('htmlSha256')!r} does not match bundle {bundle.get('htmlSha256')!r}"
            )
    if has_bundle_html_sha or "bundleSha256" in review:
        if review.get("bundleSha256") != actual_bundle_sha:
            errors.append(
                f"review bundleSha256 {review.get('bundleSha256')!r} does not match {actual_bundle_sha!r}"
            )

    bundle_items: dict[str, dict] = {}
    bundle_shots: dict[str, Path] = {}
    for item in bundle.get("shots", []):
        if isinstance(item, dict) and isinstance(item.get("file"), str):
            p = Path(item["file"])
            bundle_items[p.name] = item
            bundle_shots[p.name] = p

    missing_files: list[str] = []
    bad_magic: list[str] = []
    bad_hash: list[str] = []
    for name, shot_path in bundle_shots.items():
        if not shot_path.is_file() or shot_path.stat().st_size <= 0:
            missing_files.append(name)
            continue
        raw = shot_path.read_bytes()
        if not _has_image_magic(raw):
            bad_magic.append(name)
        expected_sha = bundle_items[name].get("sha256")
        if isinstance(expected_sha, str) and expected_sha:
            actual_sha = hashlib.sha256(raw).hexdigest()
            if actual_sha != expected_sha:
                bad_hash.append(name)
    if missing_files:
        errors.append(f"bundle references missing or empty screenshots: {', '.join(missing_files)}")
    if bad_magic:
        errors.append(f"bundle screenshots failed JPEG/PNG magic check: {', '.join(bad_magic)}")
    if bad_hash:
        errors.append(f"bundle screenshots failed SHA-256 verification: {', '.join(bad_hash)}")

    for key in REQUIRED_REVIEW_KEYS:
        if key not in review:
            errors.append(f"missing required field: {key}")

    if review.get("visionVerified") is not True:
        errors.append("visionVerified must be true (fail-closed: screenshots must be inspected)")

    verdict = review.get("verdict")
    if verdict not in VALID_VERDICTS:
        errors.append(f"invalid verdict: {verdict!r}")

    available_cats: set[str] = set()
    for name, item in bundle_items.items():
        available_cats |= _shot_categories(item, name)

    inspected = review.get("inspectedShots")
    required_count = min(3, max(1, len(bundle_shots)))
    if not isinstance(inspected, list):
        errors.append("inspectedShots must be a list of verified screenshot names")
    else:
        unique_valid: set[str] = set()
        covered_cats: set[str] = set()
        for name in inspected:
            if not isinstance(name, str) or not name.strip():
                errors.append(f"invalid inspected shot entry: {name!r}")
                continue
            base = Path(name).name
            if base not in bundle_shots:
                errors.append(f"inspected shot not found in bundle: {name}")
            else:
                unique_valid.add(base)
                covered_cats |= _shot_categories(bundle_items[base], base)
        if len(unique_valid) < required_count:
            errors.append(
                f"inspectedShots must list at least {required_count} distinct verified screenshots (got {len(unique_valid)})"
            )
        missing_cats = sorted(available_cats - covered_cats)
        if missing_cats:
            errors.append(
                f"inspectedShots missing required state coverage: {', '.join(missing_cats)}"
            )

    scores = review.get("scores")
    if not isinstance(scores, dict):
        errors.append("scores must be an object")
    else:
        vals: list[float] = []
        for k in SCORE_KEYS:
            v = scores.get(k)
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not (1 <= v <= 5):
                errors.append(f"score {k!r} must be a number in 1..5")
            else:
                vals.append(float(v))
        if verdict == "pass" and len(vals) == len(SCORE_KEYS):
            if min(vals) < 3 or (sum(vals) / len(vals)) < 4.0:
                errors.append(f"pass verdict requires min score >= 3 and avg >= 4.0 (got {scores})")

    findings = review.get("findings")
    if not isinstance(findings, list):
        errors.append("findings must be a list")
    else:
        bad_entries = [item for item in findings if not isinstance(item, dict)]
        if bad_entries:
            errors.append(f"findings must contain only objects (found {len(bad_entries)} invalid entry)")
        elif verdict == "pass":
            severe = [
                f for f in findings if str(f.get("severity", "")).strip().lower() in ("blocker", "major")
            ]
            if severe:
                errors.append(f"pass verdict forbidden with {len(severe)} blocker/major finding(s)")

    revisions = review.get("revisions")
    if not isinstance(revisions, list):
        errors.append("revisions must be a list")
    elif verdict == "revise" and not revisions:
        errors.append("revise verdict must supply actionable revisions")

    return (not errors and verdict == "pass"), errors


def emit_prompt(bundle_path: Path) -> int:
    if not bundle_path.is_file():
        print(json.dumps({"ok": False, "error": f"missing bundle: {bundle_path}"}), file=sys.stderr)
        return 1
    bundle = json.loads(bundle_path.read_text(encoding="utf-8"))
    shots = [item for item in bundle.get("shots", []) if Path(item["file"]).is_file()]
    if not shots:
        print(json.dumps({"ok": False, "verdict": "pending", "error": "no existing screenshots found"}))
        return 1
    payload = {
        "schema": "zhixu-paperviz-critic-request/v1",
        "id": bundle.get("id"),
        "title": bundle.get("title"),
        "fallback": bundle.get("fallback"),
        "diagnostics": bundle.get("diagnostics"),
        "images": [item["file"] for item in shots],
        "instructions": (
            "Inspect every image directly. Score faithfulness, readability, pedagogy, aesthetics (1-5). "
            "Set visionVerified=true only if you viewed the actual pixels. Do not default to 'No changes needed.' "
            "on missing/unreadable images; return verdict='pending' instead."
        ),
        "requiredKeys": list(REQUIRED_REVIEW_KEYS),
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


def main(argv: list[str]) -> int:
    if len(argv) == 3 and argv[1] == "prompt":
        return emit_prompt(Path(argv[2]))
    if len(argv) == 4 and argv[1] == "validate":
        passed, errors = validate_review(Path(argv[2]), Path(argv[3]))
        print(json.dumps({"passed": passed, "errors": errors}, ensure_ascii=False, indent=2))
        return 0 if passed else 1
    print(
        "Usage:\n"
        "  python engine/paperviz-critic-bridge.py validate <critic-bundle.json> <review.json>\n"
        "  python engine/paperviz-critic-bridge.py prompt <critic-bundle.json>",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
