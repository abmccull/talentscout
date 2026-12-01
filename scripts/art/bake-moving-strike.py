"""Bake the artist's moving-strike correction on top of the retargeted side-foot take.

The controls use game-local axes (X to the player's right, Y up, Z forward).
Six landmarks run from the approaching stride to the first recovery step.
The runtime retimes these controls to each recorded support and contact.
"""
import json
import sys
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

if "--open-body" in sys.argv or "--turning-step" in sys.argv:
    # A moving instep/inside-foot pass. Counter-rotate the shoulders as the
    # penultimate step checks, lift the striking heel behind the knee, then
    # open the opposite arm and carry the striking hip into the recovery.
    OUTPUT = OUTPUT.with_name("movingPassCorrection.json")
    KEYS = {
        "pelvis": [(0,0,0), (2,-4,-4), (5,-10,-10), (1,6,-8), (2,13,3), (0,0,0)],
        "chest": [(0,0,0), (-3,8,4), (-4,16,9), (3,-5,8), (8,-19,-3), (0,0,0)],
        "shoulderL": [(0,0,0), (-13,1,-16), (-32,5,-46), (-17,4,-52), (13,-5,-26), (0,0,0)],
        "shoulderR": [(0,0,0), (12,-4,12), (28,-7,22), (10,6,19), (-24,7,29), (0,0,0)],
        "elbowL": [(0,0,0), (-6,0,0), (-17,0,0), (-8,0,0), (-17,0,0), (0,0,0)],
        "elbowR": [(0,0,0), (-16,0,0), (-27,0,0), (-15,0,0), (-29,0,0), (0,0,0)],
        "hipR": [(0,0,0), (8,-2,5), (28,-7,10), (-2,8,4), (-34,12,0), (0,0,0)],
        "kneeR": [(0,0,0), (17,0,0), (46,0,0), (3,0,0), (11,0,0), (0,0,0)],
    }

if "--turning-step" in sys.argv:
    # Lead the leg exchange with the support-side arm. Carry the chest round
    # before impact while the opposite shoulder holds the body over the plant.
    OUTPUT = OUTPUT.with_name("turningStepCorrection.json")
    KEYS.update({
        "chest": [(0,0,0), (-3,7,5), (-4,10,10), (3,-8,8), (8,-19,-3), (0,0,0)],
        "shoulderL": [(0,0,0), (-15,1,-19), (-30,5,-51), (-12,4,-56), (15,-5,-23), (0,0,0)],
        "shoulderR": [(0,0,0), (15,-4,13), (34,-7,23), (5,6,20), (-24,7,29), (0,0,0)],
        "elbowL": [(0,0,0), (-6,0,0), (-12,0,0), (-6,0,0), (-19,0,0), (0,0,0)],
    })

header = "--glancing-header" in sys.argv
if header:
    # From the last adjustment step, spread the arms to balance the lift,
    # brace over the support hip and nod through the outlet before landing.
    OUTPUT = OUTPUT.with_name("glancingHeader.json")
    KEYS = {
        "chest": [(0,0,0), (2,-2,0), (-5,-8,-3), (2,3,-1), (8,12,3), (0,0,0)],
        "neck": [(0,0,0), (-2,-1,0), (-5,-5,1), (1,1,0), (6,7,0), (0,0,0)],
        # Absolute limb poses. The near forearm lifts for balance as the
        # far arm sweeps behind, then they exchange on the landing step.
        "shoulderL": [(0,0,0), (12,0,-14), (-29,3,-34), (-16,3,-38), (16,1,-21), (0,0,0)],
        "shoulderR": [(0,0,0), (23,2,14), (11,-2,30), (30,-7,32), (-19,-1,18), (0,0,0)],
        "elbowL": [(0,0,0), (-44,0,0), (-76,0,0), (-65,0,0), (-43,0,0), (0,0,0)],
        "elbowR": [(0,0,0), (-33,0,0), (-58,0,0), (-36,0,0), (-55,0,0), (0,0,0)],
        # Left leg pushes, right knee lifts. Mirror from the recorded
        # support side independently of which side of the brow redirects.
        "hipL": [(0,0,0), (-22,0,-3), (-12,0,-3), (-6,0,-3), (-22,0,-3), (0,0,0)],
        "kneeL": [(0,0,0), (44,0,0), (19,0,0), (33,0,0), (31,0,0), (0,0,0)],
        "ankleL": [(0,0,0), (-20,0,0), (3,0,0), (9,0,0), (-7,0,0), (0,0,0)],
        "hipR": [(0,0,0), (-18,0,4), (-32,0,4), (-29,0,4), (-18,0,4), (0,0,0)],
        "kneeR": [(0,0,0), (33,0,0), (54,0,0), (61,0,0), (39,0,0), (0,0,0)],
        "ankleR": [(0,0,0), (-11,0,0), (-13,0,0), (-7,0,0), (-14,0,0), (0,0,0)],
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
for frame in range(0, 41, 4 if header else 2):
    scene.frame_set(frame)
    for name, obj in controls.items():
        if header:
            samples[name].extend(round(v * 1000) for v in obj.rotation_euler)
        else:
            q = obj.rotation_euler.to_quaternion().normalized()
            samples[name].extend(round(v * 32767) for v in (q.x, q.y, q.z, q.w))
OUTPUT.write_text(json.dumps(samples, separators=(",", ":")) + "\n", encoding="utf8")
