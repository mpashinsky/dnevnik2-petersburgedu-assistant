from pathlib import Path
from PIL import Image, ImageDraw
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "petersburgedu-homework"
STORE = ROOT / "store"
DIST = ROOT / "dist"
ICONS = EXTENSION / "icons"
ICONS.mkdir(exist_ok=True)
DIST.mkdir(exist_ok=True)

# Original vector-style artwork, rendered from coordinates; no portal branding.
scale = 4
art = Image.new("RGBA", (128 * scale, 128 * scale))
draw = ImageDraw.Draw(art)
def box(coords):
    return tuple(round(value * scale) for value in coords)
def line(points, fill, width):
    draw.line([(round(x * scale), round(y * scale)) for x, y in points], fill=fill, width=width * scale, joint="curve")
draw.rounded_rectangle(box((16, 16, 112, 112)), radius=24 * scale, fill="#12584e")
draw.rounded_rectangle(box((33, 29, 90, 99)), radius=6 * scale, fill="white")
line([(41, 29), (41, 99)], "#c4ddd5", 5)
for end, y in [(78, 46), (72, 57), (64, 68)]:
    line([(50, y), (end, y)], "#769e92", 3)
draw.ellipse(box((62, 64, 102, 104)), fill="#c3f281", outline="#12584e", width=3 * scale)
line([(72, 84), (79, 91), (93, 75)], "#12584e", 5)
for size in (16, 32, 48, 128):
    art.resize((size, size), Image.Resampling.LANCZOS).save(ICONS / f"icon-{size}.png")

manifest = json.loads((EXTENSION / "manifest.json").read_text())
assert manifest["permissions"] == ["storage"]
assert len(manifest["description"]) <= 132
assert manifest["content_scripts"][0]["matches"] == ["https://dnevnik2.petersburgedu.ru/*"]
files = {"manifest.json", "README.txt", manifest["background"]["service_worker"]}
files.update({manifest["action"]["default_popup"], "popup.js", "popup.css"})
for content_script in manifest["content_scripts"]:
    files.update(content_script.get("js", []))
    files.update(content_script.get("css", []))
files.update(manifest["icons"].values())
for relative in files:
    assert (EXTENSION / relative).is_file(), relative
for size, relative in manifest["icons"].items():
    with Image.open(EXTENSION / relative) as icon:
        assert icon.size == (int(size), int(size))
        assert icon.mode == "RGBA"
archive = DIST / f"petersburgedu-homework-{manifest['version']}.zip"
with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as package:
    for relative in sorted(files):
        package.write(EXTENSION / relative, relative)
with zipfile.ZipFile(archive) as package:
    assert "manifest.json" in package.namelist()
    assert package.testzip() is None
    assert set(package.namelist()) == files
    assert json.loads(package.read("manifest.json")) == manifest
checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
(archive.with_suffix(".zip.sha256")).write_text(f"{checksum}  {archive.name}\n")
print(f"Created {archive}: {archive.stat().st_size} bytes, {len(files)} files")
print(f"SHA-256: {checksum}")
