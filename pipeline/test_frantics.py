"""Tests for the Frantics part of the page build: python3 -m unittest discover -s pipeline -t .

Everything here is made up: a tiny atlas of coloured squares stands in for
the app's export.
"""
from __future__ import annotations

import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from pipeline import build_frantics, build_page, png

RED, GREEN, BLUE, CLEAR = b"\xff\x00\x00\xff", b"\x00\xff\x00\xff", b"\x00\x00\xff\xff", b"\x00\x00\x00\x00"


def solid(w: int, h: int, colour: bytes) -> png.Image:
    return png.Image(w, h, [colour * w] * h)


def pixel(image: png.Image, x: int, y: int) -> bytes:
    return image.rows[y][x * 4:x * 4 + 4]


def sheet_meta(sprites: dict) -> str:
    """An atlas page's .meta, the way AssetRipper writes its sprite list."""
    out = ["fileFormatVersion: 2", "guid: 0123", "TextureImporter:", "  spriteSheet:", "    sprites:"]
    for name, (x, y, w, h) in sprites.items():
        out += ["    - serializedVersion: 2", f"      name: {name}", "      rect:", "        serializedVersion: 2",
                f"        x: {x}", f"        y: {y}", f"        width: {w}", f"        height: {h}", "      alignment: 9"]
    return "\n".join(out) + "\n"


def sprite_asset(name: str, x: float, y: float, w: float, h: float) -> str:
    return (f"Sprite:\n  m_Name: {name}\n  m_Rect:\n    serializedVersion: 2\n    x: {x}\n    y: {y}\n"
            f"    width: {w}\n    height: {h}\n  m_Offset: {{x: 0, y: 0}}\n")


class PngTest(unittest.TestCase):
    def test_round_trip_crop_and_paste(self):
        with tempfile.TemporaryDirectory() as d:
            image = solid(4, 3, RED).paste(solid(2, 1, GREEN), 1, 2)
            png.write(Path(d) / "a.png", image)
            back = png.read(Path(d) / "a.png")
            self.assertEqual((back.width, back.height), (4, 3))
            self.assertEqual(back.rows, image.rows)
            self.assertEqual(pixel(back, 1, 2), GREEN)
            cut = back.crop(1, 1, 2, 2)
            self.assertEqual(cut.rows, [RED * 2, GREEN * 2])
            self.assertEqual(back.crop(3, 2, 5, 5).rows, [RED])  # clipped to the image
            with self.assertRaises(png.PngError):
                back.crop(9, 9, 1, 1)
            # pasting partly outside keeps what fits
            self.assertEqual(solid(2, 2, RED).paste(solid(2, 2, BLUE), 1, -1).rows, [RED + BLUE, RED + RED])

    def test_reads_every_row_filter_and_rgb(self):
        # one RGB row per filter kind, each decoding to the same pixels
        rows = [bytes([10, 20, 30, 40, 50, 60, 250, 5, 9])] * 5
        raw = b""
        prev = bytes(9)
        for kind, cur in enumerate(rows):
            enc = bytearray()
            for i, v in enumerate(cur):
                a = cur[i - 3] if i >= 3 else 0
                b = prev[i]
                c = prev[i - 3] if i >= 3 else 0
                p = a + b - c
                paeth = a if abs(p - a) <= abs(p - b) and abs(p - a) <= abs(p - c) else b if abs(p - b) <= abs(p - c) else c
                enc.append((v - [0, a, b, (a + b) >> 1, paeth][kind]) & 0xFF)
            raw += bytes([kind]) + bytes(enc)
            prev = cur

        def chunk(kind, body):
            return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

        data = (png.SIGNATURE + chunk(b"IHDR", struct.pack(">IIBBBBB", 3, 5, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "f.png").write_bytes(data)
            image = png.read(Path(d) / "f.png")
        want = bytes([10, 20, 30, 255, 40, 50, 60, 255, 250, 5, 9, 255])
        self.assertEqual(image.rows, [want] * 5)

    def test_over_blends_by_alpha(self):
        half = b"\x00\x00\xff\x80"
        out = solid(2, 1, RED).over(png.Image(2, 1, [half + CLEAR]), 0, 0)
        r, g, b, a = pixel(out, 0, 0)
        self.assertEqual(a, 255)
        self.assertTrue(120 <= r <= 130 and g == 0 and 125 <= b <= 135)
        self.assertEqual(pixel(out, 1, 0), RED)


class ParsingTest(unittest.TestCase):
    def test_sheet_sprites(self):
        got = build_frantics.sheet_sprites(sheet_meta({"Button_Big": (0.5, 544.07, 574.8, 559.8), "Coin Magnet": (1, 2, 3, 4)}))
        self.assertEqual(got, {"Button_Big": (0.5, 544.07, 574.8, 559.8), "Coin Magnet": (1.0, 2.0, 3.0, 4.0)})
        self.assertEqual(build_frantics.sheet_sprites("spriteSheet:\n  sprites: []\n"), {})

    def test_sprite_rect(self):
        self.assertEqual(build_frantics.sprite_rect(sprite_asset("A", 189.07, 157.0, 398.9, 785.8)), (189.07, 157.0, 398.9, 785.8))
        self.assertIsNone(build_frantics.sprite_rect("Sprite:\n  m_Name: A\n"))


def fake_export(root: Path) -> Path:
    """A made-up unpacked app: an 8 x 8 atlas with a red button in its top-left
    corner and a green arena map in its bottom-right, and a 6 x 8 mine mask."""
    assets = root / "Assets"
    tex = assets / "Texture2D"
    atlas = solid(8, 8, CLEAR).paste(solid(2, 2, RED), 0, 0).paste(solid(2, 3, GREEN), 6, 5)
    png.write(tex / "sactx-8x8-ETC2-UI_TEST-aa.png", atlas)
    # y counts from the bottom edge: the button's top row is row 0, so y = 8 - 2
    (tex / "sactx-8x8-ETC2-UI_TEST-aa.png.meta").write_text(sheet_meta({"Button_Big": (0, 6, 2, 2), "Level_2_Minimap": (6, 0, 2, 3)}))
    # a half-size copy of the page with other numbers: must not be used
    png.write(tex / "sactx-8x8-ETC2-UI_TEST-aa-var-0.50-bb.png", solid(4, 4, BLUE))
    (tex / "sactx-8x8-ETC2-UI_TEST-aa-var-0.50-bb.png.meta").write_text(sheet_meta({"Button_Big": (0, 3, 1, 1), "Tiny": (0, 0, 1, 1)}))
    png.write(tex / "Level_2_Minimap_MineMask.png", solid(6, 8, b"\xff\xff\xff\xff"))
    png.write(tex / "Icon_Waiting.png", solid(3, 3, BLUE))
    (assets / "Sprite").mkdir(parents=True)
    # the map sat 1 from the left and 2 from the bottom of its 6 x 8 drawing
    (assets / "Sprite" / "Level_2_Minimap.asset").write_text(sprite_asset("Level_2_Minimap", 1, 2, 2, 3))
    (assets / "Font").mkdir()
    (assets / "Font" / build_frantics.FONTS[1]).write_bytes(b"font")
    (assets / "Resources" / "rules").mkdir(parents=True)
    (assets / "Resources" / "rules" / "EnabledGames.asset").write_text(
        "  games:\n  - levelName: Jog\n    displayName: JOG_Title\n    disabled: 0\n"
        "  - levelName: Chu\n    displayName: CHU_Title\n    disabled: 0\n")
    (assets / "MonoBehaviour").mkdir()
    (assets / "MonoBehaviour" / "JogClientUISettings.asset").write_text(
        "  HowToWinLocalizationKey: JOG_HowToWin\n  HowToPlayInstructions:\n"
        "  - Prefab: {fileID: 1, guid: aa01, type: 2}\n    CustomSprite: {fileID: 0}\n    LabelLocalizationKey: JOG_Swipe\n"
        "  - Prefab: {fileID: 1, guid: aa02, type: 2}\n    CustomSprite: {fileID: 0}\n    LabelLocalizationKey: JOG_Unknown\n"
        "  ButtonSprite2D: {fileID: 21300000, guid: bb01, type: 2}\n")
    (assets / "GameObject").mkdir()
    (assets / "GameObject" / "AvatarDistributor.prefab").write_text(
        "  m_PlayerColors:\n  - AvatarColor: {r: 0, g: 0, b: 0, a: 1}\n    UIColor: {r: 1, g: 0.5, b: 0, a: 1}\n"
        "    UISecondaryColor: {r: 0, g: 0, b: 0, a: 1}\n  DefaultColors:\n    AvatarColor: {r: 0, g: 0, b: 0, a: 1}\n"
        "    UIColor: {r: 0, g: 0, b: 1, a: 1}\n")
    for guid, name in (("aa01", "HowToPlay_InputType_Swipe"), ("aa02", "HowToPlay_InputType_Odd")):
        (assets / "GameObject" / f"{name}.prefab").write_text("x")
        (assets / "GameObject" / f"{name}.prefab.meta").write_text(f"fileFormatVersion: 2\nguid: {guid}\n")
    # the button's picture is the red sprite of the atlas; boost 12 is a loose texture
    (assets / "Sprite" / "Button_Big.asset").write_text("x")
    (assets / "Sprite" / "Button_Big.asset.meta").write_text("fileFormatVersion: 2\nguid: bb01\n")
    png.write(tex / "Sauce.png", solid(2, 2, GREEN))
    (tex / "Sauce.png.meta").write_text("fileFormatVersion: 2\nguid: cc01\n")
    (assets / "MonoBehaviour" / "GameBoostInfoIconList_Client.asset").write_text(
        "  m_BoostIconInfos:\n  - BoostType: 12\n    Sprite: {fileID: 21300000, guid: cc01, type: 3}\n"
        "  - BoostType: 13\n    Sprite: {fileID: 21300000, guid: gone, type: 3}\n")
    (assets / "MonoBehaviour" / "GameBoostInfoList.asset").write_text(
        "  m_BoostInfos:\n  - BoostType: 12\n    DisplayName: BOOST_Sauce\n    Description: BOOST_Sauce_desc\n")
    snd = assets / "Games" / "Secret" / "sound"
    (snd / "sfx").mkdir(parents=True)
    (snd / "sfx" / "Ringing_Phone_06.ogg").write_bytes(b"ring")
    for code in ("en-gb", "xx-yy"):
        (snd / "lams" / code).mkdir(parents=True)
        (snd / "lams" / code / "SECRET_FOX_01.ogg").write_bytes(b"fox1")
    (snd / "lams" / "en-gb" / "SECRET_FOX_02.ogg").write_bytes(b"fox2")
    (assets / "MonoBehaviour" / "HotUIClientSettings.asset").write_text("  HowToWinLocalizationKey: HOT_HowToWin\n")
    loc = assets / "Resources" / "naploc"
    loc.mkdir()
    (loc / "en-gb.txt").write_text(
        '"0";"JOG_Title";"Made-up Run";"Made-up Run";"a note; with ""quotes"""\n'
        '"0";"JOG_HowToWin";"Be <b>first</b>";"Be <b>first</b>";""\n"0";"OTHER";"x";"x";""\n'
        '"0";"SECRET_MISSION_MAKE_OTHER_WIN";"Help {0}";"Help {0}";""\n'
        '"0";"SECRET_MISSION_GAME_SPECIFIC_JOG";"Ride the most";"Ride the most";""\n'
        '"0";"POSTGAME_JOG";"Pushed you:";"Pushed you:";""\n"0";"POSTGAME_MOST_COINS_YOU";"You are rich";"You are rich";""\n'
        '"0";"GEN_Accept";"Accept";"Accept";""\n"0";"SECRET_C_CallerName";"Fox";"Fox";""\n'
        '"0";"SECRET_C_IsCalling";"is calling";"is calling";""\n"0";"BOOST_Sauce";"Sauce";"Sauce";""\n"0";"BOOST_Sauce_desc";"Burns";"Burns";""\n'
        '"0";"JOG_Swipe";"Swipe to run";"Swipe to run";""\n', encoding="utf-8")
    (loc / "xx-yy.txt").write_text('"0";"JOG_Title";"Made-up Run";"Le ""Run""";""\n"0";"CHU_Title";"Fuse";"";""\n', encoding="utf-8")
    (loc / "NapLocSettings.asset").write_text("x")
    return assets


class BuildTest(unittest.TestCase):
    def test_cuts_the_pictures_and_writes_the_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            assets = fake_export(Path(d) / "export")
            dist = Path(d) / "dist"
            notes: list[str] = []
            res = build_frantics.build(assets, dist, warn=notes.append)
            art = dist / "frantics" / "art"
            manifest = json.loads((art / "manifest.json").read_text())
            self.assertEqual(set(manifest["images"]), {"button", "wait", "chairMap.1", "chairMask.1", "buttonIcon.Jog", "boost.12"})
            self.assertEqual(res, {"pictures": 6, "fonts": 1, "languages": 2, "sounds": 4})
            # what the app's own data names: the level's button picture, the boosts that resolve
            self.assertEqual(pixel(png.read(art / manifest["images"]["buttonIcon.Jog"]), 0, 0), RED)
            self.assertEqual(pixel(png.read(art / manifest["images"]["boost.12"]), 0, 0), GREEN)
            self.assertNotIn("boost.13", manifest["images"])
            # a control the page has no picture for is left out, with its line
            self.assertEqual(manifest["howToPlay"], {"Jog": ["swipe"]})
            self.assertEqual(manifest["sounds"], {"ring": "sound-ring.ogg"})
            self.assertEqual(manifest["playerColors"], {"byId": ["#ff8000"], "default": "#0000ff"})
            self.assertEqual(manifest["voice"], {"en-gb": ["fox-en-gb-1.ogg", "fox-en-gb-2.ogg"], "xx-yy": ["fox-xx-yy-1.ogg"]})
            self.assertEqual((art / "fox-en-gb-2.ogg").read_bytes(), b"fox2")
            self.assertEqual(manifest["tint"], ["button"])
            self.assertEqual(manifest["font"], "font.ttf")
            self.assertEqual((art / "font.ttf").read_bytes(), b"font")
            for name in list(manifest["images"].values()) + [manifest["font"]]:
                self.assertRegex(name, r"^[A-Za-z0-9_.-]+$")
                self.assertTrue((art / name).is_file(), name)
            button = png.read(art / manifest["images"]["button"])
            self.assertEqual(button.rows, [RED * 2] * 2)
            # the map is back on its full drawing: 6 x 8, the sprite 1 from the left, its bottom 2 above the edge
            full = png.read(art / manifest["images"]["chairMap.1"])
            self.assertEqual((full.width, full.height), (6, 8))
            self.assertEqual(pixel(full, 1, 3), GREEN)
            self.assertEqual(pixel(full, 2, 5), GREEN)
            self.assertEqual(pixel(full, 1, 2), CLEAR)
            self.assertEqual(pixel(full, 1, 6), CLEAR)
            self.assertEqual(pixel(full, 3, 4), CLEAR)
            self.assertTrue(any("Clay_BG" in n for n in notes))  # what the made-up app lacks is reported

    def test_takes_the_game_titles_per_language(self):
        with tempfile.TemporaryDirectory() as d:
            res = build_frantics.build(fake_export(Path(d)), Path(d) / "out", warn=lambda _w: None)
            art = Path(d) / "out" / "frantics" / "art"
            self.assertEqual(res["languages"], 2)
            self.assertEqual(json.loads((art / "manifest.json").read_text())["languages"], ["en-gb", "xx-yy"])
            en = json.loads((art / "texts" / "en-gb.json").read_text())
            self.assertEqual(en, {"titles": {"Jog": "Made-up Run"}, "howToWin": {"Jog": "Be first"},
                                  "missions": {"0": "Help {0}"}, "gameMissions": {"Jog": "Ride the most"},
                                  "tips": {"JOG": "Pushed you:", "MOST_COINS_YOU": "You are rich"},
                                  "ui": {"accept": "Accept", "foxCall": "Fox is calling", "foxCaller": "Fox"}, "boosts": {"12": "Sauce"},
                                  "boostNotes": {"12": "Burns"},
                                  "howToPlay": {"Jog-0": "Swipe to run"}})
            other = json.loads((art / "texts" / "xx-yy.json").read_text(encoding="utf-8"))
            # an empty translation falls back to the English column
            self.assertEqual(other, {"titles": {"Chu": "Fuse", "Jog": 'Le "Run"'}, "howToWin": {}, "missions": {}, "gameMissions": {}, "tips": {},
                                     "ui": {}, "boosts": {}, "boostNotes": {}, "howToPlay": {}})

    def test_an_export_without_a_sprite_list_gives_our_own_look(self):
        with tempfile.TemporaryDirectory() as d:
            assets = Path(d) / "Assets"
            (assets / "Texture2D").mkdir(parents=True)
            notes: list[str] = []
            self.assertIsNone(build_frantics.build(assets, Path(d) / "dist", warn=notes.append))
            self.assertFalse((Path(d) / "dist" / "frantics" / "art").exists())
            self.assertIn("--frantics-apk", notes[0])

    def test_the_page_build_takes_the_art_and_leaves_it_out_of_the_precache(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d) / "work"
            fake_export(work / "export" / "frantics" / "ExportedProject")
            web = Path(d) / "web"
            web.mkdir()
            (web / "index.html").write_text("<!doctype html>")
            res = build_page.build(web, Path(d) / "out", work, note=lambda _m: None)
            self.assertEqual(res["games"]["frantics"]["pictures"], 6)
            self.assertIsNone(res["games"]["kip"])
            files = json.loads((Path(d) / "out" / "precache.json").read_text())["files"]
            self.assertEqual(files, ["index.html"])
            self.assertTrue((Path(d) / "out" / "frantics" / "art" / "manifest.json").is_file())
            plain = build_page.build(web, Path(d) / "out", work, art=False, note=lambda _m: None)
            self.assertIsNone(plain["games"]["frantics"])
            self.assertFalse((Path(d) / "out" / "frantics").exists())

    def test_export_settings_are_per_app(self):
        self.assertEqual(build_page.export_settings(build_frantics)["SpriteExportMode"], "Texture2D")
        self.assertEqual(build_page.export_settings(build_page.build_kip), build_page.EXPORT_SETTINGS)
        self.assertNotEqual(build_page.export_key(build_frantics), build_frantics.APK_SHA256 + json.dumps(build_page.EXPORT_SETTINGS, sort_keys=True))


if __name__ == "__main__":
    unittest.main()
