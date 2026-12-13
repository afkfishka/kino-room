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
        radius=round(px * 0.25),
        fill="#ff896f",
    )
    draw.polygon(
        [
            (round(px * 0.39), round(px * 0.26)),
            (round(px * 0.39), round(px * 0.74)),
            (round(px * 0.72), round(px * 0.50)),
        ],
        fill="#20141a",
    )
    image.resize((size, size), Image.Resampling.LANCZOS).save(
        destination / f"icon-{size}.png"
    )
