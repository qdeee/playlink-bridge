"""Copy the That's You! app's art, fonts, sounds and texts into the built page.

Input is the AssetRipper export of the Android app (version 1.6); output goes
to <web-dist>/thatsyou/ (art/ with its manifest.json, i18n/). Without it the
page shows the That's You! screens in their plain look with our own English
wording. Nothing here is ever written outside the work folder.

Sprite entries in the manifest: x, y (from the top of the atlas), w, h, border
[left, right, top, bottom] and padding [left, right, top, bottom], in atlas
pixels.
"""
from __future__ import annotations

import shutil
from pathlib import Path

from pipeline import unity

APK_SHA256 = "6bf13282cd189e3a960e56fff0f8f5acd1e4460d831d0c21ee022c55889379d5"  # com.playstation.iwyk 1.6 (1623)
EXPORT_REL = Path("export") / "thatsyou" / "ExportedProject" / "Assets"

UI_FILES = [
    ("polaroid", "blankPolaroid"),
    ("polaroidLight", "blankPolaroidLight"),
    ("photoFrame", "photo_frame_polaroid"),
    ("polaroidMini", "PolaroidMini_Albedo"),
    ("textCard", "TextEntryCard"),
    ("joker", "Joker_01_Albedo"),
    ("blankFeed", "BlankCameraFeed"),
    ("flash", "fullScreenFlash"),
    ("tableTop", "TableTop2_Albedo"),
    ("newspaperCanvas", "NewsPaperClipping_CanvasOpinion_MAT_Albedo"),
]
NEWSPAPERS = [f"NewsPaperClipping_{i:02d}_MAT_Albedo" for i in range(1, 7)]
EFFECTS = ["Warp", "Shrink", "Stretch", "Kaleidoscope", "Bulge", "Twist", "Square", "Grid", "Hourglass"]
FONT_ROLES = {
    "futuraltpro-heavy": "heading",
    "futurapro-demi": "body",
    "museo_slab_700": "slab",
    "caeciliaet": "text",
    "achilleiicyrfy-regular_l_cyr": "cyrillic",
    "americantypeitcpro-med": "typewriter",
    "pss65": "symbols",
}


class _Builder:
    def __init__(self, assets: Path, tmp: Path, warn):
        self.assets = assets
        self.tmp = tmp
        self.warn = warn

    def copy(self, src: Path | None, rel: str, what: str) -> str | None:
        if src is None or not src.is_file():
            self.warn(f"missing art: {what}")
            return None
        dst = self.tmp / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        return rel

    def art(self, sounds: bool) -> dict:
        a = self.assets
        tex = a / "Texture2D"
        manifest: dict = {"schema": 1}

        atlas_png = tex / "GUISharedNewAtlas.png"
        prefab = a / "GameObject" / "GUISharedNewAtlas.prefab"
        if atlas_png.is_file() and prefab.is_file():
            rel = self.copy(atlas_png, "art/gui/atlas.png", "Texture2D/GUISharedNewAtlas.png")
            size = unity.png_size(atlas_png) or (0, 0)
            manifest["atlas"] = {"image": rel, "width": size[0], "height": size[1],
                                 "sprites": unity.parse_atlas_prefab(prefab.read_text(encoding="utf-8", errors="replace"))}
        else:
            self.warn("missing art: GUISharedNewAtlas.png or GUISharedNewAtlas.prefab (no atlas)")

        ui: dict = {}
        for key, name in UI_FILES:
            rel = self.copy(unity.find_ci(tex, name + ".png"), f"art/ui/{name}.png", f"Texture2D/{name}.png")
            if rel:
                ui[key] = rel
        papers = []
        for name in NEWSPAPERS:
            rel = self.copy(unity.find_ci(tex, name + ".png"), f"art/ui/{name}.png", f"Texture2D/{name}.png")
            if rel:
                papers.append(rel)
        if papers:
            ui["newspaper"] = papers
        manifest["ui"] = ui

        effects = {}
        for name in EFFECTS:
            rel = self.copy(unity.find_ci(tex, name + ".png"), f"art/fx/{name}.png", f"Texture2D/{name}.png")
            if rel:
                effects[name] = rel
        manifest["effects"] = effects

        manifest["cards"] = self.cards()
        manifest["scenarios"] = self.scenarios()

        logos = {}
        logo_dir = a / "Resources" / "localisedlogoimages"
        if logo_dir.is_dir():
            for p in sorted(logo_dir.glob("mainLogo_*.png")):
                code = p.stem[len("mainLogo_"):]
                logos[code] = self.copy(p, f"art/logos/{p.name}", p.name)
        else:
            self.warn("missing art: Resources/localisedlogoimages")
        manifest["logos"] = logos

        fonts = {}
        font_dir = a / "Font"
        if font_dir.is_dir():
            for p in sorted(font_dir.iterdir()):
                if p.suffix.lower() not in (".otf", ".ttf") or not p.is_file():
                    continue
                rel = self.copy(p, f"art/fonts/{p.name}", p.name)
                role = FONT_ROLES.get(p.stem.lower())
                if role:
                    fonts[role] = rel
        else:
            self.warn("missing art: Font folder")
        manifest["fonts"] = fonts

        if sounds:
            manifest["sounds"] = self.sounds()
        return manifest

    def _json(self, rel: str):
        p = self.assets / rel
        if not p.is_file():
            self.warn(f"missing art: {rel}")
            return None
        try:
            return unity.lenient_json(p.read_text(encoding="utf-8-sig"))
        except ValueError as e:
            self.warn(f"cannot parse {rel}: {e}")
            return None

    def cards(self) -> dict:
        data = self._json("Resources/cards/CardData.txt")
        cards = {}
        tex_dir = self.assets / "Resources" / "cards" / "textures"
        for c in (data or {}).get("cards", []):
            cid, path = c.get("cardId"), c.get("cardTexturePath")
            if not cid or not path:
                continue
            name = path.replace("\\", "/").rsplit("/", 1)[-1] + ".png"
            src = unity.find_ci(tex_dir, name)
            rel = self.copy(src, f"art/cards/{src.name if src else name}", f"Resources/cards/textures/{name}")
            if rel:
                cards[cid] = rel
        return cards

    def scenarios(self) -> dict:
        data = self._json("Resources/scenarios/ScenarioData.json")
        base = self.assets / "Resources" / "scenarios"
        result = {}
        for s in (data or {}).get("scenarios", []):
            if "scenarioId" not in s:
                continue
            sid = str(s["scenarioId"])
            entry: dict = {}
            bg = (s.get("backgroundTexturePath") or "").replace("\\", "/").rsplit("/", 1)[-1]
            if bg:
                # half-size backgrounds as in the app; a few exist only at full size
                src = unity.find_ci(base / "backgrounds_half", bg + ".png") or unity.find_ci(base / "backgrounds", bg + ".png")
                rel = self.copy(src, f"art/scenarios/{src.name if src else bg + '.png'}",
                                f"Resources/scenarios/backgrounds_half/{bg}.png")
                if rel:
                    entry["background"] = rel
            card = (s.get("cardTexturePath") or "").replace("\\", "/").rsplit("/", 1)[-1]
            if card:
                src = unity.find_ci(base / "cards", card + ".png")
                rel = self.copy(src, f"art/scenarios/cards/{src.name if src else card + '.png'}",
                                f"Resources/scenarios/cards/{card}.png")
                if rel:
                    entry["card"] = rel
            if entry:
                tiled = "tiled" in bg.lower() or s.get("uvRectWidth", 1) != 1 or s.get("uvRectHeight", 1) != 1
                entry["tiled"] = bool(tiled)
                result[sid] = entry
        return result

    def sounds(self) -> dict:
        data = self._json("Resources/audio/SoundData.json")
        sound_dir = self.assets / "Resources" / "audio" / "sounds"
        index = {}
        if sound_dir.is_dir():
            for p in sorted(sound_dir.rglob("*.ogg")):
                index.setdefault(p.stem.lower(), p)
        result = {}
        for s in (data or {}).get("sounds", []):
            event, path = s.get("soundEvent"), s.get("soundPath")
            if not event or not path or event in result:
                continue
            stem = path.replace("\\", "/").rsplit("/", 1)[-1]
            src = index.get(stem.lower())
            rel = self.copy(src, f"art/sounds/{src.name if src else stem + '.ogg'}", f"sounds/{stem}.ogg")
            if rel:
                result[event] = rel
        return result

    def i18n(self) -> bool:
        loc_dir = self.assets / "Resources" / "localisation"
        if not loc_dir.is_dir():
            self.warn("missing localisation: Resources/localisation (built-in English only)")
            return False
        languages = {}
        for p in sorted(loc_dir.glob("appText_*.loc.loc")):
            code = p.name[len("appText_"):-len(".loc.loc")]
            if not code or code.upper().startswith("DBG"):
                continue
            table = unity.parse_loc(p.read_bytes())
            unity.write_json(self.tmp / "i18n" / f"{code}.json", table)
            languages[code] = f"i18n/{code}.json"
        if not languages:
            self.warn("missing localisation: no appText_*.loc.loc files")
            return False
        unity.write_json(self.tmp / "i18n" / "index.json", {"default": "en", "languages": languages})
        return True


def build(assets: Path, dist: Path, warn=print, sounds: bool = True) -> dict:
    out = dist / "thatsyou"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    b = _Builder(Path(assets), out, warn)
    manifest = b.art(sounds)
    unity.write_json(out / "art" / "manifest.json", manifest, indent=1)
    b.i18n()
    return {"sprites": len(manifest.get("atlas", {}).get("sprites", {})) if isinstance(manifest.get("atlas"), dict) else 0,
            "languages": len(list((out / "i18n").glob("*.json"))) - 1 if (out / "i18n").is_dir() else 0}
