import json
import pathlib
import sys
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
manifest_path = root / "module.json"
data = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
tag = "v" + data["version"]
if len(sys.argv) != 2 or sys.argv[1] != tag:
    raise SystemExit("Tag must match manifest version: " + tag)
repo = data["url"].rstrip("/")
if data["manifest"] != repo + "/releases/latest/download/module.json":
    raise SystemExit("Invalid installation URL")
if data["download"] != repo + "/releases/download/" + tag + "/magic-zones.zip":
    raise SystemExit("Invalid versioned download URL")
dist = root / "dist"
dist.mkdir(exist_ok=True)
manifest = manifest_path.read_bytes()
(dist / "module.json").write_bytes(manifest)
files = ["scripts/spell-walls.mjs", "scripts/auras.mjs", "scripts/zone-senses.mjs", "scripts/geometry.mjs", "scripts/editor.mjs", "scripts/token-terrain.mjs", "scripts/presets.mjs", "scripts/batch-presets.mjs", "scripts/manual-zones.mjs", "scripts/ground-spells.mjs", "scripts/zone-timing.mjs", *data["esmodules"], *data["styles"], "README.md"]
archive = dist / "magic-zones.zip"
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("module.json", manifest)
    for name in files:
        z.write(root / name, name)
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    assert z.read("module.json") == manifest
    assert set(z.namelist()) == {"module.json", *files}
print("Verified", tag, archive)
