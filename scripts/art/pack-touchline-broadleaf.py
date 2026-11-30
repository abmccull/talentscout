"""Pack Blender's three tree portraits and lower planted thickets into one WebP."""
import sys
from math import sin
from pathlib import Path
from PIL import Image, ImageOps

source, destination = map(Path, sys.argv[1:])
size = 384
atlas = Image.new("RGBA", (size * 3, size * 2))
trees = [Image.open(source / f"tree-{i}.png").convert("RGBA") for i in range(3)]
for i, image in enumerate(trees):
    atlas.paste(image.resize((size, size), Image.Resampling.LANCZOS), (i * size, 0))
    thicket = Image.new("RGBA", (size, size))
    for j, offset in enumerate([56, 147, -14]):
        tree = trees[(i + j) % 3]
        crown = tree.crop((28, 0, 424, 254 - j * 12))
        if j % 2:
            crown = ImageOps.mirror(crown)
        crown = crown.resize((224 + j * 13, 240 - j * 22), Image.Resampling.LANCZOS)
        thicket.alpha_composite(crown, (offset, 67 + j * 28))
    alpha = thicket.getchannel("A")
    # Bury the bottom edge in the planted bank. Preserve leaf gaps above the soil.
    alpha.putdata([round(a * max(0, min(1, (297 + 6 * sin(x * .047) - y) / 34)))
                   for y in range(size) for x in range(size) for a in [alpha.getpixel((x,y))]])
    thicket.putalpha(alpha)
    atlas.paste(thicket.crop((0, 61, size, 303)).resize((size, size), Image.Resampling.LANCZOS), (i * size, size))
atlas.save(destination, "WEBP", quality=87, method=6, alpha_quality=90)
