"""Copy the Knowledge is Power app's art, font and texts into the built page.

Input is the AssetRipper export of the Android app; output goes to
<web-dist>/kip/ (art/, i18n/, manifest.json). Without it the page shows the
Knowledge is Power screens in their plain look with our own English and
Russian wording. Nothing here is ever written outside the work folder.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

from pipeline import unity

APK_SHA256 = "b8382fe09858b5eabf953322ecefd0485db67c15c8e283ef083b89fc0e15892d"  # com.playstation.knowledge 1.5
EXPORT_REL = Path("export") / "kip" / "ExportedProject" / "Assets"
# The art is large and only this game's players need it: the page fetches it
# on demand instead of caching it at install.
PRECACHE = False

# Avatar ID on the wire -> name in the app's image files. GOFF and LOVER are
# matched by looks (the files are called Princess and SkullLady).
AVATAR_FILES = {
    "COWGIRL": "Cowgirl", "GOFF": "Princess", "HOTDOGMAN": "HotDog", "LOVER": "SkullLady",
    "MOUNTAINEER": "Mountaineer", "SCIENTIST": "Scientist", "SPACEMAN": "Spaceman", "MAGICIAN": "Wizard",
}
TEXTURES = {
    **{f"ice{i}": f"Texture2D/Freeze{i}.png" for i in range(1, 6)},
    "splat1": "Texture2D/PaintSplat01.png", "splat2": "Texture2D/PaintSplat02.png",
    "splat3": "Texture2D/PaintSplat03.png", "splat4": "Texture2D/PaintSplat04.png",
    "splat5": "Texture2D/PaintBit01.png", "splat6": "Texture2D/PaintBit02.png", "splat7": "Texture2D/PaintBit04.png",
    "explosion": "Texture2D/Explosion.png",
    "scrollClosed": "Resources/controlledimages/scroll/KIP_scroll_1.png",
    "scrollOpen": "Resources/controlledimages/scroll/KIP_scroll_4.png",
}
# NGUI atlases and the sprites the page uses from them.
ATLASES = {
    "GUIKipARGB": ["ice_particle", "concealBug_blue", "concealBug_fuscia", "concealBug_indigo", "concealBug_pink",
                   "concealBug_purple", "PowerPlayIcon_Bet", "PowerPlayIcon_Bomb", "PowerPlayIcon_Conceal",
                   "PowerPlayIcon_Flashpoints", "PowerPlayIcon_Freeze", "PowerPlayIcon_FreezeBomb", "PowerPlayIcon_Paint",
                   "PowerPlayIcon_PaintConceal", "PowerPlayIcon_PaintFreeze"],
    "GuiKipTintMaskAtlas": ["bomb_01", "bomb_02", "bomb_03", "bomb_04", "bomb_05", "bomb_06", "bomb_07"],
    "AnimagicAtlas": ["IceTap_01", "IceTap_02", "IceTap_03", "IceTap_04", "IceTap_05"],
    "GUIKipVersatile": ["concealHole_medium1", "concealHole_medium2", "concealHole_medium3", "concealHole_double1",
                        "concealHole_double2", "concealHole_triple1"],
}
FONT = "Font/Museo Cyrl 700.otf"
QUESTION_KEY = re.compile(r"^APP\d")  # the app's own quick-quiz questions: not needed
FACT_KEY = re.compile(r"^KFC\d+$")
LOC_NAME = re.compile(r"^appText_([A-Za-z]{2,3}(?:-[A-Za-z]{2})?)\.loc(?:\.loc)?$")


def build(assets: Path, dist: Path, warn=print) -> dict:
    out = dist / "kip"
    if out.exists():
        shutil.rmtree(out)
    (out / "art").mkdir(parents=True)
    (out / "i18n").mkdir()

    def copy(rel: str, name: str) -> str | None:
        src = assets / rel
        if not src.is_file():
            warn(f"missing Knowledge is Power art: {rel}")
            return None
        shutil.copyfile(src, out / "art" / name)
        return f"art/{name}"

    images = {key: path for key, rel in TEXTURES.items() if (path := copy(rel, f"{key}.png"))}
    avatars = {
        avatar: path for avatar, name in AVATAR_FILES.items()
        if (path := copy(f"Resources/controlledimages/avatars/avatarWithOutline_{name}.png", f"avatar-{avatar.lower()}.png"))
    }
    doors = [copy(f"Resources/controlledimages/doors/door_{i:02d}.png", f"door-{i:02d}.png") for i in range(1, 11)]
    font = copy(FONT, "heading.otf")

    sprites: dict = {}
    for atlas, names in ATLASES.items():
        prefab = assets / "GameObject" / f"{atlas}.prefab"
        image = copy(f"Texture2D/{atlas}.png", f"atlas-{atlas.lower()}.png")
        size = unity.png_size(assets / "Texture2D" / f"{atlas}.png") if image else None
        if not (prefab.is_file() and image and size):
            warn(f"missing Knowledge is Power atlas: {atlas}")
            continue
        table = unity.parse_atlas_prefab(prefab.read_text(encoding="utf-8", errors="replace"))
        for name in names:
            sp = table.get(name)
            if sp:
                sprites[name] = {"image": image, "x": sp["x"], "y": sp["y"], "w": sp["w"], "h": sp["h"],
                                 "sheetW": size[0], "sheetH": size[1]}
            else:
                warn(f"missing Knowledge is Power sprite: {name}")

    languages: dict[str, str] = {}
    facts: list[str] = []
    loc_dir = assets / "Resources" / "localisation"
    for path in sorted(loc_dir.glob("appText_*")) if loc_dir.is_dir() else []:
        m = LOC_NAME.match(path.name)
        if not m or m.group(1).startswith("DBG") or path.suffix == ".meta":
            continue
        code = m.group(1)
        table = {k: v for k, v in unity.parse_loc(path.read_bytes()).items() if not QUESTION_KEY.match(k)}
        if not table:
            continue
        if code == "en":
            facts = sorted(k for k in table if FACT_KEY.match(k))
        (out / "i18n" / f"{code}.json").write_text(json.dumps(table, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        languages[code] = f"i18n/{code}.json"
    (out / "i18n" / "index.json").write_text(json.dumps({"default": "en", "languages": languages}), encoding="utf-8")

    manifest = {"images": images, "avatars": avatars, "doors": [d for d in doors if d], "font": font, "facts": facts,
                "sprites": sprites}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    return {"images": len(images) + len(avatars) + len(manifest["doors"]) + len(sprites), "languages": len(languages), "facts": len(facts)}
