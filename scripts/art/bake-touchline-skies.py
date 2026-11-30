"""Bake the three local HDR panoramas to sRGB for the observation renderer.

Run from the repository root with the directory containing the Poly Haven 2K
Radiance files. Full source names and hashes are pinned below. Dependencies are
OpenCV, NumPy and Pillow. None of these are required by the game.
"""
import argparse
import hashlib
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SKIES = [
    ("daylight", "kloofendal_38d_partly_cloudy_puresky", 1.22,
     "a24bde75b46707fb51770626fad7dbd6986eb80754e4b05bc76739d4f3122cd7"),
    ("overcast", "kloofendal_overcast_puresky", 0.78,
     "312b1b04b7f10057a4f1418abc59d1166c8933cc93fc72051502edaf8d6b2fcd"),
    ("dusk", "qwantani_dusk_2_puresky", 0.15,
     "440d1b5d29c79bea0985a13777642df6829e80399602a9d5f39bc20203ae6d1b"),
]

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sources", type=Path)
parser.add_argument("--output", type=Path, default=Path("public/models/touchline/skies"))
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
for name, asset, exposure, checksum in SKIES:
    source = args.sources / (asset + "_2k.hdr")
    if hashlib.sha256(source.read_bytes()).hexdigest() != checksum:
        raise ValueError("Source file differs from the recorded photograph: " + str(source))
    rgb = cv2.imread(str(source), cv2.IMREAD_UNCHANGED)[:, :, ::-1]
    x = cv2.resize(rgb, (1536, 768), interpolation=cv2.INTER_AREA) * exposure
    mapped = np.clip(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    srgb = np.where(mapped <= 0.0031308, 12.92 * mapped, 1.055 * mapped ** (1 / 2.4) - 0.055)
    Image.fromarray(np.round(srgb * 255).astype("uint8")).save(args.output / (name + ".webp"), quality=89, method=6)
