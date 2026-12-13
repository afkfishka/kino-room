"""Create polished README showcase cards from verified UI screenshots."""
from pathlib import Path
import json
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(os.environ.get("KR_TEST_ARTIFACTS", ROOT / "tests" / "artifacts"))
OUT = ROOT / "docs" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)
VERSION = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))["version"]

W, H = 1600, 900
CARD_H = 1100
BG = (21, 20, 17)
PANEL = (32, 30, 25)
TEXT = (242, 237, 227)
MUTED = (179, 173, 160)
ACCENT = (216, 183, 124)
FONT = Path("C:/Windows/Fonts/seguisb.ttf")
FONT_REG = Path("C:/Windows/Fonts/segoeui.ttf")
DISPLAY_FONT = Path("C:/Windows/Fonts/georgia.ttf")

def font(size, bold=False):
    path = FONT if bold else FONT_REG
    return ImageFont.truetype(str(path), size)

def rounded_mask(size, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius, fill=255)
    return mask

def fit_crop(image, size, anchor=(0.5, 0.5)):
    image = image.convert("RGB")
    scale = max(size[0] / image.width, size[1] / image.height)
    nw, nh = round(image.width * scale), round(image.height * scale)
    image = image.resize((nw, nh), Image.Resampling.LANCZOS)
    left = round((nw - size[0]) * anchor[0])
    top = round((nh - size[1]) * anchor[1])
    return image.crop((left, top, left + size[0], top + size[1]))

def contain(image, size):
    image = image.convert("RGB")
    scale = min(size[0] / image.width, size[1] / image.height)
    nw, nh = round(image.width * scale), round(image.height * scale)
    return image.resize((nw, nh), Image.Resampling.LANCZOS)

def add_screenshot(canvas, screenshot, box, radius=22, anchor=(0.5, 0.5)):
    x, y, w, h = box
    shot = fit_crop(screenshot, (w, h), anchor)
    shadow = Image.new("RGBA", (w + 48, h + 48), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle((20, 20, w + 20, h + 20), radius, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    canvas.alpha_composite(shadow, (x - 24, y - 10))
    canvas.paste(shot, (x, y), rounded_mask((w, h), radius))
    ImageDraw.Draw(canvas).rounded_rectangle((x, y, x + w - 1, y + h - 1), radius, outline=(75, 78, 85), width=2)

def base(title, subtitle, eyebrow):
    im = Image.new("RGBA", (W, CARD_H), BG + (255,))
    draw = ImageDraw.Draw(im)
    draw.text((72, 67), eyebrow, font=font(19), fill=ACCENT)
    draw.text((72, 132), title, font=ImageFont.truetype(str(DISPLAY_FONT), 54), fill=TEXT)
    draw.text((75, 205), subtitle, font=font(25), fill=MUTED)
    draw.text((72, 1070), "KINO ROOM", font=font(18, True), fill=TEXT)
    draw.text((W - 225, 1070), f"VERSION {VERSION}", font=font(17, True), fill=MUTED)
    return im

def load(name):
    return Image.open(SOURCE / name)

# Main repository cover: product identity and a real view of the interface.
cover = Image.new("RGBA", (W, H), BG + (255,))
d = ImageDraw.Draw(cover)
d.text((76, 91), f"Kino Room  /  {VERSION}", font=font(22), fill=ACCENT)
d.text((72, 228), "Личный", font=ImageFont.truetype(str(DISPLAY_FONT), 76), fill=TEXT)
d.text((72, 315), "кинозал", font=ImageFont.truetype(str(DISPLAY_FONT), 76), fill=TEXT)
d.text((76, 444), "Просмотр и коллекция", font=font(27), fill=MUTED)
d.text((76, 486), "в одном расширении.", font=font(27), fill=MUTED)
d.line((76, 580, 465, 580), fill=ACCENT, width=1)
d.text((76, 606), "Chromium  ·  Brave", font=font(21), fill=TEXT)
d.text((76, 842), "Локальные данные · открытый проект", font=font(17), fill=MUTED)
add_screenshot(cover, load("desktop.png"), (620, 165, 900, 600), 24, (0.5, 0.0))
cover.save(OUT / "cover.png", optimize=True)

cards = [
    ("player.png", "watch-1920.png", "Плеер и рекомендации",
     "Фокус на видео, быстрый возврат к просмотру и следующая часть франшизы.",
     "01  /  Просмотр"),
    ("library.png", "library-desktop.png", "Личная библиотека",
     "Продолжение, полная история и «Смотреть позже» — в одном месте.",
     "02  /  Коллекция"),
    ("resume.png", "resume.png", "Продолжай с того же места",
     "Позиция сохраняется локально, когда выбранный источник поддерживает HTML5.",
     "03  /  Продолжение"),
]
for filename, source, title, subtitle, eyebrow in cards:
    im = base(title, subtitle, eyebrow)
    add_screenshot(im, load(source), (90, 265, 1420, 800), 22, (0.5, 0.5))
    im.convert("RGB").save(OUT / filename, optimize=True)

# Mobile card: keep the complete portrait capture visible inside a device frame.
mobile = base("Узкое окно", "Адаптивная компоновка без горизонтальной прокрутки.", "04  /  Адаптивность")
shot = contain(load("watch-390.png"), (430, 700))
device = Image.new("RGBA", (470, 740), (0, 0, 0, 0))
device_draw = ImageDraw.Draw(device)
device_draw.rounded_rectangle((0, 0, 469, 739), 34, fill=(7, 8, 10), outline=(79, 82, 90), width=3)
device.paste(shot, ((470 - shot.width) // 2, (740 - shot.height) // 2), rounded_mask(shot.size, 16))
mobile.alpha_composite(device, (965, 285))
md = ImageDraw.Draw(mobile)
md.text((95, 360), "390 px", font=font(48, True), fill=ACCENT)
md.text((95, 435), "Плеер, библиотека", font=font(27, True), fill=TEXT)
md.text((95, 478), "и основные действия", font=font(27, True), fill=TEXT)
md.text((95, 521), "остаются доступны", font=font(27, True), fill=TEXT)
md.text((95, 564), "на узком экране.", font=font(27, True), fill=TEXT)
mobile.convert("RGB").save(OUT / "mobile.png", optimize=True)

print("Showcase ready:")
for path in sorted(OUT.glob("*.png")):
    print(f"  {path.relative_to(ROOT)}  {path.stat().st_size:,} bytes")
