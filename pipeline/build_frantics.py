"""Cut the Frantics app's art into the pictures the page's Frantics screens use.

Input is the AssetRipper export of the Android app; output goes to
<web-dist>/frantics/art/: one PNG per picture slot of the controller screen,
the app's font, the fox's phone call sounds and voice, the app's wording of
what the screens say per language, and a
manifest.json that names them (read by
web/js/games/frantics/art.js). Without it the page shows the Frantics
screens in our own look. Nothing here is ever written
outside the work folder.

The app keeps its interface pictures packed into atlases. With sprites
exported as textures, each atlas page's .meta lists its sprites by name with
their rectangles (y from the bottom edge), and the pictures are cut from
there.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

from pipeline import png

APK_SHA256 = "3abf3d79096cf8b6fb986c254737dc2c339fafb532dc59f5306e8caf37a5131e"  # com.playstation.frantics 1.8
EXPORT_REL = Path("export") / "frantics" / "ExportedProject" / "Assets"
# Only this game's players need the art: the page fetches it on demand.
PRECACHE = False
# What the build says when it has no unpacked app to take art from.
WITHOUT_APP = "our own look (pass --{}-apk for the original art, texts and sounds)"
# On top of the settings every app is unpacked with (see build_page.py).
EXPORT_SETTINGS = {"SpriteExportMode": "Texture2D"}

# Picture slot of the page -> sprite in the app's atlases.
SPRITES = {
    "background": "Clay_BG",
    "button": "Button_Big",
    "pad": "SwipePad",
    "padIcon": "SwipeIcon",
    "knob": "Shooty_Center",
    "tiltRing": "Gyro_CircleBG",
    "tiltDot": "Gyro_Circle",
    "tv": "Icon_TV",
    "win": "1Crown_icon",
    "lose": "Clay_Crater",
    "coin": "Big_Coin",
    "crown": "1Crown",
    "fox": "FoxInRing",
    "phone": "Button_Round_Medium_Icon_Phone",
    # the frame of the app's own layout: its top bar, buttons, timer, panels
    "topBar": "TopBar_Grey",
    "tabLeft": "TopBar_Bottom_Left",
    "tabRight": "TopBar_Bottom_Right",
    "buttonBase": "Button_Big_BG_2",
    "wideButton": "Button_Square_Medium",
    "wideBase": "Button_Square_Medium_BG",
    "roundButton": "Button_Round_Medium",
    "timer": "Timer_BG",
    "timerHand": "Timer_Pointer",
    "panel": "Message_BG",
    "marker": "Marker_Medium_BGNoArrow",
    "ring": "Avatar_Ring",
    "aimRing": "Circle_Dotted",
    "roundBase": "Button_Round_Medium_BG",
    "hangUp": "Button_Round_Medium_Icon_HangUpPhone",
    "slider": "Bar_BG",
    "sliderHandle": "Bar_Handle",
    "tag": "Marker_Short_BGNoArrow",
    "howPanel": "HowToPlay_Panel",
    "playerButton": "Avatar_Button_BG",
    "nameTag": "Marker_PriceTag",
    "aimHead": "Shooty_Handle",
    "aimShaft": "Shooty_PowerbarFrame",
    "tiltDots": "Gyro_Circle_Dotted",
    "tiltLine": "Gyro_Linear_BG",
    "tiltLineDots": "Gyro_Linear_Dotted",
    # the animals of the lobby, by the page's names for them
    "animal.chicken": "Animal_InRing_Chicken", "animal.elephant": "Animal_InRing_Elephant",
    "animal.elk": "Animal_InRing_Elk", "animal.baboon": "Animal_InRing_Baboon",
    "animal.cow": "Animal_InRing_Cow", "animal.hound": "Animal_InRing_Basset",
    "animal.crocodile": "Animal_InRing_Crocodile", "animal.giraffe": "Animal_InRing_Giraffe",
    "animal.horse": "Animal_InRing_Horse", "animal.pig": "Animal_InRing_Pig",
    "animal.platypus": "Animal_InRing_Platypus", "animal.rhino": "Animal_InRing_Rhino",
    # the picture on the big button, by level (matched by name; Chu's is the one its screen names)
    "buttonIcon.Bouncy": "Button_Icon_Bouncy",
    "buttonIcon.Chair": "Button_Icon_Chair",
    "buttonIcon.Chu": "Button_Icon_Parachute",
    "buttonIcon.Flap": "Button_Icon_Flappy",
    "buttonIcon.Ice": "Button_Icon_Snowflake",
    "buttonIcon.Pass": "Button_Icon_PassTheBomb_Left",
    "buttonIcon.Rocket": "Button_Icon_Rocket",
}
# Picture slot -> a texture the app keeps as its own file.
TEXTURES = {
    "buttonIcon.Cust": "Icon_Shake",
    "buttonIcon.Bike": "Button_Icon_Bike",
    "buttonIcon.Heavy": "Button_Icon_Heavy",
    "wait": "Icon_Waiting",
    "trapMap": "Minimap",
    "message": "Icon_Message",
    "tiltSide": "2DGyroPhone",
    "tiltAny": "3DGyroPhone",
}
# Chair's arena maps, one per round in the order of the app's ChairClientUI
# (its tutorial map is never shown). Each is a sprite trimmed from a larger drawing; its
# mask (a texture of the drawing's full size, white where a mine may go)
# says how large that was.
CHAIR_MAPS = {"0": "Level_1_C_Minimap", "1": "Level_2_Minimap", "2": "Level_3_Minimap"}
MINE_PIN = ("MinePin_BG", "MinePin_Icon_SpringTrap")
# Slots drawn in grey clay that the page colours with its accent colour.
TINTED = ["button"]
FONTS = ["PE_GrandstanderClassic-Bold.otf", "Grandstander Classic - Bold.ttf"]
COLORS = {"background": "#19181c", "surface": "#2b2930", "text": "#f4efe6", "buttonText": "#fffaf0"}

NUM = r"(-?[\d.]+(?:e-?\d+)?)"
SHEET_SPRITE = re.compile(
    rf"^      name: (.+)\n      rect:\n        serializedVersion: \d+\n        x: {NUM}\n        y: {NUM}\n"
    rf"        width: {NUM}\n        height: {NUM}$", re.M)
SPRITE_RECT = re.compile(rf"^  m_Rect:\n    serializedVersion: \d+\n    x: {NUM}\n    y: {NUM}\n    width: {NUM}\n    height: {NUM}$", re.M)


def sheet_sprites(meta_text: str) -> dict:
    """An atlas page's .meta -> {sprite name: (x, y from the bottom, width, height)}."""
    return {name.strip(): tuple(float(v) for v in nums) for name, *nums in SHEET_SPRITE.findall(meta_text)}


def sprite_rect(asset_text: str):
    """A Sprite .asset -> where the sprite sat in the drawing it was trimmed from: (x, y from the bottom, w, h)."""
    m = SPRITE_RECT.search(asset_text)
    return tuple(float(v) for v in m.groups()) if m else None


class _Atlases:
    """The full-size atlas pages of an export, read when a sprite is first cut from them."""

    def __init__(self, textures: Path):
        self.where: dict = {}
        self.pages: dict = {}
        metas = sorted(textures.glob("sactx-*.png.meta")) if textures.is_dir() else []
        for meta in metas:
            page = meta.with_suffix("")  # the .png
            if "-var-" in meta.name or not page.is_file():  # half-size copies of the same pages
                continue
            for name, rect in sheet_sprites(meta.read_text(encoding="utf-8", errors="replace")).items():
                self.where.setdefault(name, (page, rect))

    def cut(self, name: str):
        if name not in self.where:
            return None
        page, (x, y, w, h) = self.where[name]
        if page not in self.pages:
            self.pages[page] = png.read(page)
        image = self.pages[page]
        return image.crop(round(x), round(image.height - y - h), round(w), round(h))


# Texts the page takes from the app, per language: each game's title, its
# one line on how to win, and the fox's secret missions. The rest of the
# wording is our own.
# Our own text keys (web/js/games/frantics/texts.js) and the app's texts that
# say the same; several keys are joined with a space.
UI_TEXTS = {
    "title": ["GEN_Title"], "lookAtTv": ["GEN_C_LookAtTV"], "waitOthers": ["GEN_C_WaitingForPlayers"], "dead": ["GEN_C_Dead"],
    "coins": ["GEN_C_NoCoins"], "ready": ["GEN_C_Ready"], "skip": ["GEN_CLIENT_Skip"], "accept": ["GEN_Accept"],
    "give": ["GEN_C_Give"], "choose": ["GEN_C_Sabotage_ChooseVictim"], "chooseGift": ["GEN_Assembly_Giving_Header"],
    "customizeTitle": ["CUST_C_Shake"], "shapeTitle": ["CUST_C_ShakeToShape"], "animalTitle": ["CUST_C_AnimalFound"], "animalDone": ["CUST_C_ThatsMe"], "everybodyHelp": ["CUST_IsEverybodyReady"],
    "auctionPick": ["AUCTION_IntroTextNormal"], "bid": ["AUCTION_PlaceBid"], "bidWon": ["AUCTION_Win"],
    "bidLost": ["AUCTION_Lost"], "bidNone": ["AUCTION_YouDidNotBid"], "foxHeard": ["SECRET_C_GotIt"],
    "foxRead": ["SECRET_C_Read"], "foxCall": ["SECRET_C_CallerName", "SECRET_C_IsCalling"],
    "foxCaller": ["SECRET_C_CallerName"], "foxSecret": ["SECRET_C_SecretMessage", "SECRET_C_CallerName"],
    "bidOn": ["AUCTION_YouBidOn"], "prisonCrowns2": ["BOOST_2Crowns"], "prisonCrowns1": ["BOOST_Crown"],
    "prisonNothing": ["GEN_FinishedNot"],
    "gamePractice": ["GEN_Practice"], "calibrate": ["GEN_Gyro_HoldNeutralTip"],
    "howToPlay": ["GEN_CLIENT_HTP_HEADER"],
    "animal_chicken": ["GEN_Chicken"], "animal_elephant": ["GEN_Elephant"], "animal_elk": ["GEN_Elk"],
    "animal_baboon": ["GEN_Baboon"], "animal_cow": ["GEN_Cow"], "animal_hound": ["GEN_Hound"],
    "animal_crocodile": ["GEN_Croc"], "animal_giraffe": ["GEN_Giraffe"], "animal_horse": ["GEN_Horse"],
    "animal_pig": ["GEN_Pig"], "animal_platypus": ["GEN_Platypus"], "animal_rhino": ["GEN_Rhino"],
}
# The kinds of control a level's how-to-play list names, by the app's prefab.
HOW_TO_KINDS = {"Button": "button", "3DGyro": "gyro3d", "2DGyro": "gyro2d", "Drag": "drag", "Swipe": "swipe"}
# Sounds of the fox's phone call, and his voice per language.
SOUNDS = {"ring": "Ringing_Phone_06.ogg", "message": "Secret_Incoming_Message.ogg", "hangup": "Secret_DisconnectCall.ogg"}
VOICE = "SECRET_FOX_*.ogg"
SETTINGS_LEVEL = re.compile(r"(UIClientSettings|ClientUISettings)$")
REF = r"\{fileID: \d+, guid: (\w+)"

SECRET_MISSIONS = ["SECRET_MISSION_MAKE_OTHER_WIN", "SECRET_MISSION_OTHER_NOT_WIN", "SECRET_MISSION_GET_MOST_COINS",
                   "SECRET_MISSION_FINISH_3RD"]
# Walk: the fox's tips after a game, by the key the console sends: one for
# each game, and these. "_YOU" speaks of the player holding the phone.
TIPS = ["MOST_CROWNS", "MOST_CROWNS_YOU", "MOST_COINS", "MOST_COINS_YOU", "SABOTAGE"]
TEXT_LINE = re.compile(r'^"[^"]*";"([^"]+)";"((?:[^"]|"")*)";"((?:[^"]|"")*)"')
TAGS = re.compile(r"<[^>]*>")
TEXT_MAX = 300


def text_table(text: str) -> dict:
    """A language file of the app -> { key: text }. A line is
    "0";"KEY";"English";"translation";"note"."""
    out = {}
    for line in text.splitlines():
        m = TEXT_LINE.match(line.strip().lstrip("\ufeff"))
        if m:
            value = TAGS.sub("", (m.group(3) or m.group(2)).replace('""', '"')).replace("\\n", " ").strip()
            if value:
                out[m.group(1)] = value[:TEXT_MAX]
    return out


def settings_files(assets: Path) -> dict:
    """{ level: text of its phone settings }"""
    out = {}
    for f in sorted((assets / "MonoBehaviour").glob("*Settings.asset")):
        level = SETTINGS_LEVEL.sub("", f.stem)
        if level != f.stem and level.isalnum():
            out[level] = f.read_text(encoding="utf-8", errors="replace")
    return out


def guid_index(assets: Path) -> dict:
    """{ guid: file } for every file of the export that has one."""
    out = {}
    for meta in assets.rglob("*.meta"):
        if meta.is_file():
            m = re.search(r"^guid: (\w+)", meta.read_text(encoding="utf-8", errors="replace"), re.M)
            if m:
                out[m.group(1)] = meta.with_suffix("")
    return out


def how_to_play(assets: Path, index: dict) -> dict:
    """{ level: [[kind, text key], ...] }: the controls a level's how-to-play
    panel lists, in its order."""
    out = {}
    for level, text in settings_files(assets).items():
        rows = []
        for prefab, key in re.findall(r"- Prefab: " + REF + r"[^\n]*\n\s+CustomSprite: [^\n]*\n\s+LabelLocalizationKey: (\w+)", text):
            name = index[prefab].stem if prefab in index else ""
            kind = HOW_TO_KINDS.get(name.replace("HowToPlay_InputType_", ""))
            if kind:
                rows.append([kind, key])
        if rows:
            out[level] = rows
    return out


def player_colors(assets: Path) -> dict:
    """{ "byId": [colour, ...], "default": colour }: the colour the app gives
    a player's controls, from its list of player colours."""
    f = assets / "GameObject" / "AvatarDistributor.prefab"
    if not f.is_file():
        return {}
    text = f.read_text(encoding="utf-8", errors="replace")

    def hexes(part: str) -> list:
        return ["#" + "".join(f"{round(float(v) * 255):02x}" for v in rgb)
                for rgb in re.findall(r"UIColor: \{r: ([\d.]+), g: ([\d.]+), b: ([\d.]+)", part)]
    head, _, tail = text.partition("DefaultColors:")
    start = head.find("m_PlayerColors:")
    by_id = hexes(head[start:]) if start >= 0 else []
    default = hexes(tail[:400])
    out = {}
    if by_id:
        out["byId"] = by_id
    if default:
        out["default"] = default[0]
    return out


def boost_names(assets: Path, field: str = "DisplayName") -> dict:
    """{ boost type: text key } from the app's list of boosts: their names,
    or with field "Description" what each does."""
    f = assets / "MonoBehaviour" / "GameBoostInfoList.asset"
    if not f.is_file():
        return {}
    text = f.read_text(encoding="utf-8", errors="replace")
    out = {}
    for kind, body in re.findall(r"- BoostType: (\d+)\n((?:    .*\n)*)", text):
        m = re.search(rf"^    {field}: (\w+)$", body, re.M)
        if m:
            out[kind] = m.group(1)
    return out


def text_keys(assets: Path, how: dict | None = None) -> dict:
    """Which of the app's texts the page takes, by section: { section:
    { our id: the app's key, or several to join } }."""
    titles: dict = {}
    games = assets / "Resources" / "rules" / "EnabledGames.asset"
    if games.is_file():
        for level, key in re.findall(r"- levelName: (\w+)\n\s+displayName: (\w+)", games.read_text(encoding="utf-8", errors="replace")):
            titles[level] = key
    win: dict = {}
    for level, text in settings_files(assets).items():
        m = re.search(r"HowToWinLocalizationKey: (\w+)", text)
        if m:
            win[level] = m.group(1)
    # Secret: the fox's missions by kind (the order of the app's rules), and
    # the one each game has of its own
    missions = {str(i): key for i, key in enumerate(SECRET_MISSIONS)}
    own = {level: "SECRET_MISSION_GAME_SPECIFIC_" + level.upper() for level in titles}
    tips = {key: "POSTGAME_" + key for key in [*(level.upper() for level in titles), *TIPS]}
    play = {f"{level}-{i}": key for level, rows in (how or {}).items() for i, (_kind, key) in enumerate(rows)}
    return {"titles": titles, "howToWin": win, "missions": missions, "gameMissions": own, "tips": tips, "ui": UI_TEXTS,
            "boosts": boost_names(assets), "boostNotes": boost_names(assets, "Description"), "howToPlay": play}


def build_texts(assets: Path, out: Path, how: dict | None = None) -> list:
    """Writes texts/<language>.json for every language of the app; returns
    the language codes."""
    keys = text_keys(assets, how)

    def worded(table: dict, key) -> str | None:
        parts = [table.get(k) for k in ([key] if isinstance(key, str) else key)]
        return " ".join(parts) if all(parts) else None

    codes = []
    for f in sorted((assets / "Resources" / "naploc").glob("*.txt")):
        code = f.stem.lower()
        if not re.fullmatch(r"[a-z]{2}-[a-z]{2}", code):
            continue
        table = text_table(f.read_text(encoding="utf-8", errors="replace"))
        texts = {kind: {name: worded(table, key) for name, key in sorted(of.items()) if worded(table, key)} for kind, of in keys.items()}
        if not any(texts.values()):
            continue
        (out / "texts").mkdir(exist_ok=True)
        (out / "texts" / f"{code}.json").write_text(json.dumps(texts, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        codes.append(code)
    return codes


def build(assets: Path, dist: Path, warn=print) -> dict | None:
    out = dist / "frantics" / "art"
    if out.exists():
        shutil.rmtree(out)
    textures = assets / "Texture2D"
    atlases = _Atlases(textures)
    if not atlases.where:
        warn("the unpacked Frantics app has no sprite list (it is from an older run): pass --frantics-apk again")
        return None
    out.mkdir(parents=True)
    images: dict = {}

    def save(slot: str, image) -> None:
        name = slot.replace(".", "-") + ".png"
        png.write(out / name, image)
        images[slot] = name

    for slot, sprite in SPRITES.items():
        image = atlases.cut(sprite)
        if image:
            save(slot, image)
        else:
            warn(f"missing Frantics sprite: {sprite}")
    for slot, name in TEXTURES.items():
        src = textures / f"{name}.png"
        if src.is_file():
            shutil.copyfile(src, out / (slot.replace(".", "-") + ".png"))
            images[slot] = slot.replace(".", "-") + ".png"
        else:
            warn(f"missing Frantics picture: {name}.png")

    for key, sprite in CHAIR_MAPS.items():
        mask = textures / f"{sprite}_MineMask.png"
        asset = assets / "Sprite" / f"{sprite}.asset"
        image = atlases.cut(sprite)
        size = png.read(mask) if mask.is_file() else None
        rect = sprite_rect(asset.read_text(encoding="utf-8", errors="replace")) if asset.is_file() else None
        if not (image and size and rect):
            warn(f"missing Frantics arena map: {sprite}")
            continue
        # back onto the full drawing, so the map and its mask cover the same area
        full = png.Image.blank(size.width, size.height).paste(image, round(rect[0]), round(size.height - rect[1] - rect[3]))
        save(f"chairMap.{key}", full)
        save(f"chairMask.{key}", size)

    # What the app's own data names: the picture on each level's button, and
    # the picture of every boost (auction lots, sabotages).
    index = guid_index(assets)

    def referred(guid: str):
        f = index.get(guid)
        if f is None:
            return None
        if f.suffix == ".png":
            return png.read(f) if f.is_file() else None
        return atlases.cut(f.stem)

    for level, text in settings_files(assets).items():
        m = re.search(r"ButtonSprite2D: " + REF, text)
        image = referred(m.group(1)) if m else None
        if image:
            save(f"buttonIcon.{level}", image)
    boosts = assets / "MonoBehaviour" / "GameBoostInfoIconList_Client.asset"
    if boosts.is_file():
        for kind, guid in re.findall(r"- BoostType: (\d+)\n\s+Sprite: " + REF, boosts.read_text(encoding="utf-8", errors="replace")):
            image = referred(guid)
            if image:
                save(f"boost.{kind}", image)

    pin, icon = (atlases.cut(n) for n in MINE_PIN)
    if pin:
        # the pin points down at the spot: put its tip in the middle of the picture
        side = max(pin.width, pin.height * 2)
        left = (side - pin.width) // 2
        mark = png.Image.blank(side, side).paste(pin, left, side // 2 - pin.height)
        if icon:
            mark = mark.over(icon, left + (pin.width - icon.width) // 2, side // 2 - pin.height + round(pin.width * 0.5) - icon.height // 2)
        save("mine", mark)
    else:
        warn(f"missing Frantics sprite: {MINE_PIN[0]}")

    font = next((f for f in FONTS if (assets / "Font" / f).is_file()), None)
    manifest: dict = {"colors": COLORS, "tint": [s for s in TINTED if s in images], "images": images}
    if font:
        manifest["font"] = "font" + Path(font).suffix
        shutil.copyfile(assets / "Font" / font, out / manifest["font"])
    else:
        warn("missing Frantics font")
    # the colour of each player's controls, by the console's colour id
    palette = player_colors(assets)
    if palette:
        manifest["playerColors"] = palette

    how = how_to_play(assets, index)
    if how:
        manifest["howToPlay"] = {level: [kind for kind, _key in rows] for level, rows in how.items()}
    languages = build_texts(assets, out, how)
    if languages:
        manifest["languages"] = languages
    else:
        warn("missing Frantics game titles")

    # the fox's phone call: its sounds, and his voice in each language
    sounds = {}
    for name, file in SOUNDS.items():
        src = next(iter(sorted(assets.rglob(file))), None)
        if src:
            shutil.copyfile(src, out / f"sound-{name}.ogg")
            sounds[name] = f"sound-{name}.ogg"
    voice: dict = {}
    for src in sorted(assets.rglob(VOICE)):
        code = src.parent.name.lower()
        if re.fullmatch(r"[a-z]{2}-[a-z]{2}", code):
            name = f"fox-{code}-{len(voice.setdefault(code, [])) + 1}.ogg"
            shutil.copyfile(src, out / name)
            voice[code].append(name)
    if sounds:
        manifest["sounds"] = sounds
    if voice:
        manifest["voice"] = voice
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    return {"pictures": len(images), "fonts": 1 if font else 0, "languages": len(languages),
            "sounds": len(sounds) + sum(len(v) for v in voice.values())}
