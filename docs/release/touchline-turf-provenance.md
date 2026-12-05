# Natural playing surface

Charlotte Baglioni created *Grass Ground* for Poly Haven. Poly Haven distributes the downloadable asset under CC0 1.0. The project uses its diffuse map on natural-grass pitches. [Asset record](https://polyhaven.com/a/grass_ground) · [Poly Haven license](https://polyhaven.com/license)

The source was the 1K JPEG. Its SHA-256 is `a79cc5ed65af0f80261b39a383b64a8c5272c5144d724deb43dbc29f0e4cd19b`. The supplier's MD5 is `299047258586c762735b7284d3c662c3`. The photographed tile covers 2.51 metres of ground. [Source file](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grass_ground/grass_ground_diff_1k.jpg) · [Asset dimensions](https://api.polyhaven.com/info/grass_ground)

Run `python scripts/art/prepare-touchline-turf.py grass_ground_diff_1k.jpg public/images/backgrounds/touchline-grass.webp` with Pillow 12.2.0 to reproduce the 768-pixel graded tile. The installer includes the WebP locally.

## Trees and hedges

Rico Cilliers created *Tree Small 02* and its leaf textures for Poly Haven. The downloadable model and materials use CC0 1.0. The game ships a local atlas made from three orthographic renders of the model. [Tree model](https://polyhaven.com/a/tree_small_02) · [Poly Haven license](https://polyhaven.com/license)

Download the 1K glTF and its `include` files, plus the separate 1K JPEG leaf alpha. The supplier exposes a per-file MD5 in its [file map](https://api.polyhaven.com/files/tree_small_02). The glTF SHA-256 is `3062a709614c05b80fdc1e56583998bc3cb1027b0d52f956c8ecfb882ff8ca6d`, the geometry binary SHA-256 is `8da6c3c389ad8748286d1b7488cd827f75ebdad9d8f59ef7dfb0916df5edc634`, and the leaf-mask SHA-256 is `66d49e18d043c483d0f4a8638f379ec164e30a61e9c10e60384e72815ca0bb40`.

Render with Blender 5.2.5 LTS and pack the portraits with Pillow 12.2.0.

```text
blender -b -t 4 -P scripts/art/bake-touchline-broadleaf.py -- tree_small_02_1k.gltf tree_small_02_leaves_alpha_1k.jpg renders
python scripts/art/pack-touchline-broadleaf.py renders public/images/backgrounds/touchline-broadleaf.webp
```
