#!/usr/bin/env python3
"""The digits of Public Sans, all one width: writes src/ui/system/public-sans-digits.woff2 (needs `pip install fonttools brotli`).

The font's own equal-width digits (its `tnum` forms) take the places of 0 to 9, so nothing has to ask for them. They are set
on 0.70 of an em, wider than any digit needs, and a figure fell apart into its digits: here they stand on 0.645, about
Inter's. Public Sans is under the SIL OFL 1.1 with no reserved name (public-sans-LICENSE.txt), which allows it."""
import os
from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
WIDE = 1290   # of 2000 to the em
font = TTFont(HERE + "/node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2")
forms, table = {}, font["GSUB"].table
for rec in table.FeatureList.FeatureRecord:
    if rec.FeatureTag == "tnum":
        for i in rec.Feature.LookupListIndex:
            for st in table.LookupList.Lookup[i].SubTable: forms.update(getattr(getattr(st, "ExtSubTable", st), "mapping", {}))
names = font.getBestCmap()
digit = {ord(c): forms[names[ord(c)]] for c in "0123456789"}
for g in digit.values():
    adv, lsb = font["hmtx"][g]
    left = (adv - WIDE) // 2
    glyph = font["glyf"][g]; glyph.expand(font["glyf"])
    if glyph.isComposite():
        for part in glyph.components: part.x -= left
    else: glyph.coordinates.translate((-left, 0))
    glyph.recalcBounds(font["glyf"])
    font["hmtx"][g] = (WIDE, lsb - left)
for t in font["cmap"].tables:
    for c, g in digit.items():
        if c in t.cmap: t.cmap[c] = g
opt = subset.Options(); opt.layout_features = []; opt.name_IDs = ["*"]; opt.notdef_outline = True
cut = subset.Subsetter(opt); cut.populate(unicodes=list(digit)); cut.subset(font)
font.flavor = "woff2"
font.save(HERE + "/src/ui/system/public-sans-digits.woff2")
print("public-sans-digits.woff2:", {c: font["hmtx"][font.getBestCmap()[ord(c)]][0] for c in "0123456789"})
