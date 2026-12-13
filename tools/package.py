"""Package only the extension runtime for Brave/Chrome installation."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
output = root.parent / f"KinoRoom-{version}.zip"
runtime = [
    "manifest.json",
    "content.js",
    "catalog.js",
    "cinema.js",
    "cinema.css",
    "player-bridge.js",
    "player-skin.css",
    "background.js",
    "popup.html",
    "popup.js",
    "popup.css",
    "README.md",
    *manifest["icons"].values(),
    "docs/validation-2.4.1.md",
    "docs/screenshots/cover.png",
    "docs/screenshots/player.png",
    "docs/screenshots/library.png",
    "docs/screenshots/resume.png",
    "docs/screenshots/mobile.png",
]

with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=8) as archive:
    for filename in runtime:
        path = root / filename
        if not path.is_file():
            raise FileNotFoundError(path)
        archive.write(path, filename.replace("\\", "/"))

with ZipFile(output) as archive:
    names = set(archive.namelist())
    required = {
        "manifest.json",
        *manifest["icons"].values(),
        "docs/validation-2.4.1.md",
        "docs/screenshots/cover.png",
        "docs/screenshots/player.png",
        "docs/screenshots/library.png",
        "docs/screenshots/resume.png",
        "docs/screenshots/mobile.png",
    }
    if not required.issubset(names):
        raise RuntimeError("Missing runtime files in the release archive")

print(f"Ready: {output} ({output.stat().st_size} bytes, {len(runtime)} files)")
