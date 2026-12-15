# Remove MakeHuman's logo print from the T-shirt textures (no real branding in the city):
# each logo disc is filled with the fabric round it (the median of a ring outside it) plus a
# little of the cloth's own grain. Run after blender/people_kit.py has written people_tex/.
#   python3 tools/people-tex-clean.py assets/life/people_tex
import sys, os
from PIL import Image, ImageFilter
import numpy as np

# texture: [(centre x, centre y, radius) in a 1024 px layer]
LOGOS = {"female_casualsuit01": [(782, 205, 140)], "female_casualsuit02": [(786, 252, 140)], "male_casualsuit02": [(568, 182, 118)]}
d = sys.argv[1]
for name, discs in LOGOS.items():
    p = os.path.join(d, name + ".png")
    if not os.path.exists(p):
        continue
    im = Image.open(p)
    a = np.asarray(im.convert("RGBA")).astype(np.float32)
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    grain = np.asarray(im.convert("RGB").filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
    detail = np.asarray(im.convert("RGB")).astype(np.float32) - grain
    for (cx, cy, r) in discs:
        dist = np.hypot(xx - cx, yy - cy)
        ring = (dist > r * 1.15) & (dist < r * 1.45)
        fill = np.median(a[ring][:, :3], axis=0)
        inside = dist < r
        soft = np.clip((r - dist) / 12.0, 0, 1)[..., None]
        # the fabric's own grain: fine noise the size of the weave, so the patch isn't flat
        rng = np.random.default_rng(int(cx * 7 + cy))
        noise = rng.normal(0.0, 3.0, size=(H, W, 1)).astype(np.float32)
        newc = fill[None, None, :] + noise
        a[..., :3] = np.where(inside[..., None], a[..., :3] * (1 - soft) + newc * soft, a[..., :3])
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA").save(p)
    print("cleaned", name)
