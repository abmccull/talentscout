# Steam store art provenance

Original artwork generated August 4, 2026. Store capsules recomposed November 28, 2026.

This evidence covers the TalentScout Early Access Steam capsule, hero, library, logo, and rendered-game screenshot set. The superseded unbranded `steam-capsule.png` and `steam-hero.png` placeholders were removed so they cannot be selected for a public store slot.

## Generation process

Two source masters were generated with OpenAI's built-in image-generation tool, then resized and composed with project-authored SVG typography by `scripts/generate-steam-store-art.mjs` using Sharp 0.35.3. The four store capsules use the title alone. Their generator crops the reviewed hero and the title layer from the reviewed transparent logo. Running `node scripts/generate-steam-store-art.mjs` rebuilds all four from checked-in files.

The normalized wide-master prompt intent was: a cinematic, premium football scouting scene viewed from the touchline in rain at night; an anonymous scout in silhouette with a notebook; floodlit fictional stadium, restrained emerald accents, realistic editorial key art, wide crop-safe composition, no words, logos, real clubs, sponsors, famous people, or recognizable trademarks.

The normalized portrait-master prompt intent was: a cinematic portrait-format football scouting scene with an anonymous scout and notebook above a rain-soaked fictional pitch; premium realistic editorial key art, strong negative space for project typography, restrained emerald accents, no words, logos, real clubs, sponsors, famous people, or recognizable trademarks.

The source prompts above are normalized records of the generation intent. Final text and geometry are deterministic project-authored overlays in the checked-in generator.

## Source master hashes

| Master | SHA-256 |
| --- | --- |
| Wide source master | `ad833fdbcc9a818b79cf3640f76a9523f08b72fda5d725224d2d2a656c88464f` |
| Portrait source master | `c80b36440e09917e8085804a9628eda17d18de3c0c6a7284de26bf69c64d5735` |

## Final output hashes

| Asset | Dimensions | SHA-256 |
| --- | --- | --- |
| `steam-vertical-capsule.png` | 748x896 | `d434cf7f0a2239abcf3081f2a7cd3f9c7e7d897562188f59dd84445c5ffc25ff` |
| `steam-header-capsule.png` | 920x430 | `a4b65634354864755a97412b283206ead4254e84179c41b709404bed2c60b7df` |
| `steam-library-capsule-v2.png` | 600x900 | `bbde5295b7f6d699147047c01b402947d74242211d0929a6f334657a381a4dbd` |
| `steam-library-hero.png` | 3840x1240 | `725640c40a097befd5c20f590b82ca322c27a1d01979a935d0243f3a6fb7ec81` |
| `steam-logo-transparent.png` | 1280x720 RGBA | `03ccb8565872b501f74ee10e8d4829d9bf36a9b9753955f0d25038d98dde1791` |
| `steam-main-capsule.png` | 1232x706 | `b71dbfc5b3b014c09ea37cbe4bb05ed02c933d00b9ac3aea616c144ce0a9066d` |
| `steam-page-background.png` | 1438x810 | `05ea5db649485bf75b94027903000131534afd6b326d812af832682be92c6684` |
| `steam-small-capsule.png` | 462x174 | `225bcd37415e6c3f62e13394668402560c8950787ccca3da244f331281fe1cff` |
| `steam-store-hero-v2.png` | 3840x1240 | `7b7f78cc0d2d4e0303a588a6a1aa45c2fe3a3c376aac0beeb9c09e4486ec8347` |

## Review record

- The people and venue are fictional and non-identifiable.
- No real club crest, sponsor mark, player likeness, third-party character, or visible trademark was found in the final outputs.
- The project title and subtitle overlays are project-authored.
- The transparent logo is generated entirely by project-authored SVG markup.
- Rendered screenshots are project-authored game UI and fictional simulation data; their exact paths and dimensions are enforced by `scripts/validate-steam-store-assets.mjs`.

Evidence class: generator record, cryptographic inventory, and project visual review. This is not an independent legal opinion.
