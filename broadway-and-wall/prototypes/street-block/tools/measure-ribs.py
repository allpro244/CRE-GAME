"""Measure the same six Breuer ribs across a 1220x1080 pan or push.
Run with an extracted facade-motion artifact directory and pan or push.
Requires numpy and Pillow. Reports contrast in 8-bit Rec.709 luma units.
"""
import argparse
import re
from pathlib import Path

import numpy as np
from PIL import Image


def unit(v):
    return v / np.linalg.norm(v)


def centers(move, frame):
    # Sedgwick Reach 20261216, BBL 1001360002. Payload uses north and up.
    eye = np.array([-320., 165., 152.])
    front = unit(np.array([-51.784, -79.707, 88.]) - eye)
    right = unit(np.cross(front, [0, 0, 1]))
    up = np.cross(right, front)
    eye += frame * (right * 0.23 if move == 'pan' else front * 1.35)
    start = np.array([-13.5, -135.75])
    edge = np.array([-64.16, -174.]) - start
    # Front of the flanges projects ~0.93 m out from the wall.
    face = start + unit(edge)[[1, 0]] * [0.93, -0.93]
    ribs = face + np.outer([1, 4, 7, 10, 13, 16], edge / 17)
    samples = np.ones((6, 96, 3))
    samples[:, :, :2] = ribs[:, None, :]
    samples[:, :, 2] = np.linspace(139, 190, 96)
    delta = samples - eye
    focal = 610 / np.tan(np.deg2rad(36))  # 72 degree horizontal field
    scale = focal / (delta @ front)
    return 609.5 + (delta @ right) * scale, 539.5 - (delta @ up) * scale


def read_frame(path, move, frame):
    with Image.open(path) as image:
        if image.size != (1220, 1080):
            raise ValueError(f'Unexpected resolution in {path}')
        luma = np.asarray(image.convert('RGB')) @ [0.2126, 0.7152, 0.0722]
    x, y = centers(move, frame)
    # Sample a 3 pixel wide core, subtract the two adjacent strips.
    # Interpolate the same world points between frames.
    x = x[:, :, None] + np.arange(-4, 5)
    y = y[:, :, None]
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    a, b = x-i, y-j
    line = ((1-b)*((1-a)*luma[j, i]+a*luma[j, i+1])
            + b*((1-a)*luma[j+1, i]+a*luma[j+1, i+1]))
    background = line[:, :, [0, 1, 7, 8]].mean(axis=2)
    return line[:, :, 3:6].max(axis=2) - background


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('move', choices=['pan', 'push'])
    args = parser.parse_args()
    scores = []
    for side in ['control', 'candidate']:
        log = (args.directory / side / f'{args.move}.log').read_text()
        poses = re.findall(rf'^MOTION {args.move} (\d+) \(([^)]+)\) fov=([\d.]+)', log, re.M)
        if len(poses) != 13:
            raise ValueError(f'Expected 13 poses for {side}')
        eye = np.array([-320.,165.,152.])
        front = unit(np.array([-51.784,-79.707,88.])-eye)
        step = unit(np.cross(front,[0,0,1])) * 0.23 if args.move == 'pan' else front * 1.35
        for i, (index, xyz, fov) in enumerate(poses):
            expected = (eye + i * step)[[0,2,1]] * [1,1,-1]
            if int(index) != i or float(fov) != 72 or not np.allclose(np.fromstring(xyz,sep=','),expected,atol=0.001):
                raise ValueError(f'Unexpected camera at {side} frame {i}')
        data = np.stack([read_frame(args.directory / side / f'{args.move}-{i:02}.png',
                                    args.move, i) for i in range(13)])
        if np.array_equal(data[0],data[-1]):
            raise ValueError(f'Frozen motion in {side}')
        change = np.abs(np.diff(data, axis=0))
        scores.append((change.mean(), (data < 10).mean()))
        print(f'{side}: mean contrast {data.mean():.2f}, below 10 {100*(data < 10).mean():.2f}%, '
              f'mean absolute step {change.mean():.2f}, p95 step {np.percentile(change,95):.2f}')

    if scores[1][0] > scores[0][0] or scores[1][1] > scores[0][1]:
        print("::warning::Rib contrast loss or frame variation increased. Inspect the matched frames.")


if __name__ == '__main__':
    main()
