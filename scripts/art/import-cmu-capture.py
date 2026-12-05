"""Bake a CMU ASF/AMC take to a metric, Z-up Blender armature.

Run in Blender background mode with --python-exit-code 1 and --python pointing
to this file. Follow Blender's -- with --skeleton, --motion, --fps, --output
and an optional --label. Use the sample rate on the original trial listing.
Original data and terms: https://mocap.cs.cmu.edu/
"""

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector


METRES_PER_CMU_UNIT = 0.0254 / 0.45
TO_BLENDER = Matrix.Rotation(math.pi / 2, 3, "X")


def rotation(values):
    return Euler([math.radians(float(v)) for v in values], "XYZ").to_matrix()


def read_skeleton(path):
    """CMU uses XYZ joint axes, a Y-up rest pose, and root TX TY TZ RX RY RZ."""
    bones = {}
    children = {}
    section = ""
    for line in path.read_text().splitlines():
        fields = line.split()
        if not fields or fields[0].startswith("#"):
            continue
        key, *values = fields
        if key.startswith(":"):
            section = key
        elif section == ":root":
            if key == "order" and values != ["TX", "TY", "TZ", "RX", "RY", "RZ"]:
                raise ValueError("Unsupported translation/rotation order in ASF root")
            if key == "axis" and values != ["XYZ"]:
                raise ValueError("Unsupported ASF root axes")
            if key in ("position", "orientation") and any(float(v) for v in values):
                raise ValueError("Expected a zero-origin CMU skeleton")
        elif section == ":bonedata":
            if key == "name":
                current = values[0]
                bones[current] = {"channels": []}
            elif key == "direction":
                bones[current]["direction"] = Vector(tuple(map(float, values)))
            elif key == "length":
                bones[current]["length"] = float(values[0]) * METRES_PER_CMU_UNIT
            elif key == "axis":
                if values[3:] != ["XYZ"]:
                    raise ValueError(f"Unsupported ASF rotation order for {current}")
                bones[current]["axes"] = rotation(values[:3])
            elif key == "dof":
                if any(channel not in ("rx", "ry", "rz") for channel in values):
                    raise ValueError(f"Unexpected ASF channels on {current}: {values}")
                bones[current]["channels"] = values
        elif section == ":hierarchy" and key not in ("begin", "end"):
            children[key] = values
    return bones, children


def read_motion(path):
    frames = []
    degrees = False
    for line in path.read_text().splitlines():
        fields = line.split()
        if not fields or fields[0].startswith("#"):
            continue
        key, *values = fields
        if key.startswith(":"):
            degrees |= key == ":DEGREES"
        elif key.isdecimal():
            if not degrees or int(key) != len(frames) + 1:
                raise ValueError("Expected degree-valued AMC frames numbered from one")
            frames.append({})
        else:
            frames[-1][key] = list(map(float, values))
    if not frames or any("root" not in frame for frame in frames):
        raise ValueError("AMC take has missing root motion")
    return frames


def create_armature(bones, children, label):
    armature = bpy.data.armatures.new(label)
    actor = bpy.data.objects.new(label, armature)
    bpy.context.collection.objects.link(actor)
    bpy.context.view_layer.objects.active = actor
    actor.select_set(True)
    actor.show_in_front = True
    bpy.ops.object.mode_set(mode="EDIT")

    def add(name, head, parent=None):
        bone = armature.edit_bones.new(name)
        bone.head = head
        if parent is None:
            # The ASF root denotes the pelvis origin; its drawn tail has no offset in the data.
            bone.tail = head + Vector((0, 0.1, 0))
            next_head = head
        else:
            data = bones[name]
            bone.parent = parent
            bone.tail = head + TO_BLENDER @ data["direction"] * data["length"]
            next_head = bone.tail.copy()
        for child in children.get(name, []):
            add(child, next_head, bone)

    add("root", Vector((0, 0, 0)))
    bpy.ops.object.mode_set(mode="OBJECT")
    return actor


def key_capture(actor, bones, frames):
    # The source joint axes and Blender edit-bone axes differ even at rest.
    # Convert each local rotation through the two rest bases before keying it.
    rest_inverse = {
        bone.name: bone.matrix_local.to_3x3().normalized().transposed()
        for bone in actor.data.bones
    }
    axes = {name: rest_inverse[name] @ TO_BLENDER @ data["axes"] for name, data in bones.items()}
    axes["root"] = rest_inverse["root"] @ TO_BLENDER
    previous = {}
    for number, frame in enumerate(frames, 1):
        for name, values in frame.items():
            pose = actor.pose.bones[name]
            if name == "root":
                pose.location = axes[name] @ Vector(values[:3]) * METRES_PER_CMU_UNIT
                pose.keyframe_insert(data_path="location", frame=number, group=name)
                angles = values[3:]
            else:
                by_channel = dict(zip(bones[name]["channels"], values, strict=True))
                angles = [by_channel.get(axis, 0) for axis in ("rx", "ry", "rz")]
            quat = (axes[name] @ rotation(angles) @ axes[name].transposed()).to_quaternion()
            if name in previous:
                quat.make_compatible(previous[name])
            previous[name] = quat.copy()
            pose.rotation_quaternion = quat
            pose.keyframe_insert(data_path="rotation_quaternion", frame=number, group=name)


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--skeleton", required=True, type=Path)
    args.add_argument("--motion", required=True, type=Path)
    args.add_argument("--fps", required=True, type=int)
    args.add_argument("--output", required=True, type=Path)
    args.add_argument("--label")
    options = args.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if not 1 <= options.fps <= 240:
        args.error("Use a positive sample rate up to 240 fps")
    if options.output.suffix.lower() != ".blend" or options.output.exists():
        args.error("Provide an unused .blend output path")
    bones, children = read_skeleton(options.skeleton)
    frames = read_motion(options.motion)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    label = options.label or options.motion.stem
    actor = create_armature(bones, children, label)
    key_capture(actor, bones, frames)
    actor.animation_data.action.name = f"{label} | {options.fps} fps"
    actor["source_motion"] = options.motion.name
    actor["source_skeleton"] = options.skeleton.name
    actor["source"] = "https://mocap.cs.cmu.edu/"
    actor["sample_rate_hz"] = options.fps
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.render.fps = options.fps
    scene.frame_start = 1
    scene.frame_end = len(frames)
    scene.frame_set(1)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                view = area.spaces.active.region_3d
                view.view_distance = 4.5
                view.view_location = actor.pose.bones["root"].head
                view.view_perspective = "ORTHO"
    bpy.ops.wm.save_as_mainfile(filepath=str(options.output.resolve()), compress=True)


if __name__ == "__main__":
    main()
