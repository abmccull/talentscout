# Touchline observation assets

The footballer's geometry, bind pose, plain match kit and shoulder-check animation are original Talent Scout assets. Programmers used AI assistance to write the mesh generator. The character's game animation combines six football captures from Anderson Rohr with two locomotion captures from the Carnegie Mellon Graphics Lab. The rights to these performances follow their creators' terms.

The master geometry and bind pose live in `src/components/game/observation/touchline/footballerMesh.mjs`. The GLB uses a single skinned mesh, 16 joints and 3,796 triangles. The mesh stores vertex colours and kit zones, and the game supplies build, haircut, kit number and team colours at runtime. The animation tracks use metres, Y up, positive Z forward and positive X toward the player's right.

## Capture credits and terms

Anderson Rohr's *Free mocap pack 05: Soccer* permits commercial game use, makes attribution optional, and prohibits standalone redistribution, resale and repackaging of the pack. The original ZIP is held in the private art workspace. Its SHA-256 is `1a26159823911a0b509cee8b82e1f9916714dcf0dc71e90139ece7fc99792c44`. The motion bake uses selected excerpts from the Rokoko Default version at 60 fps. [Creator's terms and take list](https://andersonrohr.gumroad.com/l/mocap_pack5)

The walking and running data came from the CMU Graphics Lab Motion Capture Database, created with funding from NSF EIA-0196217. The lab permits inclusion in commercial products and prohibits direct resale of its motion data, including conversions. The source material is subject 16, trials 15 and 45, sampled at 120 fps. [Database terms](https://mocap.cs.cmu.edu/) · [Subject 16 takes](https://mocap.cs.cmu.edu/search.php?subjectnumber=16)

| Game clip | Source take | Native frame window | Contact or support |
| --- | --- | --- | --- |
| pass | Side Foot Kick | 52–118 | Right boot at 83 |
| shoot | Power Kick | 118–194 | Left boot at 155 |
| dribble | Dribble 03 | 114–150 | Right boot at 134 |
| defend | Defending 01 | 260–312 | Right boot at 287 |
| dive | Goalkeeper Save 01 | 288–348 | High reach with left hand at 316 |
| catch | Goalkeeper Save 03 | 390–464 | Low reach with right hand at 433 |
| jog | CMU 16_45 run | 14–99 | Right strike at 14, left at 57 |
| walk | CMU 16_15 walk | 133–271 | Left strike at 133, right at 200 |

Contact frames are estimates from the captured limb trajectories. The game supplies the ball. The built asset contains short excerpts mapped to the game character, with completed gait loops and the studio's horizontal travel removed.

## Rebuild

From the repository root, run `node scripts/build-touchline-footballer.mjs`. This consumes the character-specific bake in `scripts/art/touchline-motion-library.json.gz`. A normal game build does not require original recordings or Blender. The exporter checks for every clip and joint track.

To regenerate the motion data from private sources, use Blender 5.2.5 LTS and Node on the PATH. Substitute local paths for the inputs and destinations below. Each CMU Blender conversion takes the original `16.asf` plus one `.amc` recording.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/import-cmu-capture.py -- --skeleton "/private/16.asf" --motion "/private/16_45.amc" --fps 120 --label "CMU 16.45 run" --output "/private/locomotion/CMU-16-45-run.blend"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/import-cmu-capture.py -- --skeleton "/private/16.asf" --motion "/private/16_15.amc" --fps 120 --label "CMU 16.15 walk" --output "/private/locomotion/CMU-16-15-walk.blend"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/retarget-touchline-motion.py -- --soccer "/private/mocap/Rokoko_Default" --locomotion "/private/locomotion" --output scripts/art/touchline-motion-library.json.gz
node scripts/build-touchline-footballer.mjs
```

The ball and venues are also built from project source. Their geometry, markings, surfaces, spectators, shelters and landmarks live beside the rig in `src/components/game/observation/touchline/`. The recorded ground dimensions and site recipe determine the rendered model. All scenery is generated locally. The concept still served as an art reference and is outside the shipping asset set.

The SHA-256 in `docs/asset-provenance.json` binds the shipped GLB to its source. Run `npm run test:asset-provenance` after changing any model. The structural test in `tests/invariants/touchlineAssets.test.ts` loads the production GLB, checks the joints, material zones and vertex dimensions, and exercises the fallback and venue geometry.
