"""Rebuild Kino Room extension icons (requires Pillow only at build time)."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
destination = root / "icons"
destination.mkdir(exist_ok=True)

for size in (16, 48, 128):
    scale = 8
    px = size * scale
    image = Image.new("RGBA", (px, px))
    draw = ImageDraw.Draw(image)
    pad = round(px * 0.035)
    draw.rounded_rectangle(
        (pad, pad, px - pad, px - pad),
        radius=round(px * 0.18),
        fill="#1c1b18",
    )
    def point(x, y):
        return (round(px * x / 32), round(px * y / 32))
    gold = "#d8b77c"
    draw.rounded_rectangle(
        (*point(3, 6), *point(29, 26)), radius=round(px / 16),
        outline=gold, width=max(1, round(px * 1.8 / 32)),
    )
    for x in (7, 25):
        draw.line((point(x, 6), point(x, 26)), fill=gold, width=max(1, round(px * 1.2 / 32)))
    draw.polygon(
        [
            point(12, 11),
            point(12, 21),
            point(21, 16),
        ],
        fill=gold,
    )
    image.resize((size, size), Image.Resampling.LANCZOS).save(
        destination / f"icon-{size}.png"
    )
