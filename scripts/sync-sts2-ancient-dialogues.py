#!/usr/bin/env python3
"""Rebuild Ancient <-> character dialogue structure from the extracted game localization.

The character page reads `data/sts2/<locale>/characters.json` `dialogues` and the Ancient page
reads the per-character groups of `data/sts2/<locale>/events.json` `dialogue`. Both list which
lines exist, so a patch that adds or rewrites talks (v0.114 Fool) must refresh them. This derives
both from `data/sts2/localization/<locale>/ancients.json` keys `<ANCIENT>.talk.<CHAR>.<V-L[r]>.<ancient|char>`.

    python3 scripts/sync-sts2-ancient-dialogues.py          # rewrite kor and eng
    python3 scripts/sync-sts2-ancient-dialogues.py --check  # exit 1 when the data is stale
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCALES = ("kor", "eng")
KEY_RE = re.compile(r"^([A-Z_]+)\.talk\.([A-Z_]+)\.(\d+)-(\d+)(r?)\.(ancient|char)$")
# Groups that are not a character: returning visits and the very first visit.
NON_CHARACTER_GROUPS = {"ANY", "firstVisitEver"}


def talks(localization: dict[str, str]) -> dict[tuple[str, str], list[list[dict]]]:
    """(ancient, CHARACTER) -> variants, each a list of {order, speaker, text} in line order."""
    found: dict[tuple[str, str], dict[int, list[tuple[int, str, str, str]]]] = {}
    for key, text in localization.items():
        match = KEY_RE.match(key)
        if not match or match.group(2) in NON_CHARACTER_GROUPS:
            continue
        ancient, character, variant, line, suffix, speaker = match.groups()
        found.setdefault((ancient, character), {}).setdefault(int(variant), []).append(
            (int(line), f"{variant}-{line}{suffix}", speaker, text)
        )
    return {
        pair: [
            [{"order": order, "speaker": speaker, "text": text} for _, order, speaker, text in sorted(lines)]
            for _, lines in sorted(variants.items())
        ]
        for pair, variants in found.items()
    }


def character_dialogues(character_id: str, by_pair, titles: dict[str, str]) -> list[dict]:
    out = []
    for (ancient, character), variants in sorted(by_pair.items()):
        if character != character_id:
            continue
        for variant in variants:
            out.append({
                "ancient": ancient,
                "ancient_name": titles[ancient],
                "lines": [
                    {"order": index, "speaker": line["speaker"], "text": line["text"]}
                    for index, line in enumerate(variant)
                ],
            })
    return out


def event_groups(ancient_id: str, existing: dict, by_pair) -> dict:
    """Keep Returning/First Visit as extracted; replace each character group from localization."""
    characters = sorted(character for ancient, character in by_pair if ancient == ancient_id)
    groups = {"Returning": existing["Returning"]} if "Returning" in existing else {}
    for character in characters:
        rebuilt = [
            {"order": line["order"], "speaker": "character" if line["speaker"] == "char" else "ancient", "text": line["text"]}
            for variant in by_pair[(ancient_id, character)]
            for line in variant
        ]
        kept = existing.get(character.title(), [])
        # The page reads each line's text from localization by order, so an unchanged order list keeps its fallback text.
        same_lines = [(line["order"], line["speaker"]) for line in kept] == [(line["order"], line["speaker"]) for line in rebuilt]
        groups[character.title()] = kept if same_lines else rebuilt
    if "First Visit" in existing:
        groups["First Visit"] = existing["First Visit"]
    return groups


def main() -> int:
    check = "--check" in sys.argv
    eng_titles = {
        key.split(".")[0]: value
        for key, value in json.loads((ROOT / "data/sts2/localization/eng/ancients.json").read_text()).items()
        if re.fullmatch(r"[A-Z_]+\.title", key)
    }
    stale = []
    for locale in LOCALES:
        by_pair = talks(json.loads((ROOT / f"data/sts2/localization/{locale}/ancients.json").read_text()))
        for name, rebuild in (
            ("characters.json", lambda rows: [
                {**row, "dialogues": character_dialogues(row["id"], by_pair, eng_titles)} for row in rows
            ]),
            ("events.json", lambda rows: [
                {**row, "dialogue": event_groups(row["id"], row.get("dialogue") or {}, by_pair)}
                if row.get("type") == "Ancient" else row
                for row in rows
            ]),
        ):
            path = ROOT / f"data/sts2/{locale}/{name}"
            rows = json.loads(path.read_text())
            rebuilt = rebuild(rows)
            if rebuilt == rows:
                continue
            stale.append(str(path.relative_to(ROOT)))
            if not check:
                path.write_text(json.dumps(rebuilt, ensure_ascii=False))
    print(("stale: " if check else "rewrote: ") + ", ".join(stale) if stale else "ancient dialogues match the localization")
    return 1 if check and stale else 0


if __name__ == "__main__":
    sys.exit(main())
