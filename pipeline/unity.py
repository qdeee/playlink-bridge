"""Readers for what AssetRipper exports from the Unity apps: NGUI atlases, localisation tables, PNG sizes."""
from __future__ import annotations

import json
import re
import struct
from pathlib import Path


def lenient_json(text: str):
    """JSON with trailing commas and // or /* */ comments (the app's data files)."""
    out = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c == '"':
            j = i + 1
            while j < n and text[j] != '"':
                j += 2 if text[j] == "\\" else 1
            out.append(text[i:j + 1])
            i = j + 1
        elif text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
        elif text.startswith("/*", i):
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
        elif c == ",":
            j = i + 1
            while j < n and text[j] in " \t\r\n":
                j += 1
            if j < n and text[j] in "}]":
                i += 1
            else:
                out.append(c)
                i += 1
        else:
            out.append(c)
            i += 1
    return json.loads("".join(out).lstrip("\ufeff"))


SPRITE_START = re.compile(r"^\s*- name:\s*(.*?)\s*$")
SPRITE_FIELD = re.compile(r"^\s*([A-Za-z]+):\s*(-?\d+)\s*$")


def parse_atlas_prefab(text: str) -> dict:
    """NGUI atlas sprite list (mSprites) -> {name: {x, y, w, h, border, padding}}."""
    sprites: dict = {}
    cur = None
    list_indent = None
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        indent = len(line) - len(line.lstrip(" "))
        if list_indent is None:
            if stripped == "mSprites:":
                list_indent = indent
            continue
        if indent < list_indent or (indent == list_indent and not stripped.startswith("- ")):
            break
        m = SPRITE_START.match(line)
        if m and indent == list_indent:
            cur = {"name": m.group(1).strip("'\"")}
            sprites[cur["name"]] = cur
            continue
        f = SPRITE_FIELD.match(line)
        if f and cur is not None:
            cur[f.group(1)] = int(f.group(2))
    result = {}
    for name, s in sprites.items():
        if not all(k in s for k in ("x", "y", "width", "height")):
            continue
        result[name] = {
            "x": s["x"], "y": s["y"], "w": s["width"], "h": s["height"],
            "border": [s.get("borderLeft", 0), s.get("borderRight", 0), s.get("borderTop", 0), s.get("borderBottom", 0)],
            "padding": [s.get("paddingLeft", 0), s.get("paddingRight", 0), s.get("paddingTop", 0), s.get("paddingBottom", 0)],
        }
    return result


def png_size(path: Path) -> tuple[int, int] | None:
    with open(path, "rb") as f:
        head = f.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", head[16:24])


def parse_loc(data: bytes) -> dict:
    """appText_<code>.loc.loc: header line, then key<TAB>text lines (split at the first tab)."""
    text = data.decode("utf-8-sig", errors="replace")
    result = {}
    for i, line in enumerate(text.splitlines()):
        if i == 0:
            continue
        line = line.rstrip("\r")
        if "\t" not in line:
            continue
        key, value = line.split("\t", 1)
        key = key.strip()
        if key:
            result[key] = value
    return result


def find_ci(directory: Path, name: str) -> Path | None:
    """File `name` in `directory`, matched case-insensitively (Unity resource paths)."""
    if not directory.is_dir():
        return None
    low = name.lower()
    found = None
    for p in sorted(directory.iterdir()):
        if p.name == name and p.is_file():
            return p
        if found is None and p.name.lower() == low and p.is_file():
            found = p
    return found


def write_json(path: Path, data, indent=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, sort_keys=True, indent=indent,
                      separators=(",", ": ") if indent else (",", ":"))
    path.write_text(text + "\n", encoding="utf-8")
