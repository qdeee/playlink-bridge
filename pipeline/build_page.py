"""Build the phone page with the original app's art, and fetch the tunnel tool.

CLI: python3 -m pipeline.build_page [--apk PATH] [--kip-apk PATH] [--no-art]

With --apk (the That's You! Android app, version 1.6) the app is unpacked with
AssetRipper and its art, fonts and texts are copied into work/web-dist next to
our page source. The unpacked app is kept in work/, so later runs can leave
--apk out. --kip-apk does the same for the Knowledge is Power app (version
1.5). Without an app, or with --no-art, that game's screens keep their plain
look. Nothing from the app is ever written outside work/.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

from pipeline import assetripper, build_kip, build_web, tools, web_common

APK_SHA256 = "6bf13282cd189e3a960e56fff0f8f5acd1e4460d831d0c21ee022c55889379d5"  # com.playstation.iwyk 1.6 (1623)
EXPORT_SETTINGS = {
    "ScriptExportMode": "Decompiled",
    "ScriptContentLevel": "Level2",
    "ShaderExportMode": "Decompile",
    "ImageExportFormat": "Png",
    "AudioExportFormat": "Default",
    "SpriteExportMode": "Yaml",
    "TextExportMode": "Parse",
    "PreferOriginalTextureExtension": True,
    "BundledAssetsExportMode": "DirectExport",
    "DefaultVersion": "0.0.0a0",
    "TargetVersion": "0.0.0a0",
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def unzip_apk(apk: Path, dest: Path, digest: str = APK_SHA256) -> None:
    marker = dest / ".unzip-complete"
    if marker.is_file() and marker.read_text() == digest:
        return
    with zipfile.ZipFile(apk) as z:
        for info in z.infolist():
            if not (dest / info.filename).resolve().is_relative_to(dest.resolve()):
                raise ValueError(f"unsafe path in APK: {info.filename}")
        if dest.exists():
            shutil.rmtree(dest)
        z.extractall(dest)
    marker.write_text(digest)


def export_app(apk: Path, work: Path) -> None:
    if sha256(apk) != APK_SHA256:
        raise SystemExit(f"{apk} is not the That's You! app version 1.6 that the page was made for")
    unzip_apk(apk, work / "apk")
    key = APK_SHA256 + json.dumps(EXPORT_SETTINGS, sort_keys=True)
    assetripper.export(work / "apk", work / "export" / "app", EXPORT_SETTINGS,
                       exe=assetripper.default_exe(work), key=key)


def export_kip(apk: Path, work: Path) -> None:
    if sha256(apk) != build_kip.APK_SHA256:
        raise SystemExit(f"{apk} is not the Knowledge is Power app version 1.5 that the page was made for")
    unzip_apk(apk, work / "kip-apk", build_kip.APK_SHA256)
    key = build_kip.APK_SHA256 + json.dumps(EXPORT_SETTINGS, sort_keys=True)
    assetripper.export(work / "kip-apk", work / "export" / "kip", EXPORT_SETTINGS,
                       exe=assetripper.default_exe(work), key=key)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m pipeline.build_page", description=__doc__.split("\n")[0])
    ap.add_argument("--apk", type=Path, help="the That's You! Android app, version 1.6")
    ap.add_argument("--kip-apk", type=Path, help="the Knowledge is Power Android app, version 1.5")
    ap.add_argument("--no-art", action="store_true", help="plain page without the app's art and texts")
    args = ap.parse_args(argv)

    work = web_common.work_dir()
    assets = work / web_common.APP_ASSETS_REL
    if args.apk and not args.no_art:
        print("unpacking the app (the first run downloads AssetRipper)...")
        export_app(args.apk.expanduser(), work)
    if args.kip_apk and not args.no_art:
        print("unpacking the Knowledge is Power app...")
        export_kip(args.kip_apk.expanduser(), work)
    art = not args.no_art and assets.is_dir()
    if not art and not args.no_art:
        print("no unpacked app in work/: building the plain page (pass --apk for the original art)")

    warnings: list[str] = []
    res = build_web.build(web_common.WEB_SRC, web_common.web_dist(), assets, art=art, sounds=True,
                          warn=warnings.append)
    print(f"built the {res['mode']} page: {res['files']} files -> {web_common.web_dist()}")
    for w in warnings:
        if not w.startswith("no app export") and not w.startswith("--no-art"):
            print(f"  note: {w}")
    kip_assets = work / build_kip.EXPORT_REL
    if kip_assets.is_dir() and not args.no_art:
        k = build_kip.build(kip_assets, web_common.web_dist(), warn=lambda w: print(f"  note: {w}"))
        print(f"Knowledge is Power: {k['images']} images, {k['languages']} languages, {k['facts']} facts")
    else:
        print("Knowledge is Power: plain look (pass --kip-apk for the original art and texts)")
    cloudflared = tools.ensure("cloudflared", work)
    print(f"tunnel tool ready: {cloudflared / 'cloudflared'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
