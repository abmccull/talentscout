"""Bake additive touchline shoulder-check controls over the licensed walk/jog takes.

Each row is reached at the given normalized part of a check. The first three
curves steer chest, neck and head toward the actual opposing shirt. The last
three clear the chin, lower the near shoulder and balance with the far arm.
"""
import json
from pathlib import Path

import bpy


def bake(name, keys):
    scene = bpy.context.scene
    controls = []
    for column in range(1, 7):
        obj = bpy.data.objects.new(f"{name}-{column}", None)
        scene.collection.objects.link(obj)
        for key in keys:
            obj.location.x = key[column]
            obj.keyframe_insert(data_path="location", index=0, frame=key[0])
        controls.append(obj)
    frames = []
    for frame in range(0, 101, 5):
        scene.frame_set(frame)
        frames.append([round(obj.location.x * 1000) for obj in controls])
    return frames


bpy.ops.wm.read_factory_settings(use_empty=True)
takes = {
    "set": bake("set", [
        (0, 0, 0, 0, 0, 0, 0), (12, .04, .16, .36, .03, .02, .02),
        (27, .29, .61, .96, .09, .09, .15), (41, .77, .86, 1, .14, .13, .35),
        (61, .83, .88, 1, .14, .14, .37), (74, .68, .74, .89, .10, .12, .30),
        (87, .30, .27, .24, .04, .06, .16), (100, 0, 0, 0, 0, 0, 0),
    ]),
    "hurried": bake("hurried", [
        (0, 0, 0, 0, 0, 0, 0), (14, .04, .18, .41, .03, .015, .02),
        (33, .33, .76, 1, .11, .08, .16), (51, .67, .87, 1, .12, .11, .29),
        (64, .60, .77, .89, .10, .09, .26), (80, .27, .30, .30, .03, .05, .13),
        (100, 0, 0, 0, 0, 0, 0),
    ]),
}
target = Path(__file__).resolve().parents[2] / "src/components/game/observation/touchline/shoulderCheck.json"
target.write_text(json.dumps(takes, separators=(",", ":")) + "\n", encoding="utf8")
