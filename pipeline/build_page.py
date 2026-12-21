"""Build the phone page into work/web-dist, with the original apps' art when they are there.

CLI: python3 -m pipeline.build_page [--thatsyou-apk PATH] [--kip-apk PATH] [--frantics-apk PATH] [--no-art]

The page source comes from web/. For each game whose Android app is given
(That's You! 1.6, Knowledge is Power 1.5, Frantics 1.8) the app is unpacked
with AssetRipper and its art, fonts and texts are copied into
work/web-dist/<game>/ by build_<game>.py. The unpacked app is kept in work/,
so later runs can leave the option out. Without an app, or with --no-art,
that game's screens keep their plain look. Nothing from an app is ever
written outside work/. The run also fetches the tunnel tool.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import zipfile
from pathlib import Path

from pipeline import assetripper, build_frantics, build_kip, build_thatsyou, tools, web_common

# Per game: its id (the folder under work/ and in the page), title and builder.
GAMES = [
    ("thatsyou", "That's You!", "1.6", build_thatsyou),
    ("kip", "Knowledge is Power", "1.5", build_kip),
    ("frantics", "Frantics", "1.8", build_frantics),
]
# Games whose builder sets PRECACHE = False fetch their art on demand.
NOT_PRECACHED_DIRS = tuple(f"{gid}/" for gid, _, _, builder in GAMES if not getattr(builder, "PRECACHE", True))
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


NO_CACHE = ["/", "/index.html", "/sw.js", "/precache.json", "/manifest.webmanifest"]
NOT_PRECACHED = {"precache.json", "sw.js", "_headers"}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def unzip_apk(apk: Path, dest: Path, digest: str) -> None:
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


def export_settings(builder) -> dict:
    """The export settings for one app: the shared ones plus the builder's own."""
    return {**EXPORT_SETTINGS, **getattr(builder, "EXPORT_SETTINGS", {})}


def export_key(builder) -> str:
    """What an export depends on: a finished export with another key is redone."""
    return builder.APK_SHA256 + json.dumps(export_settings(builder), sort_keys=True)


def export_app(game: str, title: str, version: str, builder, apk: Path, work: Path) -> None:
    if sha256(apk) != builder.APK_SHA256:
        raise SystemExit(f"{apk} is not the {title} app version {version} that the page was made for")
    unzip_apk(apk, work / "apk" / game, builder.APK_SHA256)
    settings = export_settings(builder)
    assetripper.export(work / "apk" / game, work / "export" / game, settings,
                       exe=assetripper.default_exe(work), key=export_key(builder))


def copy_web(web: Path, dst: Path) -> None:
    for p in sorted(web.rglob("*")):
        rel = p.relative_to(web)
        parts = rel.parts
        if parts[0] == "test" or any(part.startswith(".") for part in parts):
            continue
        if p.is_dir():
            continue
        if p.suffix.lower() == ".md":
            continue
        target = dst / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, target)


def output_files(root: Path) -> list[str]:
    return sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())


def write_precache(root: Path) -> dict:
    files = [f for f in output_files(root) if f not in NOT_PRECACHED and not f.startswith(NOT_PRECACHED_DIRS)]
    h = hashlib.sha256()
    for f in files:
        h.update(f"{f}\t{hashlib.sha256((root / f).read_bytes()).hexdigest()}\n".encode("utf-8"))
    data = {"version": h.hexdigest()[:16], "files": files}
    (root / "precache.json").write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
    return data


def write_headers(root: Path) -> None:
    lines = []
    for p in NO_CACHE:
        lines.append(f"{p}\n  Cache-Control: no-cache\n")
    (root / "_headers").write_text("".join(lines), encoding="utf-8")


def build(web: Path, out: Path, work: Path, art: bool = True, note=print) -> dict:
    """Build into <out>.tmp and replace <out>. Returns {"files", "version", "games": {id: result or None}}."""
    if not (web / "index.html").is_file():
        raise SystemExit(f"page source not found: {web / 'index.html'}")
    tmp = Path(str(out) + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    games = {}
    try:
        copy_web(web, tmp)
        for game, _title, _version, builder in GAMES:
            assets = work / builder.EXPORT_REL
            games[game] = builder.build(assets, tmp, warn=lambda w: note(f"  note: {w}")) if art and assets.is_dir() else None
        pre = write_precache(tmp)
        write_headers(tmp)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    old = Path(str(out) + ".old")
    if old.exists():
        shutil.rmtree(old)
    if out.exists():
        out.rename(old)
    tmp.rename(out)
    if old.exists():
        shutil.rmtree(old, ignore_errors=True)
    return {"files": len(output_files(out)), "version": pre["version"], "games": games}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="python3 -m pipeline.build_page", description=__doc__.split("\n")[0])
    for game, title, version, _builder in GAMES:
        ap.add_argument(f"--{game}-apk", type=Path, help=f"the {title} Android app, version {version}")
    ap.add_argument("--no-art", action="store_true", help="plain page without the apps' art and texts")
    args = ap.parse_args(argv)

    work = web_common.work_dir()
    for game, title, version, builder in GAMES:
        apk = getattr(args, f"{game}_apk")
        if apk and not args.no_art:
            print(f"unpacking the {title} app (the first run downloads AssetRipper)...")
            export_app(game, title, version, builder, apk.expanduser(), work)

    res = build(web_common.WEB_SRC, web_common.web_dist(), work, art=not args.no_art)
    print(f"built the page: {res['files']} files -> {web_common.web_dist()}")
    for game, title, _version, builder in GAMES:
        r = res["games"][game]
        if r is None:
            print(f"{title}: " + getattr(builder, "WITHOUT_APP", "plain look (pass --{}-apk for the original art and texts)").format(game))
        else:
            print(f"{title}: " + ", ".join(f"{v} {k}" for k, v in r.items()))
    cloudflared = tools.ensure("cloudflared", work)
    print(f"tunnel tool ready: {tools.executable(cloudflared, 'cloudflared')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
