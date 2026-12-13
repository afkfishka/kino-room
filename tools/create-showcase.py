"""Create polished README showcase cards from verified UI screenshots."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tests" / "artifacts"
OUT = ROOT / "docs" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)

W, H = 1600, 900
CARD_H = 1100
BG = (14, 15, 18)
PANEL = (25, 27, 31)
TEXT = (245, 242, 238)
MUTED = (171, 174, 181)
ACCENT = (255, 128, 109)
FONT = Path("C:/Windows/Fonts/seguisb.ttf")
FONT_REG = Path("C:/Windows/Fonts/segoeui.ttf")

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
    draw.rounded_rectangle((72, 64, 82, 110), 5, fill=ACCENT)
    draw.text((104, 67), eyebrow.upper(), font=font(19, True), fill=ACCENT)
    draw.text((72, 132), title, font=font(54, True), fill=TEXT, stroke_width=0)
    draw.text((75, 205), subtitle, font=font(25), fill=MUTED)
    draw.text((72, 1070), "KINO ROOM", font=font(18, True), fill=TEXT)
    draw.text((W - 225, 1070), "VERSION 2.3.0", font=font(17, True), fill=MUTED)
    return im

def load(name):
    return Image.open(SOURCE / name)

# Main repository cover: product identity and a real view of the interface.
cover = Image.new("RGBA", (W, H), BG + (255,))
d = ImageDraw.Draw(cover)
d.rounded_rectangle((72, 86, 84, 150), 6, fill=ACCENT)
d.text((112, 91), "KINO ROOM  /  2.3.0", font=font(22, True), fill=ACCENT)
d.text((72, 228), "Твой кинотеатр", font=font(64, True), fill=TEXT)
d.text((72, 306), "для KinoKino", font=font(64, True), fill=TEXT)
d.text((76, 424), "Смотри. Сохраняй. Возвращайся", font=font(27), fill=MUTED)
d.text((76, 472), "к фильму с того же места.", font=font(27), fill=MUTED)
d.rounded_rectangle((76, 570, 465, 632), 18, fill=ACCENT)
d.text((105, 585), "CHROMIUM  ·  BRAVE", font=font(21, True), fill=(24, 22, 23))
d.text((76, 842), "ОТКРЫТЫЙ ПРОЕКТ · ЛОКАЛЬНАЯ БИБЛИОТЕКА", font=font(17, True), fill=MUTED)
add_screenshot(cover, load("desktop.png"), (560, 165, 960, 600), 24, (0.5, 0.5))
cover.save(OUT / "cover.png", optimize=True)

cards = [
    ("player.png", "watch-1920.png", "Плеер и рекомендации",
     "Фокус на видео, быстрый возврат к просмотру и следующая часть франшизы.",
     "01  /  WATCH"),
    ("library.png", "live-library-2.3.0.png", "Твоя библиотека",
     "История, «Смотреть позже», поиск и просмотренные фильмы — в одном месте.",
     "02  /  COLLECTION"),
    ("resume.png", "live-playback-2.3.0.png", "Продолжай с того же места",
     "Позиция сохраняется локально, когда выбранный источник поддерживает HTML5.",
     "03  /  CONTINUE"),
]
for filename, source, title, subtitle, eyebrow in cards:
    im = base(title, subtitle, eyebrow)
    add_screenshot(im, load(source), (90, 265, 1420, 800), 22, (0.5, 0.5))
    im.convert("RGB").save(OUT / filename, optimize=True)

# Mobile card: keep the complete portrait capture visible inside a device frame.
mobile = base("Кинотеатр в кармане", "Адаптивная компоновка без горизонтальной прокрутки.", "04  /  MOBILE")
shot = contain(load("live-playback-mobile-2.3.0.png"), (430, 700))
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
