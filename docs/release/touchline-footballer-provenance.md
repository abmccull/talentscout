# Touchline observation assets

Talent Scout authored the match kit, bind pose, haircut, eyes and shoulder check. The exposed skin derives from the MakeHuman community's CC0 base mesh. Programmers used AI assistance to fit the anatomy and construct the garments. The character's game animation combines ten football excerpts from Anderson Rohr with two locomotion captures from the Carnegie Mellon Graphics Lab. The rights to these performances follow their creators' terms.

The GLB uses one skinned mesh and 9,927 triangles. Sixteen joints carry the captured performance. Two half-angle kneecap joints keep the patella from collapsing in deep flexion. In game they follow the final solved leg. The standalone GLB carries the same correction in its clips. A continuous shirt pattern shares vertices across each armhole. The shorts follow each thigh at the hem and the pelvis at the waist. The runtime supplies build, haircut, kit number and team colours, with mapped pigment and material roughness across skin, fabric and boots. The animation tracks use metres, Y up, positive Z forward and positive X toward the player's right.

## Contact-timed recordings

The V3 turning pass adds a project-authored Blender correction over the licensed side-foot kick. It keys the pelvis, chest, striking thigh and knee, both upper arms and both elbows across approach, set, backswing, impact, follow-through and recovery. The recorded contact times retime those keys. Runtime mirroring puts the same action on either foot. The checked-in correction contains 21 quaternion offsets per control. Existing football and locomotion capture credits are listed below.

Rebuild the additive controls from the repository root with Blender 5.2.5 LTS.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/bake-moving-strike.py
```

The generated file is `src/components/game/observation/touchline/strikeCorrection.json`. End-effector placement uses the visible kit per recording. The solver samples the athlete's fitted forehead and fits the boot and palms to the booked venue's ball radius. It preserves thigh and shin lengths. The footballer GLB supplies the licensed performance underneath these corrections.

New recordings with performance revision 2 use a separate project-authored moving-pass correction for an undisguised pass taken at 1.8 m/s or faster. Rebuild `movingPassCorrection.json` by appending `-- --open-body` to the preceding Blender command. This version keys the opposite arm, striking heel, thigh and pelvis through the loading step and recovery. The renderer points the medial boot face or instep along the recorded release bearing and places the support sole on the pitch. Earlier recordings continue using the original baked keys.

Observation revision 3 adds a project-authored turning-step take. Rebuild `turningStepCorrection.json` with `-- --turning-step`. The chest rotates toward the pass before impact while the support-side arm remains open through the exchange of legs.

## Athlete anatomy

The source OBJ is MakeHuman's hm08 core mesh from commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`. Its SHA-256 is `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`. The source file identifies Data Collection AB, Joel Palmius and Jonas Hauquier and explicitly dedicates this asset to the public domain under CC0. [Source OBJ](https://github.com/makehumancommunity/makehuman/blob/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/3dobjs/base.obj) � [Project asset licence](https://static.makehumancommunity.org/about/license.html)

Blender extracts the face, neck, arms, hands and visible part of each leg, fits them to the existing animation joints, and simplifies them for the scouting camera. The fitted calf continues beneath the shortest sock, so changing cuff height only moves the fabric. The sock follows the calf cross section at its new height. The scalp is cut against the source head. Only the fitted, game-specific surfaces are in the art master. To repeat the fit, use the pinned OBJ and run:

```sh
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/fit-touchline-athlete.py -- --base "/art/MakeHuman/base.obj" --output scripts/art/touchline-athlete-surfaces.json.gz
node scripts/build-touchline-footballer.mjs
```

## Capture credits and terms

Anderson Rohr's *Free mocap pack 05: Soccer* permits commercial game use, makes attribution optional, and prohibits standalone redistribution, resale and repackaging of the pack. The original ZIP is held in the private art workspace. Its SHA-256 is `1a26159823911a0b509cee8b82e1f9916714dcf0dc71e90139ece7fc99792c44`. The motion bake uses selected excerpts from the Rokoko Default version at 60 fps. [Creator's terms and take list](https://andersonrohr.gumroad.com/l/mocap_pack5)

The walking and running data came from the CMU Graphics Lab Motion Capture Database, created with funding from NSF EIA-0196217. The lab permits inclusion in commercial products and prohibits direct resale of its motion data, including conversions. The source material is subject 16, trials 15 and 45, sampled at 120 fps. [Database terms](https://mocap.cs.cmu.edu/) · [Subject 16 takes](https://mocap.cs.cmu.edu/search.php?subjectnumber=16)

| Game clip | Source take | Native frame window | Contact or support |
| --- | --- | --- | --- |
| pass | Side Foot Kick | 52–118 | Right boot at 83 |
| shoot | Power Kick | 118–194 | Left boot at 155 |
| dribble | Dribble 03 | 114–150 | Right boot at 134 |
| receive | Dribble 01 | 66–112 | Right foot reaches forward at 80 and cushions inward while the left boot supports the turn |
| cutTouch | Dribble 03 | 54-126 | Right boot extends 42 cm ahead of the hips at frame 78 before the player steps across the planted left foot |
| reachingTouch | Dribble 02 | 148-210 | Left boot reaches 44 cm forward at frame 180 as the pelvis dips and the right foot holds |
| pressLunge | Defending 02 | 416-480 | Right boot reaches 55 cm forward at frame 450 as the hips turn and drop to 74 cm |
| defend | Defending 01 | 260–312 | Right boot at 287 |
| dive | Goalkeeper Save 01 | 288–348 | High reach with left hand at 316 |
| catch | Goalkeeper Save 03 | 390–464 | Low reach with right hand at 433 |
| jog | CMU 16_45 run | 14–99 | Right strike at 14, left at 57 |
| walk | CMU 16_15 walk | 133–271 | Left strike at 133, right at 200 |

Contact frames are estimates from the captured limb trajectories. The game supplies the ball. The built asset contains short excerpts mapped to the game character, with completed gait loops and the studio's horizontal travel removed.

Blender inspection found one animated armature in each of the 21 Rokoko Default soccer takes. For a reception under pressure, the film times the receiver and defender solo performances against the same arriving ball and their respective foot plants. No two-person football performance was available in this pack.

## Rebuild

From the repository root, run `node scripts/build-touchline-footballer.mjs`. This consumes the checked-in fitted surfaces and the character-specific bake in `scripts/art/touchline-motion-library.json.gz`. A normal game build does not require original recordings or Blender. The exporter checks for every clip and joint track.

To regenerate the motion data from private sources, use Blender 5.2.5 LTS and Node on the PATH. Substitute local paths for the inputs and destinations below. Each CMU Blender conversion takes the original `16.asf` plus one `.amc` recording.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/import-cmu-capture.py -- --skeleton "/private/16.asf" --motion "/private/16_45.amc" --fps 120 --label "CMU 16.45 run" --output "/private/locomotion/CMU-16-45-run.blend"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/import-cmu-capture.py -- --skeleton "/private/16.asf" --motion "/private/16_15.amc" --fps 120 --label "CMU 16.15 walk" --output "/private/locomotion/CMU-16-15-walk.blend"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/retarget-touchline-motion.py -- --soccer "/private/mocap/Rokoko_Default" --locomotion "/private/locomotion" --output scripts/art/touchline-motion-library.json.gz
node scripts/build-touchline-footballer.mjs
```

The ball and venues are also built from project source. Their geometry, markings, surfaces, spectators, shelters and landmarks live beside the rig in `src/components/game/observation/touchline/`. The recorded ground dimensions and site recipe determine the rendered model. All scenery is generated locally. The concept still served as an art reference and is outside the shipping asset set.

The SHA-256 in `docs/asset-provenance.json` binds the shipped GLB to its source. Run `npm run test:asset-provenance` after changing any model. The structural test in `tests/invariants/touchlineAssets.test.ts` loads the production GLB, checks the joints, material zones and vertex dimensions, and exercises the fallback and venue geometry.

## Glancing header

The soccer pack supplies no glancing-header take. The ordinary internal v3 header uses the existing walk and jog captures for the approach and recovery. Project-authored Blender controls add a chest load, neck turn, asymmetric arm spread, a support-leg push, knee lift and first landing step. The left and right performances mirror the same controls. During playback the recorded delivery selects the firm side of the fitted forehead and the outlet. The athlete's identity and body frame set the reachable contact height.

Regenerate the twelve control tracks with Blender from the repository root.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/bake-moving-strike.py -- --glancing-header
```

The bake writes eleven samples per joint to `src/components/game/observation/touchline/glancingHeader.json`. Each local XYZ rotation uses milliradians. The six authored keys correspond to approach, set, backswing, impact, follow-through and recovery. The runtime maps the stored contact times to those landmarks.

## Sideline spectators and staff

The sideline character wears an original hooded zip jacket, trousers and trainers. Its single skinned mesh has 2,812 triangles and uses the same 16 joints as the footballer. The four performances are excerpts from Anderson Rohr's *Talking & Interacting* and *Crowd Reactions*. Both licenses allow commercial game use with optional attribution and prohibit standalone redistribution of the packs. The original archives are kept in the private art workspace. [Pack 03 terms](https://andersonrohr.gumroad.com/l/mocap_pack3) · [Pack 04 terms](https://andersonrohr.gumroad.com/l/mocap_pack4)

| Pack | Original ZIP SHA-256 |
| --- | --- |
| 03 · Talking & Interacting | `18f9ae3344823f3f36ae4fabf2cd278d9c4381eb433df4cdfd841bef1e2bd461` |
| 04 · Crowd Reactions | `56fcdcc77ceb7d4591309fbb088f32c35f2a39aebe087344fff1282c69721786` |

| Game action | Rokoko Default take | Source frames at 60 fps | Use |
| --- | --- | --- | --- |
| Watch | 03 · Standing Looking Around | 1728–1968 | The feet stay planted while the spectator looks across the pitch. The ends blend for continuous playback. |
| Applaud | 04 · Clap Twice Hand Up | 102–190 | The arms close into two claps at source frames 148 and 168. A short shoulder and elbow adjustment brings the coat rig's palms together at each beat. |
| Film | 04 · Sitting Phone Video | 60–210 | The captured left-hand camera pan and upper body are fitted over the standing watch's legs. |
| Point | 03 · Stand Point And Walk | 181–269 | The coach extends the left arm and withdraws it before walking. The clip records the reach direction for positioning the coach. |

The runtime GLB includes each source file's digest and excerpt frame range. A normal build uses the game-specific pose library. Regeneration from private sources uses these commands from the repository root.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/art/retarget-sideline-motion.py -- --talk "/private/talking/Rokoko_Default" --crowd "/private/crowd/Rokoko_Default" --watch 1728 1968 --applaud 102 190 --film 60 210 --point 181 269 --phone-grip left --output scripts/art/sideline-motion-library.json.gz
node scripts/build-touchline-footballer.mjs --sideline
```
