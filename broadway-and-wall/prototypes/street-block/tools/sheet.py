# Side-by-side sheets: shots/compare_day.jpg and shots/compare_evening.jpg (Bevy left, Godot right).
import json, os
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.join(os.path.dirname(__file__), "..", "shots"))
cfg = json.load(open("../shots.json"))
try:
    F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
    F2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
except OSError:
    F = F2 = ImageFont.load_default()
for tag, names, pre in (("day", [s["name"] for s in cfg["shots"]], ""), ("evening", cfg["evening"]["shots"], "evening_")):
    names = [n for n in names if os.path.exists(f"bevy_{pre}{n}.png") and os.path.exists(f"godot_{pre}{n}.png")]
    if not names:
        continue
    W, H, top = 960, 540, 50
    sheet = Image.new("RGB", (W * 2 + 30, top + len(names) * (H + 40) + 10), (20, 20, 22))
    d = ImageDraw.Draw(sheet)
    d.text((10 + W // 2 - 60, 8), "BEVY 0.20", fill=(240, 240, 240), font=F)
    d.text((20 + W + W // 2 - 80, 8), "GODOT 4.8", fill=(240, 240, 240), font=F)
    for i, n in enumerate(names):
        y = top + i * (H + 40)
        d.text((10, y), f"{tag}: " + n.replace("_", " ")[2:], fill=(200, 200, 200), font=F2)
        for j, e in enumerate(("bevy", "godot")):
            im = Image.open(f"{e}_{pre}{n}.png").convert("RGB").resize((W, H), Image.LANCZOS)
            sheet.paste(im, (10 + j * (W + 10), y + 32))
    sheet.save(f"compare_{tag}.jpg", quality=88)
    print("sheet", f"shots/compare_{tag}.jpg", sheet.size)

# whole-city test: route keyframes 0 (the city), 2 (over downtown), 4 (in the street)
ks = [(k, n) for k, n in ((0, "the whole city"), (2, "over downtown"), (4, "in the street"))
      if os.path.exists(f"city_bevy_{k}.png") and os.path.exists(f"city_godot_{k}.png")]
if ks:
    W, H, top = 960, 540, 50
    sheet = Image.new("RGB", (W * 2 + 30, top + len(ks) * (H + 40) + 10), (20, 20, 22))
    d = ImageDraw.Draw(sheet)
    d.text((10 + W // 2 - 60, 8), "BEVY 0.20", fill=(240, 240, 240), font=F)
    d.text((20 + W + W // 2 - 80, 8), "GODOT 4.8", fill=(240, 240, 240), font=F)
    for i, (k, n) in enumerate(ks):
        y = top + i * (H + 40)
        d.text((10, y), "city: " + n, fill=(200, 200, 200), font=F2)
        for j, e in enumerate(("bevy", "godot")):
            im = Image.open(f"city_{e}_{k}.png").convert("RGB").resize((W, H), Image.LANCZOS)
            sheet.paste(im, (10 + j * (W + 10), y + 32))
    sheet.save("compare_city.jpg", quality=88)
    print("sheet shots/compare_city.jpg", sheet.size)
