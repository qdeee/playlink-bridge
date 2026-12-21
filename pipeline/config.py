"""Where the optional local configuration lives.

The page tooling reads only `work_dir` from it (see web_common); without the
file everything goes to <repo>/work.
"""
from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PATH = REPO_ROOT / "config" / "local.json"


def config_path() -> Path:
    env = os.environ.get("PLAYLINK_CONFIG")
    return Path(env) if env else DEFAULT_PATH
