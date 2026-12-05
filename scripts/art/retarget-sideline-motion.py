"""Bake four inspected, private Rokoko takes to the game's touchline character.

Blender frame numbers are inclusive at 60 Hz. Each --window argument specifies
one excerpt selected in the source take (watch/applaud/film/point).
"""
import argparse
import json
import hashlib
import importlib
from math import atan2
from pathlib import Path
import sys

from mathutils import Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
rig = importlib.import_module("retarget-touchline-motion")


def unpack_rotation(packed):
    x, y, z, w = (component / 32767 for component in packed)
    return Quaternion((w, x, y, z)).normalized()


def pack_rotation(rotation):
    rotation.normalize()
    return [round(component * 32767) for component in (rotation.x, rotation.y, rotation.z, rotation.w)]


def pose_at(clip, joints, key):
    bind = {joint: Vector((x, y, z)) for joint, _, x, y, z in joints}
    rotations, points = {}, {}
    for joint, parent, *_ in joints:
        local = unpack_rotation(clip["rotations"][joint][key*4:key*4+4])
        rotations[joint] = rotations[parent] @ local if parent else local
        points[joint] = points[parent] + rotations[parent] @ (bind[joint] - bind[parent]) if parent else bind[joint]
    return rotations, points


def fit_claps(clip, joints):
    # Two measured palm closures in the source capture. Different arm lengths
    # and palm widths on this rig require a small reach adjustment at each beat.
    contacts = (148, 168)
    first = clip["extras"]["sourceFrames"][0]
    for key, time in enumerate(clip["times"]):
        nearest = min(abs(first + time * 60 - contact) for contact in contacts)
        weight = max(0, 1 - nearest / 10)
        weight = weight * weight * (3 - 2 * weight)
        if weight <= 0:
            continue
        rotation, point = pose_at(clip, joints, key)
        # Inside edges of the bare hands, 45 mm below the wrist on this mesh.
        palms = [point["hand" + side] + rotation["hand" + side] @ Vector((x, -0.045, 0.02655))
                 for side, x in (("L", 0.04465), ("R", -0.04465))]
        apart = palms[1] - palms[0]
        if apart.length <= 0.005:
            continue
        # Keep 5 mm between the sampled vertices to account for the rest of
        # the palm surface, and bound the correction per arm to six centimetres.
        shift = apart.normalized() * min(0.060, (apart.length - 0.005) / 2) * weight
        for side, offset in (("L", shift), ("R", -shift)):
            s, e, w = "shoulder" + side, "elbow" + side, "hand" + side
            upper, lower = point[e] - point[s], point[w] - point[e]
            target = (point[w] + offset) - point[s]
            direction = target.normalized()
            distance = min(target.length, upper.length + lower.length - 0.00001)
            bend = (upper - direction * upper.dot(direction)).normalized()
            along = (upper.length_squared + distance**2 - lower.length_squared) / (2 * distance)
            aim = along * direction + (max(0, upper.length_squared - along**2)**0.5) * bend
            shoulder_turn = upper.rotation_difference(aim)
            upper_rot = shoulder_turn @ rotation[s]
            forearm = shoulder_turn @ lower
            lower_rot = forearm.rotation_difference(distance * direction - aim) @ shoulder_turn @ rotation[e]
            # Leave the captured wrist orientation intact as the elbow folds.
            for name, fitted in [(s, rotation["chest"].inverted() @ upper_rot),
                                 (e, upper_rot.inverted() @ lower_rot), (w, lower_rot.inverted() @ rotation[w])]:
                source = unpack_rotation(clip["rotations"][name][key*4:key*4+4])
                if fitted.dot(source) < 0:
                    fitted.negate()
                clip["rotations"][name][key*4:key*4+4] = pack_rotation(fitted)
    clip["extras"]["palmContactFrames"] = list(contacts)


def stand_camera_operator(film, watch):
    # Keep the actual seated operator's eyeline, arm and shoulder performance,
    # transferring it to the standing take's lower body and ground contact.
    lower = ["pelvis", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR"]
    position, rotations = [], {key: [] for key in [*lower, "chest"]}
    def at(clip, joint, frame):
        return unpack_rotation(clip["rotations"][joint][frame*4:frame*4+4])
    for i in range(len(film["times"])):
        fraction = i / (len(film["times"]) - 1) * (len(watch["times"]) - 1)
        a = int(fraction)
        b = min(a + 1, len(watch["times"]) - 1)
        t = fraction - a
        bases = {joint: at(watch, joint, a).slerp(at(watch, joint, b), t) for joint in lower}
        bases["chest"] = bases["pelvis"].inverted() @ at(film, "pelvis", i) @ at(film, "chest", i)
        for joint, rotation in bases.items():
            previous = rotations[joint][-4:]
            if previous and rotation.dot(unpack_rotation(previous)) < 0:
                rotation.negate()
            rotations[joint].extend(pack_rotation(rotation))
        for j in range(3):
            start, end = watch["translation"][a*3+j], watch["translation"][b*3+j]
            position.append(round(start + (end-start) * t))
    film["rotations"].update(rotations)
    film["translation"] = position
    film["extras"]["standingBase"] = watch["extras"]["sourceTake"]


parser = argparse.ArgumentParser()
parser.add_argument("--crowd", type=Path, required=True, help="Private Pack 04 Rokoko Default folder")
parser.add_argument("--talk", type=Path, required=True, help="Private Pack 03 Rokoko Default folder")
for alias in ("watch", "applaud", "film", "point"):
    parser.add_argument("--" + alias, type=int, nargs=2, metavar=("FIRST", "LAST"), required=True)
parser.add_argument("--phone-grip", choices=("left", "right", "both"), default="both")
parser.add_argument("--seat-output", type=Path, help="Optional seven-joint seated base for the existing dressed rig")
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
joints = rig.load_joints()
clips = []
for name, source, filename in [
    ("watch", args.talk, "01_Standing_Looking_Around.fbx"),
    ("applaud", args.crowd, "15_Clap_Twice_Hand_Up.fbx"),
    ("film", args.crowd, "13_Sitting_Phone_Video.fbx"),
    ("point", args.talk, "04_Stand_Point_And_Walk.fbx"),
]:
    first, last = getattr(args, name)
    if first < 0 or last <= first:
        parser.error("Expected a positive excerpt length for " + name)
    path = source / filename
    clip = rig.bake(name, path, first, last, first, None, joints, loop=(name == "watch"))
    end_of_take = next(ob.animation_data.action.frame_range[1] for ob in rig.bpy.context.scene.objects
                       if ob.type == "ARMATURE" and ob.animation_data and ob.animation_data.action)
    if last > end_of_take + 1:
        raise ValueError(f"{filename} ends at {end_of_take}, before requested frame {last}")
    clip["extras"] = {
        "sourceTake": filename, "sourceFrames": [first, last], "sourceFps": 60,
        "sourceSHA256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
    if name == "applaud":
        fit_claps(clip, joints)
    if name == "film":
        if args.seat_output:
            # Keep the actual seated base before transferring the phone performance to standing feet.
            lower = ("pelvis", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR")
            seat = {**clip["extras"], "sourceFrame": first, "rotations": {
                joint: [round(q / 32767, 6) for q in clip["rotations"][joint][:4]] for joint in lower
            }}
            args.seat_output.write_text(json.dumps(seat, indent=2) + "\n", encoding="utf-8")
        stand_camera_operator(clip, clips[0])
        clip["extras"]["phoneGrip"] = args.phone_grip
    if name == "point":
        # Align a stationary coach to the runner while the feet stay planted.
        key = round((len(clip["times"]) - 1) * 0.57)
        _, points = pose_at(clip, joints, key)
        direction = points["handL"] - points["shoulderL"]
        clip["extras"]["pointBearing"] = round(atan2(direction.x, direction.z), 4)
    clips.append(clip)
rig.write_library(clips, args.output)
