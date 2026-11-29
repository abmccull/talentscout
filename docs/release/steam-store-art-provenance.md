# Steam store art provenance

Original artwork generated August 4, 2026. Store capsules recomposed November 28, 2026.

This evidence covers the TalentScout Early Access Steam capsule, hero, library, logo, and rendered-game screenshot set. The superseded unbranded `steam-capsule.png` and `steam-hero.png` placeholders were removed so they cannot be selected for a public store slot.

## Generation process

Two source masters were generated with OpenAI's built-in image-generation tool, then resized and composed with project-authored SVG typography by `scripts/generate-steam-store-art.mjs` using Sharp 0.35.3. The four store capsules use the title alone. Their generator crops the reviewed hero and applies the project wordmark. The same reviewed wordmark, extracted losslessly from the original project logo, supplies the library capsule and transparent logo. Running `node scripts/generate-steam-store-art.mjs` rebuilds these six files without external masters.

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
| `steam-library-capsule-v2.png` | 600x900 | `53998052cf337028df754bab434474b7b4d71bba25fbcb5f8145572289b47497` |
| `steam-library-hero.png` | 3840x1240 | `725640c40a097befd5c20f590b82ca322c27a1d01979a935d0243f3a6fb7ec81` |
| `steam-logo-transparent.png` | 1280x720 RGBA | `da8034bd4e4e057c77d55e8d761e43005a88b8b67815fc07ab1f534467878b6f` |
| `steam-main-capsule.png` | 1232x706 | `b71dbfc5b3b014c09ea37cbe4bb05ed02c933d00b9ac3aea616c144ce0a9066d` |
| `steam-page-background.png` | 1438x810 | `05ea5db649485bf75b94027903000131534afd6b326d812af832682be92c6684` |
| `steam-small-capsule.png` | 462x174 | `225bcd37415e6c3f62e13394668402560c8950787ccca3da244f331281fe1cff` |
| `steam-store-hero-v2.png` | 3840x1240 | `7b7f78cc0d2d4e0303a588a6a1aa45c2fe3a3c376aac0beeb9c09e4486ec8347` |

## Review record

The eight gallery images were captured in Chromium on November 28, 2026, using the clean Youth Early Access export of commit `9a10b853152c907e99cf183183d5257f97403c4b`. The E2E bridge receipt records compiled runtime SHA-256 `707dc46f55ec709da3c5f6ef988536ad340bdb8fbb9de29f4464a27353f132b1`. The viewport was 1920 × 1080 throughout. The independent scout's visits, prospects, and rival organizations came from the seeded simulation. The report scenario adds interpreted cue cards to a field observation of the same prospect.

The observation capture shows the school touchline and selected player lens. The report capture shows the generated academy brief and recommendation options. The other six images show the scouting desk, known prospects, world map, rivals, career development and weekly planner. The gallery was visually reviewed in slot order. Individual image hashes are recorded in `docs/steam-store-assets.json`.

To recapture, run `npm run build:e2e` in the candidate checkout, set `STEAM_SCREENSHOT_DIR` to a staging directory, and run `npx playwright test e2e/visual/steam-store-screenshots.spec.ts --workers=1 --retries=0`. Review the rendered output before replacing the published gallery files and their manifest hashes.

- The people and venue are fictional and non-identifiable.
- No real club crest, sponsor mark, player likeness, third-party character, or visible trademark was found in the final outputs.
- The project title and subtitle overlays are project-authored.
- The transparent library logo contains the project wordmark alone.
- Rendered screenshots are project-authored game UI and fictional simulation data; their exact paths and dimensions are enforced by `scripts/validate-steam-store-assets.mjs`.

Evidence class: generator record, cryptographic inventory, and project visual review. This is not an independent legal opinion.
