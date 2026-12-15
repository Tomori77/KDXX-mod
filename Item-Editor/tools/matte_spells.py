"""批量抠图：将三部功法的 24 张豆包招式图用 BiRefNet 去底，输出 768x768 RGBA 到 修改后透明图片。"""
import os
import sys
import warnings

import torch
from PIL import Image, ImageDraw, ImageFont

warnings.filterwarnings("ignore")

ROOT = "D:/1orca/KDXXmod"
MATTING = os.path.join(ROOT, "tools", "BiRefNet_HR-matting")
sys.path.insert(0, MATTING)
from infer import load_model, predict, refine_foreground  # noqa: E402

BASE = os.path.join(ROOT, "Shen-Yi-Pin/docs/图片/神一品")
SRC = os.path.join(BASE, "未修改透明图片")
DST = os.path.join(BASE, "修改后透明图片")

SETS = {
    "岁星青萌录": ["抽芽", "青藤缚", "木灵指", "枯荣印", "藤龙绞", "春雷生", "万木回春", "青木化生"],
    "镇星厚载篇": ["聚尘", "厚土指", "山岳镇", "地龙翻", "镇岳啸", "磐石诀", "万土成山", "厚土化岳"],
    "太白裂锋录": ["断金指", "庚金剑气", "白虎啸", "金戈铁马", "万刃归宗", "裂天斩", "金身不坏", "庚金化煞"],
}

device = "cuda" if torch.cuda.is_available() else "cpu"
half = device == "cuda"
model = load_model(device, half)

cell = 360
font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 24)
sheet = Image.new("RGB", (cell * 4, (cell + 36) * 6), (250, 250, 250))
draw = ImageDraw.Draw(sheet)
idx = 0

for scripture, names in SETS.items():
    out_dir = os.path.join(DST, scripture)
    os.makedirs(out_dir, exist_ok=True)
    for name in names:
        src = os.path.join(SRC, scripture, name + ".png")
        image = Image.open(src).convert("RGB")
        pred = predict(model, image, device, 2048, half)
        mask = pred.resize(image.size)
        rgba = refine_foreground(image, pred) if device == "cuda" else image.copy()
        rgba.putalpha(mask)
        final = rgba.resize((768, 768), Image.LANCZOS)
        out = os.path.join(out_dir, name + ".png")
        final.save(out, optimize=True)
        print("matte", scripture, name, os.path.getsize(out) // 1024, "KB")

        thumb = final.copy()
        thumb.thumbnail((cell, cell))
        bg = Image.new("RGBA", thumb.size, (226, 232, 230, 255))
        preview = Image.alpha_composite(bg, thumb)
        x = (idx % 4) * cell + (cell - preview.width) // 2
        y = (idx // 4) * (cell + 36) + (cell - preview.height) // 2
        sheet.paste(preview.convert("RGB"), (x, y))
        draw.text(((idx % 4) * cell + 8, (idx // 4) * (cell + 36) + cell + 2), name, font=font, fill=(30, 30, 30))
        idx += 1

sheet.save(os.path.join(ROOT, "Item-Editor", ".matte-sheet.png"))
print("done")
