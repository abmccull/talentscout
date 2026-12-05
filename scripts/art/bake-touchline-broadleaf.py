"""Blender -b -P this-file -- <Poly Haven 1K glTF> <leaf mask JPG> <output folder>."""
from hashlib import sha256
from math import sin, cos
from pathlib import Path
import sys

import bpy
from mathutils import Vector


model, mask, output = map(Path, sys.argv[sys.argv.index("--") + 1:])
if sha256(model.read_bytes()).hexdigest() != "3062a709614c05b80fdc1e56583998bc3cb1027b0d52f956c8ecfb882ff8ca6d":
    raise ValueError("Expected Poly Haven tree_small_02 1K glTF")
if sha256(mask.read_bytes()).hexdigest() != "66d49e18d043c483d0f4a8638f379ec164e30a61e9c10e60384e72815ca0bb40":
    raise ValueError("Expected tree_small_02 1K leaves alpha JPG")
output.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model))
tree = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
leaves = next(mat for mat in bpy.data.materials if "leaves" in mat.name.lower())
# The JPEG glTF bundle carries its cutout mask separately.
alpha = leaves.node_tree.nodes.new("ShaderNodeTexImage")
alpha.image = bpy.data.images.load(str(mask))
alpha.image.colorspace_settings.name = "Non-Color"
bsdf = next(n for n in leaves.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
leaves.node_tree.links.new(alpha.outputs["Color"], bsdf.inputs["Alpha"])
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 6
scene.cycles.use_denoising = True
scene.render.threads_mode = "FIXED"
scene.render.threads = 4
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 448
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.world = bpy.data.worlds.new("Diffuse sky")
scene.world.use_nodes = True
background = scene.world.node_tree.nodes.get("Background")
background.inputs[0].default_value = (.80, .87, 1., 1)
background.inputs[1].default_value = 1.15
corners = [tree.matrix_world @ Vector(v) for v in tree.bound_box]
lo, hi = Vector(map(min, zip(*corners))), Vector(map(max, zip(*corners)))
center = (hi + lo) * .5
camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Branch camera"))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = "ORTHO"
camera.data.ortho_scale = max(hi - lo) * 1.055
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Late afternoon", "SUN"))
scene.collection.objects.link(sun)
sun.data.energy = 2.6
sun.data.angle = .052
sun.data.color = (1, .95, .86)
sun.rotation_euler = Vector((1, .4, -1.1)).to_track_quat("-Z", "Y").to_euler()
for i, angle in enumerate([.34, 2.22, 4.71]):
    camera.location = center + Vector((sin(angle), -cos(angle), .02)) * 10
    camera.rotation_euler = (center - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(output / f"tree-{i}.png")
    bpy.ops.render.render(write_still=True)
