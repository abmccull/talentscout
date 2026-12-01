"""Bake the artist's moving-strike correction on top of the retargeted side-foot take.

The controls use game-local axes (X to the player's right, Y up, Z forward).
Six landmarks run from the approaching stride to the first recovery step.
The runtime retimes these controls to each recorded support and contact.
"""
import json
from math import radians
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "src/components/game/observation/touchline/strikeCorrection.json"
# Right boot strikes. Left arm and hip accept the load, then the right knee
# overtakes the ball and the arms exchange on the first recovery step.
KEYS = {
    "pelvis": [(0, 0, 0), (4, -5, -5), (6, -11, -9), (2, 6, -7), (3, 13, 4), (0, 0, 0)],
    "chest": [(0, 0, 0), (3, 8, 3), (5, 19, 4), (6, -3, 4), (7, -17, -4), (0, 0, 0)],
    "shoulderL": [(0, 0, 0), (-10, 2, -17), (-22, 5, -35), (-18, 1, -39), (2, -6, -20), (0, 0, 0)],
    "shoulderR": [(0, 0, 0), (11, -1, 9), (21, -3, 16), (8, 4, 16), (-17, 8, 20), (0, 0, 0)],
    "elbowL": [(0, 0, 0), (-12, 0, 0), (-24, 0, 0), (-14, 0, 0), (-10, 0, 0), (0, 0, 0)],
    "elbowR": [(0, 0, 0), (-11, 0, 0), (-17, 0, 0), (-13, 0, 0), (-24, 0, 0), (0, 0, 0)],
    "hipR": [(0, 0, 0), (7, -4, 1), (22, -7, 3), (0, 9, 1), (-26, 11, -1), (0, 0, 0)],
    "kneeR": [(0, 0, 0), (12, 0, 0), (32, 0, 0), (0, 0, 0), (9, 0, 0), (0, 0, 0)],
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
# Fit a smooth cubic between keys using Blender's animation curves and bake
# a small set of absolute-time quaternion offsets. No source mocap is copied.
controls = {}
for name, poses in KEYS.items():
    obj = bpy.data.objects.new(name, None)
    scene.collection.objects.link(obj)
    for i, degrees in enumerate(poses):
        obj.rotation_euler = tuple(radians(v) for v in degrees)
        obj.keyframe_insert(data_path="rotation_euler", frame=8*i)
    controls[name] = obj

samples = {name: [] for name in KEYS}
for frame in range(0, 41, 2):
    scene.frame_set(frame)
    for name, obj in controls.items():
        q = obj.rotation_euler.to_quaternion().normalized()
        samples[name].extend(round(v * 32767) for v in (q.x, q.y, q.z, q.w))
OUTPUT.write_text(json.dumps(samples, separators=(",", ":")) + "\n", encoding="utf8")
