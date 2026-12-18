#!/usr/bin/env python3
"""Inspect a skyline-pan.gd capture with Pillow >= 9.1.

Reproject each frame into the final recovery view using its camera basis.
Measure the central 76% across and 40–95% down to limit sky and border pixels.
still_MAE and prev_MAE are mean absolute differences in 8-bit luma against
the last frame and preceding frame. edge_ratio is horizontal gradient strength
at strong reference edges relative to the final frame (1.0 means unchanged). The final pan and
recovery frames have exactly the reference pose and need no resampling.

A persistent residual after stopping can flag trails. It cannot isolate
ghosting from animation, reflections, exposure or incomplete settling.
Subpixel resampling itself can soften moving edges. Inspect the PNGs and
compare only matching sequences. These are image diagnostics, not timings.
"""
import argparse
import json
import math
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat
except ImportError:
    raise SystemExit("Install Pillow >= 9.1 to use compare-pan.py")


def basis(frame):
    # Godot camera axes to image right, down, forward.
    return [tuple(sign * x for x in frame["basis_" + key])
            for key, sign in (("x", 1), ("y", -1), ("z", -1))]


def project(image, source, target, focal):
    """Pillow expects a map from output pixels back to input pixels."""
    if source == target:
        return image
    cx, cy = image.width / 2, image.height / 2
    rows = []
    for axis in source:
        a, b, c = [sum(x*y for x, y in zip(axis, v)) for v in target]
        rows.append((a, b, c*focal - a*cx - b*cy))
    right, down, depth = rows
    if depth[2] <= 0:
        raise ValueError("Pan too wide for a common view")
    matrix = [(focal*v + center*z) / depth[2]
              for row, center in ((right, cx), (down, cy)) for v, z in zip(row, depth)]
    matrix.extend(z / depth[2] for z in depth[:2])
    return image.transform(image.size, Image.Transform.PERSPECTIVE, matrix,
                           resample=Image.Resampling.BICUBIC)


def edges(image):
    # Horizontal derivative across vertical window frames, excluding wrap.
    w, h = image.size
    return ImageChops.difference(image.crop((1, 0, w, h)), image.crop((0, 0, w-1, h)))


def mean(image, mask=None):
    return ImageStat.Stat(image, mask).mean[0]


def report(folder):
    manifest = json.loads((folder / "manifest.json").read_text())
    frames = manifest["frames"]
    w, h = manifest["width"], manifest["height"]
    fov = manifest["horizontal_fov_deg"]
    if not 0 < fov < 180 or not frames or frames[-1]["phase"] != "recovery":
        raise ValueError("Expected a perspective pan ending in recovery")
    focal = w / (2 * math.tan(math.radians(fov) / 2))
    final = frames[-1]
    target = basis(final)
    roi = (round(.12*w), round(.40*h), round(.88*w), round(.95*h))

    def aligned(frame):
        if math.dist(frame["origin"], final["origin"]) > .001:
            raise ValueError("Camera translated. Rotation-only reprojection is invalid")
        src = basis(frame)
        # Reject pans that expose the image boundary within the measurement area.
        guard = Image.new("L", (w, h))
        guard.paste(255, (3, 3, w-3, h-3))
        if project(guard, src, target, focal).crop(roi).getextrema()[0] < 255:
            raise ValueError("Pan exceeds the common crop")
        with Image.open(folder / frame["file"]) as im:
            if im.size != (w, h):
                raise ValueError("Frame size differs from manifest")
            return project(im.convert("L"), src, target, focal).crop(roi)

    reference = aligned(final)
    gradient = edges(reference)
    mask = gradient.point(lambda x: 255 if x >= 12 else 0)
    if not mask.getbbox():
        raise ValueError("No reference edges in the crop")
    ref_strength = mean(gradient, mask)
    print("frame phase       still_MAE  prev_MAE  edge_ratio")
    prev = None
    for f in frames:
        current = aligned(f)
        residual = mean(ImageChops.difference(current, reference))
        change = "-" if prev is None else f"{mean(ImageChops.difference(current, prev)):.3f}"
        ratio = mean(edges(current), mask) / ref_strength
        print(f"{f['index']:5} {f['phase']:10} {residual:10.3f} {change:>9} {ratio:11.3f}")
        prev = current


def self_test():
    # A yaw of atan(8/256) moves the optical axis 8 pixels to the right.
    image = Image.new("L", (320, 180))
    ImageDraw.Draw(image).rectangle((156, 35, 162, 150), fill=220)
    normal = [(1,0,0), (0,-1,0), (0,0,-1)]
    angle = math.atan(8/256)
    c, s = math.cos(angle), math.sin(angle)
    turned = [(c,0,-s), (0,-1,0), (-s,0,-c)]
    pan = project(image, normal, turned, 256)
    assert abs(pan.getbbox()[0] - 164) <= 1
    aligned = project(pan, turned, normal, 256)
    difference = ImageChops.difference
    assert mean(difference(image, aligned)) < .1 * mean(difference(image, pan))
    blurred = image.filter(ImageFilter.GaussianBlur(2))
    mask = edges(image).point(lambda x: 255 if x >= 12 else 0)
    assert mean(edges(blurred), mask) < .5 * mean(edges(image), mask)
    print("PASS synthetic yaw direction, residual reduction and edge softening")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path, help="skyline-pan.gd output directory")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
    elif args.folder:
        try:
            report(args.folder)
        except (OSError, KeyError, TypeError, ValueError) as exc:
            parser.error(str(exc))
    else:
        parser.error("provide a capture folder or --self-test")
