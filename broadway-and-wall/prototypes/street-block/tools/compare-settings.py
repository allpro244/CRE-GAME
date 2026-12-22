#!/usr/bin/env python3
"""Reads what compare-settings.gd drew: how far "on" is from "off", beside how far "off" is from itself drawn again.
usage: compare-settings.py DIR   (writes <view>-diff.png, the difference times 8, beside the pictures)"""
import sys, glob, os
import numpy as np
from PIL import Image
d = sys.argv[1]
def load(p): return np.asarray(Image.open(p).convert("RGB")).astype(int)
def row(name, a, b):
    x = np.abs(a - b).max(2)
    print(f"| {name} | {x.mean():.3f} | {np.percentile(x, 99.9):.0f} | {x.max()} | {(x > 2).mean() * 100:.3f} | {(x > 8).mean() * 100:.3f} |")
    return x
print("| picture | mean (of 255) | 99.9th percentile | worst | % pixels off by more than 2 | more than 8 |\n|---|---|---|---|---|---|")
for p in sorted(glob.glob(f"{d}/*-off.png")):
    v = os.path.basename(p)[:-8]
    a = load(p)
    if os.path.exists(f"{d}/{v}-off2.png"): row(v + ", drawn twice the same", a, load(f"{d}/{v}-off2.png"))
    x = row(v + ", changed", a, load(f"{d}/{v}-on.png"))
    Image.fromarray(np.clip(x * 8, 0, 255).astype("uint8")).save(f"{d}/{v}-diff.png")
    m = sorted(glob.glob(f"{d}/{v}-move-off-*.png"))
    if m:
        A = [load(q) for q in m]; B = [load(q.replace("-move-off-", "-move-on-")) for q in m]
        row(v + ", moving, changed", np.concatenate(A), np.concatenate(B))
        # shimmer: how much each picture differs from the one before it, off against on
        f = lambda S: np.mean([np.abs(S[i + 1] - S[i]).mean() for i in range(len(S) - 1)])
        print(f"| {v}, frame to frame change | off {f(A):.3f} | on {f(B):.3f} | | | |")
