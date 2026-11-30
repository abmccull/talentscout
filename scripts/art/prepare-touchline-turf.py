"""Prepare the 2.51m Poly Haven 'Grass Ground' diffuse photo for a cut football pitch."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageStat


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path, help="Original grass_ground_diff_1k.jpg")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    raw = args.source.read_bytes()
    if sha256(raw).hexdigest() != "a79cc5ed65af0f80261b39a383b64a8c5272c5144d724deb43dbc29f0e4cd19b":
        raise ValueError("Unexpected source image")
    photo = Image.open(BytesIO(raw)).convert("RGB").resize((768, 768), Image.Resampling.LANCZOS)
    red, green, blue = ImageStat.Stat(photo).mean
    centre = .25 * red + .65 * green + .1 * blue
    turf = []
    for r, g, b in photo.getdata():
        detail = .25 * r + .65 * g + .1 * b - centre
        worn = max(-9, min(9, (r - g) - (red - green)))
        turf.append(tuple(round(max(0, min(255, v))) for v in (
            86 + detail * 1.08 + worn, 123 + detail * 1.13 - worn * .42, 76 + detail * .86 - worn * .56)))
    photo.putdata(turf)
    photo.save(args.output, "WEBP", quality=84, method=6)


if __name__ == "__main__":
    main()
