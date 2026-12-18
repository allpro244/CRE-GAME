#!/usr/bin/env python3
"""Build the static skyline stress fixture. See SKYLINE.md for a matched capture."""

import argparse
import hashlib
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

import shapely
from shapely.affinity import scale
from shapely.geometry import Polygon
from shapely.ops import unary_union

# The previous study assigned designs using a seeded Build desk lottery. Keep
# the order for its height and setback draws. Static buildings carry no design.
MODERN = (
    "madison madison#bronze avenue avenue#blue recessed recessed#basalt exchange "
    "exchange#carbon harbor harbor#smoke facet parkstone parkstone#pearl terraces "
    "veil fluted#steel"
).split()
OLDER = (
    "roman roman#buff artdeco artdeco#midnight vault vault#ash sutton "
    "sutton#slate beaux waffle#ash breuer"
).split()
# Rookwich block suffix -> floors for the silhouette anchors in the fixed view.
HEIGHTS = {
    44: 81, 291: 59, 296: 57, 278: 69, 354: 65, 109: 75, 266: 53, 130: 46,
    18: 71, 17: 63, 277: 39, 134: 46, 22: 49, 126: 67, 232: 72, 140: 35,
    299: 34, 45: 25, 47: 21, 46: 14, 294: 31,
}
OUTPUT_SHA256 = "1e850815511ecae6d40e8c43f534de40aa81590d7afe4510f61f1c8fe454f327"


def sites(parcels):
    """Consolidate adjoining parcels on one block inside the camera frustum."""
    blocks = defaultdict(list)
    for parcel in parcels:
        blocks[parcel["block"]].append(parcel)
    for block, lots in blocks.items():
        footprint = unary_union([Polygon(p["ring"]).buffer(0) for p in lots])
        for group in shapely.get_parts(footprint):
            x, y = group.centroid.coords[0]
            across, along = .773*x + .634*y, .634*x - .773*y
            if along < -335 or abs(across) > min(490, (along + 505)*.85) or group.area < 320:
                continue
            yield int(block[3:]), round(along), group, lots


def tiers(block, distance, group, rng):
    if block in HEIGHTS:
        floors = HEIGHTS[block]
        # Madison, Prism and Facet have uninterrupted upper slabs.
        straight = block in (277, 354, 266)
    else:
        if round(group.area) < 730 or distance < -285 or rng.random() < .19:
            return []
        key = rng.choice(MODERN + OLDER)
        straight = key in ("madison", "avenue", "prism#ink", "facet")
        floors = rng.randint(9, 22) if key in OLDER else rng.randint(18, 50)
        if distance < -120:
            floors = min(floors, rng.randint(10, 29))
        if distance > 330:
            floors = min(floors, 25)

    podium = group.buffer(-1.1, join_style="mitre").simplify(.32)
    if podium.geom_type != "Polygon" or podium.area < 530 or podium.interiors:
        return []
    rect = podium.minimum_rotated_rectangle
    for size in (1, .94, .86, .78, .71, .65, .6, .54, .48):
        slab = scale(rect, size, size)
        if podium.covers(slab):
            break
    else:
        return []
    if slab.area < 398:
        return []
    if slab.area > 2150:
        slab = scale(slab, .74, .74)
    elif slab.area > 1500:
        slab = scale(slab, .86, .86)

    if block == 44:
        return [(6, podium), (13, slab)] + [
            (end, scale(slab, size, size))
            for end, size in ((24, .87), (64, .72), (72, .62), (78, .47), (81, .34))
        ]
    if floors <= 23 and podium.area <= 1450:
        return [(floors, podium)]
    base = [(min(7, floors - 4), podium)]
    # The original mast, setback and ziggurat blocks always stepped in.
    if block in (278, 109, 126, 294) or (
        floors > 36 and not straight and rng.random() < .44
    ):
        return base + [(floors - 5, slab), (floors, scale(slab, .74, .74))]
    return base + [(floors, slab)]


def stage(city):
    if city["source"]["name"] != "Rookwich" or city["source"]["seed"] != 12345:
        raise ValueError("Expected Rookwich, seed 12345")
    rng = random.Random(571)
    occupied = set()
    towers = []
    for block, distance, group, lots in sites(city["parcels"]):
        steps = tiers(block, distance, group, rng)
        if not steps:
            continue
        ids = [p["bbl"] for p in lots if group.covers(Polygon(p["ring"]).representative_point())]
        if not ids or occupied.intersection(ids):
            raise ValueError(f"Missing or overlapping lots in block {block}")
        occupied.update(ids)
        floors = steps[-1][0]
        base = 0
        for end, polygon in steps:
            top = round(end * 3.55, 3)
            ring = [[round(x, 3), round(y, 3)] for x, y in list(polygon.exterior.coords)[:-1]]
            towers.append(dict(bbl=ids[0], cls="office", year=2026, floors=floors,
                               base=base, height=top, tone=0, roof=int(end == floors),
                               deco="", ring=ring))
            base = top
    roofs = Counter(b["bbl"] for b in towers if b["roof"])
    if len(occupied) != 337 or len(towers) != 191 or len(roofs) != 105 or set(roofs.values()) != {1}:
        raise ValueError("Expected 337 lots, 191 volumes and 105 towers with one roof each")
    # Match the original photo study's cleared Bell Alley lot and hidden labels.
    city["labels"] = []
    occupied.add("1000260003")
    city["buildings"] = [b for b in city["buildings"] if b["bbl"] not in occupied] + towers


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="payload.sh 12345 natural city village output")
    parser.add_argument("output", type=Path, help="new staged JSON outside the checkout")
    args = parser.parse_args()
    city = json.loads(args.source.read_bytes())
    try:
        stage(city)
    except ValueError as error:
        parser.error(str(error))
    if args.output.exists():
        parser.error("Choose a new output file")
    data = json.dumps(city, separators=(",", ":")).encode()
    digest = hashlib.sha256(data).hexdigest()
    if digest != OUTPUT_SHA256:
        parser.error(f"Unmatched fixture {digest}. Check source payload and Shapely version.")
    with args.output.open("xb") as out:
        out.write(data)
    print(f"Staged 105 office towers, {len(city['buildings'])} total volumes. SHA-256 {digest}")


if __name__ == "__main__":
    main()
