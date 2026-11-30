# Touchline observation assets

The footballer is an original, code-authored figure built in metres from manually specified cross-sections, a joint hierarchy and a plain match kit. The source and exported model are distributed under the repository LICENSE. Programmers used AI assistance to write project source. The asset incorporates no external model, scan, kit texture, likeness or animation.

The master geometry and bind pose are in `src/components/game/observation/touchline/footballerMesh.mjs`. Run `node scripts/build-touchline-footballer.mjs` to rebuild `public/models/touchline/footballer-v1.glb`. The GLB uses a single skinned mesh, sixteen joints and 3,796 triangles. It contains one shoulder-check animation for independent inspection. The game applies the recorded actions to those same joints. Materials carry shirt, shorts, skin, hair, socks, boots and trim regions. The player identity selects build, hair silhouette and resting stance. A kit number is printed at runtime.

The ball and venues are also built from project source. Their geometry, markings, surfaces, spectators, shelters and landmarks live beside the rig in `src/components/game/observation/touchline/`. The recorded ground dimensions and site recipe determine the rendered model. All scenery is generated locally. The concept still served as an art reference and is outside the shipping asset set.

The SHA-256 in `docs/asset-provenance.json` binds the shipped GLB to its source. Run `npm run test:asset-provenance` after changing any model. The structural test in `tests/invariants/touchlineAssets.test.ts` loads the production GLB, checks the joints, material zones and vertex dimensions, and exercises the fallback and venue geometry.
