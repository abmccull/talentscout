"""Fit exposed CC0 MakeHuman surfaces to the match rig and make a compact, offline art master.

Blender invocation and the pinned source are recorded in the footballer provenance.
Y is up in both the source OBJ and the final game buffers. The skin sections end
under the actual collar, sleeves, shorts and socks. No hidden body geometry ships.
"""
import argparse
import gzip
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SOURCE_SHA = "8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c"
JOINTS = ["pelvis", "chest", "neck", "head"]
for suffix in ["L", "R"]:
    JOINTS.extend(bone + suffix for bone in ["hip", "knee", "ankle", "shoulder", "elbow", "hand"])
SKIN, HAIR, EYE, WHITE, LIP = 2, 3, 9, 12, 13
parser = argparse.ArgumentParser()
parser.add_argument("--base", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
if hashlib.sha256(args.base.read_bytes()).hexdigest() != SOURCE_SHA:
    raise ValueError("Expected the audited CC0 base.obj")
points, groups = [], {}
group = None
for line in args.base.read_text().splitlines():
    if line.startswith("v "):
        points.append(Vector(tuple(map(float, line[2:].split()))))
    elif line.startswith("g "):
        group = []
        groups[line[2:]] = group
    elif line.startswith("f "):
        group.append([int(ref.split("/")[0]) - 1 for ref in line[2:].split()])
body = groups["body"]
skin_bvh = BVHTree.FromPolygons(points, body)
vertices, triangles = [], []


def clamp(n):
    return max(0.0, min(1.0, n))


stocking_path = Path(__file__).resolve().parents[2] / "src/components/game/observation/touchline/stockingSections.json"
stocking_sections = json.loads(stocking_path.read_text())


def fit_calf_inside_kit(pos, sign):
    # Preserve the anatomical silhouette where visible. The same interior must
    # fit every cuff height, including the low sock midway down the calf.
    if pos.y >= .496:
        return
    for a, b in zip(stocking_sections, stocking_sections[1:]):
        if pos.y <= b[0]:
            break
    t = clamp((pos.y-a[0])/(b[0]-a[0]))
    rx, rz, centre, forward = (a[i]+(b[i]-a[i])*t for i in range(1,5))
    centre *= sign
    radius = math.hypot((pos.x-centre)/rx, (pos.z-forward)/rz)
    if radius > .001:
        # Fit a shaped shin guard and calf under the close-knit fabric. Keep
        # the material edge visibly thin around the whole range of cuff heights.
        envelope = max(.96, min(.975, radius))
        coverage = 1-clamp((pos.y-.476)/.020)
        fit = 1 + (envelope/radius-1)*coverage
        pos.x = centre + (pos.x-centre)*fit
        pos.z = forward + (pos.z-forward)*fit


def marker(name):
    ids = {i for f in groups["joint-" + name] for i in f}
    return sum((points[i] for i in sorted(ids)), Vector((0, 0, 0))) / len(ids)


def add(point, zone, bone, adjacent=None, blend=0., tone=1.):
    vertices.append([*[round(n * 10000) for n in point], zone, JOINTS.index(bone),
                     JOINTS.index(adjacent or bone), round(clamp(blend) * 255),
                     round(clamp(tone) * 255)])


def bake_section(name, keep, fit, budget):
    faces = [f for f in body if all(keep(points[i]) for i in f)]
    ids = sorted({i for f in faces for i in f})
    index = {old: new for new, old in enumerate(ids)}
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([points[i] for i in ids], [], [[index[i] for i in f] for f in faces])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.calc_loop_triangles()
    dec = obj.modifiers.new("Keep profile and facial features", "DECIMATE")
    dec.ratio = min(1., budget / len(mesh.loop_triangles))
    dec.use_collapse_triangulate = True
    deps = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(deps)
    reduced = evaluated.to_mesh()
    reduced.calc_loop_triangles()
    start = len(vertices)
    for vert in reduced.vertices:
        fit(vert.co)
    for tri in reduced.loop_triangles:
        triangles.extend(start + i for i in tri.vertices)
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(mesh)


def head_position(p):
    return Vector((p.x * .106, 1.485 + (p.y - 5.82) * .106, (p.z - .51) * .106))


def head_vertex(p):
    x, y, z = abs(p.x), p.y, p.z
    lips = z > 1.39 and (x / .345) ** 2 + ((y - 6.63) / .114) ** 2 < 1
    under_brow = math.exp(-(((x-.31)/.20)**2 + ((y-7.295)/.12)**2)) * clamp(z)
    neck = clamp((6.14-y)/.47)
    tone = .98 - .17 * under_brow - .12 * neck
    pos = head_position(p)
    throat = clamp((1.538-pos.y)/.061)
    pos.z += throat*.021
    radius = math.hypot(pos.x/.054, pos.z/.052)
    if radius > 1:
        scale = 1-throat*(1-1/radius)
        pos.x *= scale
        pos.z *= scale
    add(pos, LIP if lips else SKIN, "head", "neck", neck, tone)


bake_section("Face, ears and neck", lambda p: p.y > 5.47 and abs(p.x) < 1.15, head_vertex, 2280)


def chain_fit(p, source, target):
    # Choose a segment by the planes bisecting the elbow/wrist or knee.
    # Smoothstep across each joint makes the open surface one continuous sleeve.
    def piece(i):
        d, aim = source[i+1]-source[i], target[i+1]-target[i]
        along = (p-source[i]).dot(d) / d.length_squared
        radial = p-source[i]-d*along
        return target[i] + aim*along + d.rotation_difference(aim) @ (radial * .104)
    value = piece(0)
    weights = [1.0]
    for i in range(1, len(source)-1):
        down = ((source[i]-source[i-1]).normalized() + (source[i+1]-source[i]).normalized()).normalized()
        w = clamp(.5 + (p-source[i]).dot(down) / .79)
        w = w*w*(3.-2.*w)
        value = value.lerp(piece(i), w)
        weights = [old*(1.-w) for old in weights] + [w]
    ranked = sorted(range(len(weights)), key=lambda i: -weights[i])[:2]
    return value, ranked, weights[ranked[1]] / (weights[ranked[0]] + weights[ranked[1]])


for sign, side in [(-1, "L"), (1, "R")]:
    prefix = "r-" if sign < 0 else "l-"
    for limb in ["arm", "leg"]:
        if limb == "arm":
            names = ["shoulder", "elbow", "hand", "finger-3-4"]
            targets = [(0.202, 1.441, 0), (.274, 1.185, .014), (.275, .965, .061), (.275, .805, .101)]
            bones = ["shoulder", "elbow", "hand"]
            keep = lambda p: sign*p.x > 2.12 and .80 < p.y < 4.65
            budget = 840
        else:
            names = ["upper-leg", "knee", "ankle"]
            targets = [(.105, .91, 0), (.118, .512, .015), (.123, .091, .001)]
            bones = ["hip", "knee"]
            keep = lambda p: sign*p.x > .4 and -6.05 < p.y < -.5
            budget = 365
        source = [marker(prefix + name) for name in names]
        target = [Vector((x*sign, y, z)) for x,y,z in targets]
        def endpoint(p):
            pos, ranked, w = chain_fit(p, source, target)
            if limb == "leg":
                # Leave the tibia and patella in anatomical space. The socks may
                # finish at any height from mid-calf to just below the knee.
                # Tuck only the concealed ends inside the shortest kit.
                thigh = clamp((pos.y-.737)/.050)
                calf = clamp((.327-pos.y)/.035)
                scale = 1-max(thigh*.38, calf*.25)
                centre = sign*(.106 if thigh > 0 else .124)
                pos.x = centre+(pos.x-centre)*scale
                pos.z = pos.z*scale - thigh*.004
                fit_calf_inside_kit(pos, sign)
            else:
                tuck = clamp((pos.y-1.271)/.063)
                pos.x = sign*.231+(pos.x-sign*.231)*(1-.44*tuck)
                pos.z *= 1-.44*tuck
                # Relax the tips into the palm, leaving individual digits clear.
                curl = clamp((.887-pos.y)/.073)
                pos.y += curl*curl*.016
                pos.z += curl*curl*.016
            add(pos, SKIN, bones[ranked[0]] + side, bones[ranked[1]] + side, w, .98)
        bake_section(side + limb, keep, endpoint, budget)


def surface_grid(rows, cols, vertex, reverse=False):
    start = len(vertices)
    for row in range(rows):
        for col in range(cols):
            vertex(row, col)
    for row in range(rows-1):
        for col in range(cols):
            a = start + row*cols+col
            b = start + row*cols+(col+1)%cols
            tris = [a,b,b+cols, a,b+cols,a+cols]
            if reverse:
                tris = [tris[2],tris[1],tris[0], tris[5],tris[4],tris[3]]
            triangles.extend(tris)


# Cut hair follows rays against the authored scalp. Layered bands fade down the
# nape; the front starts above the brow and sweeps toward the part on one side.
scalp_centre = Vector((0., 7.48, .52))
def hair(row, col):
    angle = col/48 * math.tau
    front = math.cos(angle)
    line = -.25 + .55 * front + .18*math.cos(2*angle) + .044*math.sin(3*angle) + .016*math.cos(9*angle)
    line += .50 * abs(math.sin(angle))**6  # Clear the ear before tapering the nape.
    elev = line + (math.pi/2 - line - .0001) * (row/11)
    direction = Vector((math.sin(angle)*math.cos(elev), math.sin(elev), front*math.cos(elev)))
    point, normal, _, _ = skin_bvh.ray_cast(scalp_centre + direction*4., -direction, 5.)
    if point is None:
        raise ValueError("Scalp ray missed")
    top = clamp((elev+.05)*1.1)
    lock = .5+.5*math.sin(18*angle+4.7*elev)
    wave = .5+.5*math.cos(5*angle-4*elev)
    offset = .053 + top*(.080 + .10*lock + .045*wave) + .065*clamp(direction.z)*top
    pos = head_position(point + direction*offset)
    add(pos, HAIR, "head", tone=.60+.36*lock*top+.04*wave)
surface_grid(12,48,hair)

# The far end of the eyeball remains inside the socket. The anterior cap carries
# the iris, with a separate sclera; the eyelid geometry cuts their visible outline.
for sign in [-1, 1]:
    centre = Vector((sign*.31, 7.284, 1.245))
    def eye(row, col):
        angle, phi = col/20*math.tau, (row+.001)/9.002*math.pi
        axis = Vector((math.sin(phi)*math.sin(angle), math.sin(phi)*math.cos(angle), math.cos(phi)))
        pos = centre + Vector((axis.x*.148, axis.y*.147, axis.z*.151))
        add(head_position(pos), EYE if row <= 1 else WHITE, "head", tone=.62 if row == 0 else .95)
    surface_grid(10, 20, eye)
    # Thin tapered brows are arced along the forehead, attached to its surface.
    for i in range(11):
        t = i/10
        x, y = sign*(.12+.414*t), 7.465+.047*math.sin(math.pi*t)-.04*t
        point, _, _, _ = skin_bvh.ray_cast(Vector((x,y,3)),Vector((0,0,-1)),4)
        if point is None:
            raise ValueError("Brow ray missed")
        for edge in [-1,1]:
            corner = point + Vector((0, edge*(.006+.020*math.sin(t*math.pi)), .009))
            add(head_position(corner), HAIR, "head", tone=.67)
        if i:
            j=len(vertices)-4
            triangles.extend([j,j+2,j+1,j+1,j+2,j+3] if sign>0 else [j,j+1,j+2,j+1,j+3,j+2])

with args.output.open("wb") as raw:
    with gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0, compresslevel=9) as out:
        out.write(json.dumps({"version":1,"vertices":vertices,"indices":triangles},separators=(",",":")).encode())
print(f"Fitted {len(vertices)} vertices, {len(triangles)//3} triangles to the touchline skeleton")
