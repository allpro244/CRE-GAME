#!/usr/bin/env python3
"""Bake the painted words of the city's ghost signs (walls.gdshader party_wall) into one atlas.

Real ghost signs are period sign-writing: slab serifs and condensed grotesques. Two OFL fonts from
Google Fonts are fetched at bake time (Alfa Slab One, Oswald SemiBold); only their rendering, the
atlas, is committed, never the font files. Rows: every word in both faces, 128 px a row, the word
left-aligned and scaled to fit 1000 px. Thirty-two words a face, two faces. Writes assets/kit/ghost_words.png (a white mask on black)
and prints the GLSL table of each row's used width (share of 1024) for walls.gdshader GHOST_W.

Words: plain period trades, nothing about sale or lease (owner, 2026-12-15).
    python3 tools/bake-ghost-words.py
"""
import io, os, re, sys, urllib.request
from PIL import Image, ImageDraw, ImageFont

WORDS = ["FURNITURE", "STORAGE", "HOTEL", "COAL & ICE", "PIANOS", "BAKERY", "CIGARS", "LOFTS",
         "TRUCKING", "FIREPROOF", "MOVING", "WAREHOUSE",
         # upstairs tenants' gold-leaf window lettering (walls.gdshader storey): rows 12-19 of a face
         "LAW OFFICES", "DENTIST", "TAILOR", "ATTORNEYS", "INSURANCE", "ACCOUNTANT", "OPTICIAN", "DANCE STUDIO",
         # shopfront sign bands, by trade (walls.gdshader ground_floor): rows 20-31 of a face
         "DELI", "GROCERY", "CAFE", "CLEANERS", "LAUNDROMAT", "PHARMACY", "BOUTIQUE", "PIZZA",
         "RESTAURANT", "HARDWARE", "LIQUORS", "NAILS"]
CSS = "https://fonts.googleapis.com/css2?family=Alfa+Slab+One&family=Oswald:wght@600"
ROW, W = 128, 1024

def fonts():
    req = urllib.request.Request(CSS, headers={"User-Agent": "Wget/1.12"})   # an old agent gets .ttf
    css = urllib.request.urlopen(req).read().decode()
    out = []
    for fam, url in re.findall(r"font-family: '([^']+)'.*?src: url\((https://[^)]+\.ttf)\)", css, re.S):
        out.append((fam, urllib.request.urlopen(url).read()))
    return out

def main():
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    faces = fonts()
    assert len(faces) == 2, faces
    rows = [(f, w) for f in faces for w in WORDS]
    atlas = Image.new("L", (W, ROW * len(rows)), 0)
    widths = []
    for i, ((fam, data), word) in enumerate(rows):
        size = 112
        while True:
            font = ImageFont.truetype(io.BytesIO(data), size)
            x0, y0, x1, y1 = font.getbbox(word)
            if x1 - x0 <= 1000 and y1 - y0 <= 108:
                break
            size -= 2
        d = ImageDraw.Draw(atlas)
        h = y1 - y0
        d.text((8 - x0, i * ROW + (ROW - h) // 2 - y0), word, fill=255, font=font)
        widths.append((x1 - x0 + 16) / W)
    out = os.path.join(here, "assets", "kit", "ghost_words.png")
    atlas.save(out, optimize=True)
    print(out, atlas.size, "rows", len(rows))
    print("const float GHOST_W[%d] = float[](%s);" % (len(widths), ", ".join("%.3f" % w for w in widths)))

main()
