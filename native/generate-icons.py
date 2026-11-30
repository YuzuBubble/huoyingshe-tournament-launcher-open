"""Render the project's own geometric mark to platform icons; no game assets."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG = '#101b2e'
GOLD = '#f5bd63'
RECTS = [(48, 50, 144, 65), (48, 128, 144, 143), (88, 51, 104, 142),
         (57, 80, 73, 111), (119, 80, 135, 111)]


def icon(size: int, shape: str, foreground=False):
    scale = 4
    canvas = Image.new('RGBA', (size * scale, size * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    if not foreground:
        box = (0, 0, size * scale - 1, size * scale - 1)
        if shape == 'round':
            draw.ellipse(box, fill=BG)
        elif shape == 'square':
            draw.rectangle(box, fill=BG)
        else:
            draw.rounded_rectangle(box, radius=44 / 192 * size * scale, fill=BG)
    ratio = size * scale / 192
    for rect in RECTS:
        draw.rectangle(tuple(round(c * ratio) for c in rect), fill=GOLD)
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


for density, size, foreground_size in [('mdpi', 48, 108), ('hdpi', 72, 162),
                                     ('xhdpi', 96, 216), ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432)]:
    directory = ROOT / 'android/app/src/main/res' / f'mipmap-{density}'
    icon(size, 'rounded').save(directory / 'ic_launcher.png')
    icon(size, 'round').save(directory / 'ic_launcher_round.png')
    icon(foreground_size, 'square', foreground=True).save(directory / 'ic_launcher_foreground.png')

icon(1024, 'square').convert('RGB').save(ROOT / 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
