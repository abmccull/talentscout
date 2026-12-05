"""Bake locally acquired football captures onto the project's glTF bind pose.

Run in Blender using the command in docs/release/touchline-footballer-provenance.md.
The intermediate holds quantised local poses for this game character only.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parents[2]
UP = Vector((0, 0, 1))
# Inclusive 60 Hz source frames. Impact is the observed boot or hand event.
FOOTBALL = [
    ("pass", "08_Side_Foot_Kick.fbx", 52, 118, 83, "ankleR"),
    ("shoot", "09_Power_Kick.fbx", 118, 194, 155, "ankleL"),
    ("dribble", "03_Dribble_03.fbx", 114, 150, 134, "ankleR"),
    ("receive", "01_Dribble_01.fbx", 66, 112, 80, "ankleR"),
    ("cutTouch", "03_Dribble_03.fbx", 54, 126, 78, "ankleR"),
    ("reachingTouch", "02_Dribble_02.fbx", 148, 210, 180, "ankleL"),
    ("pressLunge", "19_Defending_02.fbx", 416, 480, 450, "ankleR"),
    ("defend", "18_Defending_01.fbx", 260, 312, 287, "ankleR"),
    ("dive", "15_Goalkeeper_Save_01.fbx", 288, 348, 316, "handL"),
    ("catch", "17_Goalkeeper_Save_03.fbx", 390, 464, 433, "handR"),
]


def mapping(cmu):
    names = dict(zip(("pelvis", "chest", "neck", "head"),
                     ("root", "thorax", "upperneck", "head") if cmu
                     else ("Hips", "Spine3", "Neck", "Head")))
    for side, prefix in (("L", "Left"), ("R", "Right")):
        parts = ("femur", "tibia", "foot", "humerus", "radius", "wrist") if cmu else (
            "Thigh", "Shin", "Foot", "Arm", "ForeArm", "Hand")
        for joint, bone in zip(("hip", "knee", "ankle", "shoulder", "elbow", "hand"), parts):
            names[joint + side] = (side.lower() if cmu else prefix) + bone
    return names


def basis(right):
    right = Vector((right.x, right.y, 0)).normalized()
    if right.length < 0.99:
        raise ValueError("Degenerate source skeleton heading")
    return Matrix((right, UP, UP.cross(right)))


def close_loop(frames):
    # Centre the two measured contact poses. Distribute the small gait
    # mismatch over the first and last ~10% with a smooth falloff.
    margin = max(2, round(len(frames) * 0.11))
    start, end = frames[0], frames[-1]
    midpoint = {name: start[name].slerp(end[name], 0.5)
                for name in start if name != "translation"}
    centre = (start["translation"] + end["translation"]) / 2
    for i in range(margin):
        weight = 1 - i / margin
        weight = weight * weight * (3 - 2 * weight)
        for row in (frames[i], frames[-1-i]):
            for key, value in midpoint.items():
                row[key] = row[key].slerp(value, weight)
            row["translation"] = row["translation"].lerp(centre, weight)


def bake(name, path, first, last, impact, contact_joint, joints, cycle_metres=None, loop=False):
    cmu = path.suffix == ".blend"
    if cmu:
        bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.render.fps = 60
        bpy.ops.import_scene.fbx(filepath=str(path), anim_offset=0, use_image_search=False)
    scene = bpy.context.scene
    fps = round(scene.render.fps / scene.render.fps_base)
    rigs = [o for o in scene.objects if o.type == "ARMATURE" and o.animation_data and o.animation_data.action]
    if len(rigs) != 1:
        raise ValueError(f"{path.name} needs a single identified performer; found {len(rigs)}")
    rig = rigs[0]
    names = mapping(cmu)
    shape = {key: Vector((x,y,z)) for key, _, x,y,z in joints}
    bone = rig.data.bones
    pose = rig.pose.bones
    world = rig.matrix_world.copy()
    def sample_point(key):
        return world @ pose[names[key]].head
    def rest_point(key):
        return world @ bone[names[key]].head_local
    def world_rotation(matrix):
        return (world @ matrix).to_quaternion().to_matrix()
    rest = basis(rest_point("hipR") - rest_point("hipL"))
    bind = {k: world_rotation(bone[v].matrix_local).transposed() for k, v in names.items()}

    # Each captured take starts facing a different studio wall. Remove that
    # heading just once so the turn of hips and shoulders during play survives.
    right = Vector((0,0,0))
    for t in range(first, min(last, first + fps // 5) + 1, 2):
        scene.frame_set(t)
        right += sample_point("hipR") - sample_point("hipL")
    axes = basis(right)
    scene.frame_set(first)
    root_start = axes @ sample_point("pelvis")
    scene.frame_set(last)
    root_end = axes @ sample_point("pelvis")

    # The marker arms lie horizontally in the source T-pose. The kit has
    # its arms at its sides. Re-aim both the upper and lower limb bind axes
    # before transferring the captured roll, which preserves supination.
    correction = {key: Quaternion() for key in names}
    for side in ("L", "R"):
        for upper, lower in (("shoulder","elbow"), ("elbow","hand"),
                              ("hip","knee"), ("knee","ankle")):
            a, b = upper + side, lower + side
            target_axis = (shape[b] - shape[a]).normalized()
            source_axis = (rest @ (rest_point(b) - rest_point(a))).normalized()
            correction[a] = target_axis.rotation_difference(source_axis)
        correction["hand"+side] = correction["elbow"+side]

    rows = []
    frames = sorted(set(range(first, last+1, max(1, fps//30))) | {first,last,impact})
    for frame in frames:
        scene.frame_set(frame)
        t = (frame-first)/(last-first)
        absolute = {}
        fk = {}
        row = {}
        for key, parent, *_coords in joints:
            source_motion = world_rotation(pose[names[key]].matrix) @ bind[key]
            absolute[key] = ((axes @ source_motion @ rest.transposed()).to_quaternion()
                             @ correction[key]).normalized()
            row[key] = absolute[parent].inverted() @ absolute[key] if parent else absolute[key]
            fk[key] = (fk[parent] + absolute[parent] @ (shape[key] - shape[parent])
                       if parent else Vector((0,0,0)))
        # The film owns the path across the pitch. Retain the player's sway,
        # balance and elevation while removing the take's overall planar drift.
        delta = axes @ sample_point("pelvis") - root_start.lerp(root_end,t)
        translation = Vector((max(-0.24,min(0.24,delta.x)), 0, max(-0.24,min(0.24,delta.z))))
        lowest = min(("ankleL", "ankleR"), key=lambda k: sample_point(k).z)
        # Match the sole elevation, including time airborne in saves and runs.
        ankle_clearance = 0.075 if not cmu else 0.085
        translation.y = sample_point(lowest).z - ankle_clearance + shape[lowest].y - fk[lowest].y
        # Prevent the ball of the boot/toe sinking through the pitch when
        # the mocap heel is up. The heel and toe offsets are from our kit mesh.
        sole_min = min((fk[key] + absolute[key] @ Vector((0,-0.083,offset))).y
                       for key in ("ankleL","ankleR") for offset in (-0.062, 0.165))
        translation.y = max(translation.y, -sole_min + 0.004)
        row["translation"] = translation
        rows.append(row)
    if cycle_metres or loop:
        close_loop(rows)

    tracks = {}
    for key, *_ in joints:
        values = []
        previous = None
        for row in rows:
            q = row[key].normalized()
            if previous and previous.dot(q) < 0:
                q.negate()
            values.extend(round(v*32767) for v in (q.x,q.y,q.z,q.w))
            previous = q
        tracks[key] = values
    translations = [round(v*10000) for row in rows for v in row["translation"]]
    extras = {"sourceFrames": [first,last], "sourceFps": fps, "contactJoint": contact_joint,
              "contactPhase": (impact-first)/(last-first), "contactFrame": impact}
    if cycle_metres:
        extras["strideCycleMetres"] = cycle_metres
    print(name, len(frames), "samples,", extras, flush=True)
    return {"name":name, "times":[round((f-first)/fps, 7) for f in frames],
            "translation":translations, "rotations":tracks, "extras":extras}


def load_joints():
    return json.loads(subprocess.check_output(
        ["node","--input-type=module","--eval",
         "import {joints} from './src/components/game/observation/touchline/footballerMesh.mjs'; console.log(JSON.stringify(joints));"],
        cwd=ROOT, text=True))


def write_library(clips, output):
    encoded = json.dumps({"version":1,"clips":clips}, separators=(",",":")).encode("utf-8")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))
    print(f"{output}: {output.stat().st_size} bytes; {hashlib.sha256(output.read_bytes()).hexdigest()}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--soccer", required=True, type=Path, help="Private Rokoko_Default folder")
    parser.add_argument("--locomotion", required=True, type=Path, help="Private directory with CMU run/walk Blender scenes")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    joints = load_joints()
    clips = [bake(name, args.soccer/path, start, end, contact, joint, joints)
             for name,path,start,end,contact,joint in FOOTBALL]
    for name, path, start, end, other_strike, stance, swing, metres, support in (
        ("jog","CMU-16-45-run.blend",14,99,57,"ankleR","ankleL",2.84443,[(0,19/85),(43/85,64/85)]),
        ("walk","CMU-16-15-walk.blend",133,271,200,"ankleL","ankleR",1.27524,[(0,87/138),(67/138,157/138)]),
    ):
        clip = bake(name, args.locomotion/path, start, end, start, stance, joints, metres)
        clip["extras"]["oppositeStrikePhase"] = (other_strike-start)/(end-start)
        clip["extras"]["stanceIntervals"] = dict(zip((stance,swing),support))
        clips.append(clip)
    write_library(clips, args.output)


if __name__ == "__main__":
    main()
