"""Bake four inspected, private Rokoko takes to the game's touchline character.

Blender frame numbers are inclusive at 60 Hz. Each --window argument specifies
one excerpt selected in the source take (watch/applaud/film/point).
"""
import argparse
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
    if name == "film":
        stand_camera_operator(clip, clips[0])
        clip["extras"]["phoneGrip"] = args.phone_grip
    if name == "point":
        # Align a stationary coach to the runner while the feet stay planted.
        key = round((len(clip["times"]) - 1) * 0.57)
        rotations = {}
        points = {}
        bind = {joint: Vector((x, y, z)) for joint, _, x, y, z in joints}
        for joint, parent, *_ in joints:
            local = unpack_rotation(clip["rotations"][joint][key*4:key*4+4])
            rotations[joint] = rotations[parent] @ local if parent else local
            points[joint] = points[parent] + rotations[parent] @ (bind[joint] - bind[parent]) if parent else bind[joint]
        direction = points["handL"] - points["shoulderL"]
        clip["extras"]["pointBearing"] = round(atan2(direction.x, direction.z), 4)
    clips.append(clip)
rig.write_library(clips, args.output)
