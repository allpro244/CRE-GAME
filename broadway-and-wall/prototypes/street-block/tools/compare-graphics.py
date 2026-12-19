#!/usr/bin/env python3
"""Compare two graphics-review.sh directories or report.txt files.

Exit 0 within budget, 1 for increased counters beyond tolerance, 2 for invalid
or incomparable captures. These are scene counters, not FPS measurements.
"""
import argparse
import json
import math
import re
import struct
from pathlib import Path

FIELDS = ("draw calls", "objects", "primitives", "static MB", "video MB")
SHOT = re.compile(r"SHOT draw calls (\d+), objects (\d+), primitives (\d+), "
                  r"static memory (\d+) MB, video memory (\d+) MB")
CAMERA = re.compile(r"([\w.-]+) ([-+.,\deE]+) ([-+.\deE]+)")


def capture_settings(folder, name):
    """Recover additional evidence when archived sidecars are available."""
    facts = {}
    image = folder / (name + ".png")
    if image.is_file():
        with image.open("rb") as f:
            header = f.read(24)
        if len(header) != 24 or not header.startswith(b"\x89PNG\r\n\x1a\n") or header[12:16] != b"IHDR":
            raise ValueError(f"invalid PNG header in {image}")
        facts[name + " resolution"] = struct.unpack(">II", header[16:])
    log = folder / (name + ".log")
    if log.is_file():
        for line in log.read_text().splitlines():
            if "Using Device:" in line or "Using Device #" in line:
                facts[name + " renderer"] = line
            if "ERROR:" in line:
                raise ValueError(f"{log} contains {line}")
    return facts


def read_report(path):
    if path.is_dir():
        path = path / "report.txt"
    lines = path.read_text().strip().splitlines()
    if not lines or lines[-1] != "Ready for visual review":
        raise ValueError(f"{path} incomplete")
    settings, counts = {}, {}
    names = path.parent / "names.json"
    if names.is_file():
        settings["messages"] = json.loads(names.read_text())
    pending = None
    for line in lines:
        if re.search(r"ERROR:|Assertion failed|(?:errors|failures)=[1-9]", line):
            raise ValueError(f"{path} failed checks: {line}")
        if re.fullmatch(r"\d+\.\d+\.\S+", line):
            settings["Godot"] = line
        elif re.match(r"[a-fA-F0-9]{64}  ", line):
            settings["payload SHA256"] = line[:64].lower()
        elif line.startswith("SETTINGS "):
            settings["capture settings"] = line
        elif match := CAMERA.fullmatch(line):
            name, eye, hour = match.groups()
            values = tuple(map(float, eye.split(",") + [hour]))
            if len(values) != 7 or not all(map(math.isfinite, values)):
                raise ValueError(f"{path} invalid camera: {line}")
            if pending or name in counts:
                raise ValueError(f"{path} duplicate or missing shot near {name}")
            pending = name
            settings[name + " camera/time"] = values
            settings.update(capture_settings(path.parent, name))
        elif line.startswith("SHOT draw calls"):
            shot = SHOT.fullmatch(line)
            if not pending or not shot:
                raise ValueError(f"{path} unexpected shot: {line}")
            counts[pending] = tuple(map(int, shot.groups()))
            pending = None
    if pending or not counts or not {"Godot", "payload SHA256"} <= settings.keys():
        raise ValueError(f"{path} missing version, payload or counter data")
    return settings, counts


def near_black(folder, name):
    """Optional visual warning for daylight shots. Real shadows are also dark."""
    try:
        from PIL import Image, ImageChops
    except ImportError:
        return None
    path = (folder if folder.is_dir() else folder.parent) / (name + ".png")
    if not path.is_file():
        return None
    with Image.open(path) as image:
        r, g, b = image.convert("RGB").split()
        brightest = ImageChops.lighter(r, ImageChops.lighter(g, b))
        return sum(brightest.histogram()[:5])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--tolerance", type=float, default=0, metavar="PERCENT",
                        help="allowed increase per counter per shot (default 0)")
    parser.add_argument("--field-mb", type=int, default=0, choices=range(7),
                        help="extra MB for the RGB16F reflection field, up to 1024 squared")
    parser.add_argument("--city-finish", action="store_true",
                        help="limit finish to one quad and 8 bytes per output pixel of video memory")
    args = parser.parse_args()
    if not math.isfinite(args.tolerance) or args.tolerance < 0:
        parser.error("tolerance must be a finite nonnegative percentage")
    try:
        a, before = read_report(args.baseline)
        b, after = read_report(args.candidate)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    if before.keys() != after.keys():
        parser.error(f"shot sets differ: {sorted(before)} vs {sorted(after)}")
    differences = [f"{key}: {a.get(key)!r} vs {b.get(key)!r}"
                   for key in sorted(a.keys() | b.keys()) if a.get(key) != b.get(key)]
    if differences:
        parser.error("incomparable settings\n" + "\n".join(differences))
    if "capture settings" not in a:
        print("Verify matching quality, weather, frame count and LIFE_HIDE manually. Reports omit them.")
    if any(key not in a for name in before for key in (name+" resolution", name+" renderer")):
        print("Missing PNG or renderer evidence. Resolution or device unverified.")
    failed = False
    for name, initial in before.items():
        print(name)
        dark_a = near_black(args.baseline, name)
        dark_b = near_black(args.candidate, name)
        if dark_a is not None and dark_b is not None:
            print(f"  Near-black pixels (inspect visually) {dark_a:,} -> {dark_b:,}")
        if args.city_finish:
            if name + " resolution" not in a:
                parser.error("--city-finish requires matched PNGs")
            from PIL import Image
            def clipped(folder):
                path = (folder if folder.is_dir() else folder.parent) / (name + ".png")
                with Image.open(path) as image:
                    return [band.histogram()[255] for band in image.convert("RGB").split()]
            before_rgb, after_rgb = clipped(args.baseline), clipped(args.candidate)
            print(f"  RGB channel maxima (pixel counts) {before_rgb} -> {after_rgb}")
            # Limit additional full-scale samples to 0.1% per channel.
            if any(y-x > math.prod(a[name+" resolution"])*0.001 for x,y in zip(before_rgb,after_rgb)):
                print("  REGRESSION: lost highlight detail")
                failed = True
        for field, old, new in zip(FIELDS, initial, after[name]):
            delta = new - old
            rate = f"{100*delta/old:+.2f}%" if old else "n/a"
            allowance = args.field_mb if field in ("static MB", "video MB") else 0
            over = 100 * (delta - allowance) > args.tolerance * old
            if args.city_finish and field != "static MB":
                resolution = a.get(name + " resolution")
                if not resolution:
                    parser.error("--city-finish requires matched PNGs")
                # Replace percentage tolerance with an absolute cap. Round
                # up because the engine reports whole MiB for each shot.
                cap = {"draw calls": 1, "objects": 1, "primitives": 2,
                       "video MB": math.ceil(math.prod(resolution)*8 / 1048576)}[field]
                over = delta > cap
            failed |= over
            print(f"  {field:12} {old:11,} -> {new:11,}  {delta:+11,}  {rate:>9}"
                  + ("  REGRESSION" if over else ""))
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
