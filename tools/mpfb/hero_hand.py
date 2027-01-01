"""
The hand of the hero: right hand and forearm of the MPFB2 base mesh (MakeHuman) with finger bones, in a red cloth wrap. The left hand is
the mirror image, made in the game (`src/game/client/heroHand.ts`).
Frame: wrist at the origin, fingers along -Z, back of the hand +Y, thumb on -X; metres. Bones: wrist, three for each finger and the
thumb (-Z along the bone, +X = axis of the bend), arm. Meshes: `hand` (skin, wrap to the wrist) and `arm` (wrap of the forearm).
Needs Blender with the add-on MPFB2 and the folder of a skin from the unpacked CC0 pack "makehuman_system_assets".

blender -b --python-exit-code 1 --python tools/mpfb/hero_hand.py -- <folder of the skin> <hero rig.glb> <out.glb>
"""
import json
import struct
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(ARGS) != 3 or not Path(ARGS[0]).is_dir() or not Path(ARGS[1]).is_file():
    raise SystemExit(__doc__)
SKIN, HERO, OUT = ARGS
B = "mixamorig:Right"
FINGERS = ("Index", "Middle", "Ring", "Pinky", "Thumb")
JOINTS = ["Hand"] + [f"Hand{f}{k}" for f in FINGERS for k in (1, 2, 3)] + ["ForeArm"]
ARM = len(JOINTS) - 1
# Size against the base mesh, so that the grips of the weapons stay at their places.
SCALE = 0.95
# The wrap: thickness, distance of its front edge behind the knuckles, room around the thumb, end on the hand mesh, end on the forearm.
CLOTH, KNUCKLE, THUMB, WRIST_END, ARM_END = 0.0016, 0.014, 0.0225, 0.03, 0.17
BAND = 0.021
# Picture: skin and cloth in one atlas. Boxes in pixels: x, y, width, height (y = 0 is the lower edge).
SIZE = 1024
SKIN_BOX, CLOTH_BOX = (0, 512, 600, 512), (0, 0, 1024, 508)

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)


def pixels_of(image):
    data = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)[..., :3]


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def blur(a, n):
    """Box blur, three times (about a bell curve), with the edge repeated."""
    for axis in (0, 1) * 3:
        pad = [(0, 0)] * a.ndim
        pad[axis] = (n + 1, n)
        s = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis)
        size = 2 * n + 1
        a = (np.take(s, range(size, s.shape[axis]), axis) - np.take(s, range(s.shape[axis] - size), axis)) / size
    return a


# ---------- colours: the skin of the face and the red wrap on the forearms of the hero ----------

bpy.ops.import_scene.gltf(filepath=HERO, bone_heuristic="BLENDER")
hero = next(o for o in bpy.data.objects if o.type == "MESH" and o.vertex_groups)
picture = pixels_of(next(n.image for n in hero.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE"))


def middle_color(bones, green, blue, light):
    """Median colour of the faces on the bones, whose green and blue against red are in these ranges and whose red is above `light`."""
    groups = {g.index for g in hero.vertex_groups if g.name in bones}
    on = [sum(g.weight for g in v.groups if g.group in groups) > 0.6 for v in hero.data.vertices]
    places = [np.mean([hero.data.uv_layers.active.data[i].uv for i in p.loop_indices], axis=0) % 1
              for p in hero.data.polygons if all(on[i] for i in p.vertices)]
    c = np.array([picture[int(v * picture.shape[0]), int(u * picture.shape[1])] for u, v in places])
    red = np.maximum(c[:, 0], 0.01)
    ok = (red > light) & (c[:, 1] / red > green[0]) & (c[:, 1] / red < green[1]) & (c[:, 2] / red > blue[0]) & (c[:, 2] / red < blue[1])
    return np.median(c[ok], axis=0)


TONE = middle_color({"mixamorig:Head"}, (0.45, 0.75), (0.3, 0.6), 0.45)
CLOTH_COLOR = middle_color({"mixamorig:LeftForeArm", "mixamorig:RightForeArm"}, (-1, 0.25), (-1, 0.3), 0.3)
# The texture of the hero is dark in the folds: the middle of the cloth is lighter.
CLOTH_COLOR = CLOTH_COLOR * 1.15 + 0.05
print("TONE skin", np.round(TONE, 3), "cloth", np.round(CLOTH_COLOR, 3))
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)

# ---------- the base mesh ----------

MACRO = {**TargetService.get_default_macro_info_dict(), "gender": 1.0, "age": 0.62, "muscle": 0.72, "weight": 0.5, "height": 0.5,
         "proportions": 0.6, "race": {"asian": 0.6, "caucasian": 0.4, "african": 0.0}}
body = HumanService.create_human(macro_detail_dict=MACRO)
rig = HumanService.add_builtin_rig(body, "mixamo")
TargetService.bake_targets(body)
for modifier in list(body.modifiers):
    body.modifiers.remove(modifier)


def head(name):
    return np.array(rig.matrix_world @ rig.pose.bones[B + name].head)


wrist = head("Hand")
back = -unit(head("HandMiddle1") - wrist)
up = -np.cross(head("HandIndex1") - wrist, head("HandPinky1") - wrist)
up = unit(up - back * (up @ back))
TURN = np.array([np.cross(up, back), up, back])


def place(p):
    return (np.asarray(p) - wrist) @ TURN.T * SCALE


joints = np.array([place(head(name)) for name in JOINTS])
tips = np.array([place(rig.matrix_world @ rig.pose.bones[f"{B}Hand{f}3"].tail) for f in FINGERS])

# Only the arm, then one step of subdivision: a round outline of the fingers near the camera.
groups = {g.index: g.name for g in body.vertex_groups}
near = {v.index for v in body.data.vertices if sum(g.weight for g in v.groups if groups[g.group].startswith((B + "Hand", B + "ForeArm"))) > 0.05}
skin_group = body.vertex_groups["body"].index
near = {i for i in near if any(g.group == skin_group and g.weight > 0.5 for g in body.data.vertices[i].groups)}
mesh = bmesh.new()
mesh.from_mesh(body.data)
bmesh.ops.delete(mesh, geom=[v for v in mesh.verts if v.index not in near], context="VERTS")
mesh.to_mesh(body.data)
mesh.free()
bpy.context.view_layer.objects.active = body
body.select_set(True)
body.modifiers.new("fine", "SUBSURF").levels = 1
bpy.ops.object.modifier_apply(modifier="fine")
mesh = bmesh.new()
mesh.from_mesh(body.data)
bmesh.ops.triangulate(mesh, faces=mesh.faces)
mesh.to_mesh(body.data)
mesh.free()
data = body.data
P = place([body.matrix_world @ v.co for v in data.vertices])
T = np.array([p.vertices for p in data.polygons])
layer = data.uv_layers.active.data
UV = np.array([[layer[i].uv for i in p.loop_indices] for p in data.polygons])
column = {body.vertex_groups[B + name].index: k for k, name in enumerate(JOINTS)}
W = np.zeros((len(P), len(JOINTS)))
for v in data.vertices:
    for g in v.groups:
        if g.group in column:
            W[v.index, column[g.group]] = g.weight
W = W / np.maximum(W.sum(1, keepdims=True), 1e-6)
if np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]).sum() != 0 and np.linalg.det(TURN) < 0:
    raise SystemExit("the frame of the hand is a mirror image")


def normals(p, t):
    n = np.zeros_like(p)
    each = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], each)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


N = normals(P, T)


def clip(t, f, *fields):
    """The part of the surface with f > 0. New points lie on the edges where f = 0. `fields` are per vertex (tables that grow)."""
    fields, f = [list(x) for x in fields], list(f)
    out, origin, cuts = [], [], {}

    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cuts:
            a, b = key
            k = f[a] / (f[a] - f[b])
            for x in fields:
                x.append(x[a] + (x[b] - x[a]) * k)
            f.append(0.0)
            cuts[key] = len(f) - 1
        return cuts[key]

    for i, tri in enumerate(t):
        inside = [f[v] > 0 for v in tri]
        if all(inside):
            polygon = list(tri)
        elif not any(inside):
            continue
        else:
            polygon = []
            for k in range(3):
                a, b = tri[k], tri[(k + 1) % 3]
                if f[a] > 0:
                    polygon.append(a)
                if (f[a] > 0) != (f[b] > 0):
                    polygon.append(cut(a, b))
        for k in range(1, len(polygon) - 1):
            out.append((polygon[0], polygon[k], polygon[k + 1]))
            origin.append(i)
    return np.array(out), np.array(origin), [np.array(x) for x in fields]


def segment_distance(p, a, b):
    k = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)[:, None]
    return np.linalg.norm(p - a - (b - a) * k, axis=1)


def smooth_min(a, b, r):
    k = np.clip(0.5 + 0.5 * (b - a) / r, 0, 1)
    return b + (a - b) * k - r * k * (1 - k)


# ---------- where the wrap is: f > 0 ----------

index1, pinky1, thumb1, thumb2 = (joints[JOINTS.index("Hand" + n)] for n in ("Index1", "Pinky1", "Thumb1", "Thumb2"))
slope = (pinky1[2] - index1[2]) / (pinky1[0] - index1[0])
front = P[:, 2] - (index1[2] + (P[:, 0] - index1[0]) * slope) - KNUCKLE
start = thumb1 + (thumb2 - thumb1) * 0.42
around = np.minimum(segment_distance(P, start, thumb2), segment_distance(P, thumb2, tips[4])) - THUMB
COVER = smooth_min(front, around, 0.014)

# ---------- skin: what the wrap leaves free, and a small part below its edge ----------

corner = {}
flat_uv, parent, skin_t = [], [], np.empty_like(T)
for i, tri in enumerate(T):
    for k, v in enumerate(tri):
        key = (v, *np.round(UV[i, k], 6))
        if key not in corner:
            corner[key] = len(parent)
            parent.append(v)
            flat_uv.append(UV[i, k])
        skin_t[i, k] = corner[key]
parent, flat_uv = np.array(parent), np.array(flat_uv)
skin_t, _, (skin_p, skin_n, skin_w, skin_uv) = clip(skin_t, 0.006 - COVER[parent], P[parent], N[parent], W[parent], flat_uv)
if skin_uv[np.unique(skin_t)][:, 1].max() > 0.4:
    raise SystemExit("bare skin from the forearm part of the texture: the wrap must cover the wrist")

# ---------- cloth ----------

# The cloth goes flat over the small valleys between the tendons.
soft = P.copy()
pairs = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), axis=1), axis=0)
degree = np.bincount(pairs.ravel(), minlength=len(P))[:, None]
for _ in range(8):
    total = np.zeros_like(soft)
    np.add.at(total, pairs[:, 0], soft[pairs[:, 1]])
    np.add.at(total, pairs[:, 1], soft[pairs[:, 0]])
    soft += (total / np.maximum(degree, 1) - soft) * 0.5
soft += N * np.maximum(0, ((P - soft) * N).sum(1, keepdims=True))
soft_n = normals(soft, T)
# Around the hand and the arm: angle about the axis of the arm behind the wrist and about the middle of the hand in front of it.
axis_x = np.where(P[:, 2] > 0, joints[ARM][0] * P[:, 2] / joints[ARM][2], 0)
axis_y = np.where(P[:, 2] > 0, joints[ARM][1] * P[:, 2] / joints[ARM][2], -0.002)
angle = np.arctan2(P[:, 0] - axis_x, P[:, 1] - axis_y) / (2 * np.pi) + 0.5
LENGTH = ARM_END + 0.1


def band_height(u, z):
    """Height of the wrap, 0..1: bands on top of each other, in a screw line. The step of a band looks to the fingers."""
    h = (z / BAND + u) % 1
    return np.clip(h / 0.12, 0, 1) * (1 - 0.55 * h)


shell = soft + soft_n * (CLOTH + 0.0009 * band_height(angle, P[:, 2]))[:, None]
# Thinner at the front edge, so that no thick step is there.
cloth_t, _, (cloth_p, cloth_n, cloth_w, cloth_a, cloth_skin) = clip(T, COVER, shell, soft_n, W, angle, P - N * 0.0006)
edges = np.sort(np.concatenate([cloth_t[:, [0, 1]], cloth_t[:, [1, 2]], cloth_t[:, [2, 0]]]), axis=1)
single, times = np.unique(edges, axis=0, return_counts=True)
rim = {tuple(e) for e in single[times == 1]}
ends = cloth_p[:, 2]
cloth_z = cloth_p[:, 2].copy()
# The edge of the cloth goes down to the skin.
lower, more = {}, []
p2, n2, w2, a2, z2 = ([*x] for x in (cloth_p, cloth_n, cloth_w, cloth_a, cloth_z))
for tri in cloth_t:
    for k in range(3):
        a, b = tri[k], tri[(k + 1) % 3]
        if (min(a, b), max(a, b)) in rim and max(ends[a], ends[b]) < WRIST_END:
            for v in (a, b):
                if v not in lower:
                    lower[v] = len(p2)
                    p2.append(cloth_skin[v])
                    n2.append(unit(cloth_n[v] + np.array((0, 0, -1.0))))
                    w2.append(cloth_w[v])
                    a2.append(cloth_a[v])
                    z2.append(cloth_z[v] - 0.002)
            more += [(b, a, lower[a]), (b, lower[a], lower[b])]
cloth_t = np.concatenate([cloth_t, np.array(more)])
cloth_p, cloth_n, cloth_w, cloth_a, cloth_z = (np.array(x) for x in (p2, n2, w2, a2, z2))
# A triangle over the seam of the angle gets its own points with an angle above 1.
turned, extra = {}, []
for tri in cloth_t:
    a = cloth_a[tri]
    if a.max() - a.min() > 0.5:
        for k in range(3):
            if a[k] < 0.5:
                v = tri[k]
                if v not in turned:
                    turned[v] = len(cloth_a) + len(extra)
                    extra.append(v)
                tri[k] = turned[v]
add = np.array(extra, int)
cloth_p, cloth_n, cloth_w, cloth_z = (np.concatenate([x, x[add]]) for x in (cloth_p, cloth_n, cloth_w, cloth_z))
cloth_a = np.concatenate([cloth_a, cloth_a[add] + 1])
TURNS = float(cloth_a.max()) + 0.01


def cloth_uv(a, z):
    x, y, w, h = CLOTH_BOX
    return np.stack([(x + 2 + a / TURNS * (w - 4)) / SIZE, (y + 2 + np.clip((z + 0.1) / LENGTH, 0, 1) * (h - 4)) / SIZE], 1)


hand_t, _, (hand_p, hand_n, hand_w, hand_a, hand_z) = clip(cloth_t, WRIST_END - cloth_p[:, 2], cloth_p, cloth_n, cloth_w, cloth_a, cloth_z)
arm_t, _, (arm_p, arm_n, arm_w, arm_a, arm_z) = clip(cloth_t, cloth_p[:, 2] - WRIST_END, cloth_p, cloth_n, cloth_w, cloth_a, cloth_z)
arm_t, _, (arm_p, arm_n, arm_w, arm_a, arm_z) = clip(arm_t, ARM_END - arm_p[:, 2], arm_p, arm_n, arm_w, arm_a, arm_z)

# ---------- pictures: colour, normal, roughness ----------

source = pixels_of(bpy.data.images.load(next(str(p) for p in Path(SKIN).glob("*.png") if "norm" not in p.name.lower())))
used = skin_uv[np.unique(skin_t)]
low, high = used.min(0) - 0.004, used.max(0) + 0.004
x0, y0, sw, sh = SKIN_BOX
gu, gv = np.meshgrid(low[0] + (np.arange(sw) + 0.5) / sw * (high[0] - low[0]), low[1] + (np.arange(sh) + 0.5) / sh * (high[1] - low[1]))
sx, sy = gu * source.shape[1] - 0.5, gv * source.shape[0] - 0.5
ix, iy = np.floor(sx).astype(int), np.floor(sy).astype(int)
fx, fy = (sx - ix)[..., None], (sy - iy)[..., None]
skin_rgb = (source[iy, ix] * (1 - fx) + source[iy, ix + 1] * fx) * (1 - fy) + (source[iy + 1, ix] * (1 - fx) + source[iy + 1, ix + 1] * fx) * fy
# Tone by the back of the hand and the fingers, as the eye compares them with the face.
facing = np.cross(skin_p[skin_t[:, 1]] - skin_p[skin_t[:, 0]], skin_p[skin_t[:, 2]] - skin_p[skin_t[:, 0]])
back_uv = skin_uv[skin_t[unit(facing)[:, 1] > 0.5]].mean(1)
back_rgb = source[(back_uv[:, 1] * source.shape[0]).astype(int), (back_uv[:, 0] * source.shape[1]).astype(int)]
gain = TONE / np.median(back_rgb, axis=0)
print("GAIN", np.round(gain, 3), "from", np.round(np.median(back_rgb, axis=0), 3))
skin_rgb = np.clip(skin_rgb * gain, 0, 1)
rng = np.random.default_rng(7)
gray = skin_rgb.mean(2)
fine = gray - blur(gray, 5)
pores = blur(rng.random((sh, sw)), 1)
skin_height = np.clip(fine, -0.06, 0.06) * 26 + (pores - pores.mean()) * 1.6

cx, cy, cw, ch = CLOTH_BOX
cu, cz = np.meshgrid((np.arange(cw) - 2) / (cw - 4) * TURNS, (np.arange(ch) - 2) / (ch - 4) * LENGTH - 0.1)
step = band_height(cu, cz)
h = (cz / BAND + cu) % 1
weave = np.sin(cu * 2 * np.pi * 96) * np.sin(cz / 0.0021 * 2 * np.pi)


def waves(count, seed):
    """Long soft folds along the bands, without a seam around the arm."""
    r = np.random.default_rng(seed)
    return sum(np.sin(2 * np.pi * (cu * r.integers(1, 7) + cz / r.uniform(0.006, 0.03)) + r.uniform(0, 7)) for _ in range(count)) / count


folds = waves(7, 3)
wear = waves(9, 5)
cloth_height = step * 5 + weave * 0.2 + folds * 1.1
shade = 0.9 + 0.1 * wear + 0.03 * weave + 0.1 * folds - 0.3 * np.exp(-((h / 0.06) ** 2)) - 0.12 * np.exp(-(((1 - h) / 0.05) ** 2))
color, height = np.zeros((SIZE, SIZE, 3)), np.zeros((SIZE, SIZE))
rough = np.full((SIZE, SIZE), 0.9)
color[...] = CLOTH_COLOR
color[y0:y0 + sh, x0:x0 + sw], height[y0:y0 + sh, x0:x0 + sw] = skin_rgb, skin_height
rough[y0:y0 + sh, x0:x0 + sw] = np.clip(0.56 - fine * 1.5, 0.4, 0.75)
color[cy:cy + ch, cx:cx + cw], height[cy:cy + ch, cx:cx + cw] = np.clip(CLOTH_COLOR * shade[..., None], 0, 1), cloth_height
dx, dy = np.gradient(height, axis=1), np.gradient(height, axis=0)
for box in (SKIN_BOX, CLOTH_BOX):
    dx[box[1]:box[1] + box[3], [box[0], box[0] + box[2] - 1]] = 0
    dy[[box[1], box[1] + box[3] - 1], box[0]:box[0] + box[2]] = 0
dy[y0 - 6:y0 + 1] = 0
normal = unit(np.stack([-dx, -dy, np.full_like(dx, 2.2)], 2)) * 0.5 + 0.5


def png(name, rgb):
    image = bpy.data.images.new(name, rgb.shape[1], rgb.shape[0])
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.dstack([rgb, np.ones(rgb.shape[:2])]).astype(np.float32).ravel())
    image.file_format = "PNG"
    with tempfile.TemporaryDirectory() as folder:
        image.filepath_raw = f"{folder}/{name}.png"
        image.save()
        return Path(image.filepath_raw).read_bytes()


def skin_atlas(t):
    return np.stack([(x0 + (t[:, 0] - low[0]) / (high[0] - low[0]) * sw) / SIZE, (y0 + (t[:, 1] - low[1]) / (high[1] - low[1]) * sh) / SIZE], 1)


# ---------- bones ----------

rest = [np.eye(4)]
for f in range(5):
    chain = [*joints[1 + f * 3:4 + f * 3], tips[f]]
    along = [unit(chain[k + 1] - chain[k]) for k in range(3)]
    # The finger bends in the plane of its bones at rest.
    side = unit(np.cross(along[2], along[0] if f < 4 else along[1]))
    for k in range(3):
        m = np.eye(4)
        x = unit(side - along[k] * (side @ along[k]))
        m[:3, 0], m[:3, 2], m[:3, 3] = x, -along[k], chain[k]
        m[:3, 1] = np.cross(m[:3, 2], m[:3, 0])
        rest.append(m)
    print("BONE", FINGERS[f], "axis", np.round(side, 2), "along", np.round(along[0], 2), "lengths",
          [round(float(np.linalg.norm(chain[k + 1] - chain[k])), 4) for k in range(3)])
m = np.eye(4)
m[:3, 2] = unit(joints[ARM])
m[:3, 0] = unit(np.cross((0, 1, 0), m[:3, 2]))
m[:3, 1] = np.cross(m[:3, 2], m[:3, 0])
rest.append(m)
names = ["wrist"] + [f"finger{f}-{k}" for f in range(5) for k in range(3)] + ["arm"]
parents = [None] + [0 if k == 0 else 1 + f * 3 + k - 1 for f in range(5) for k in range(3)] + [0]

# ---------- GLB ----------

blob, views, accessors = bytearray(), [], []


def view(raw):
    while len(blob) % 4:
        blob.append(0)
    views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw)})
    blob.extend(raw)
    return len(views) - 1


def accessor(a, kind, code, bounds=False):
    entry = {"bufferView": view(a.tobytes()), "componentType": code, "count": len(a), "type": kind}
    if bounds:
        entry.update(min=a.min(0).tolist(), max=a.max(0).tolist())
    accessors.append(entry)
    return len(accessors) - 1


def primitive(parts):
    """Joins (triangles, points, normals, weights, texture places) and leaves out points without a triangle."""
    t, p, n, w, uv, base = [], [], [], [], [], 0
    for tri, *fields in parts:
        keep, back_to = np.unique(tri, return_inverse=True)
        t.append(back_to.reshape(-1, 3) + base)
        for to, x in zip((p, n, w, uv), fields):
            to.append(x[keep])
        base += len(keep)
    t, p, n, w, uv = (np.concatenate(x) for x in (t, p, n, w, uv))
    order = np.argsort(-w, axis=1)[:, :4]
    best = np.take_along_axis(w, order, 1)
    best /= best.sum(1, keepdims=True)
    order[best == 0] = 0
    print("MESH", len(t), "triangles", len(p), "points")
    return {"attributes": {
        "POSITION": accessor(p.astype("<f4"), "VEC3", 5126, True), "NORMAL": accessor(unit(n).astype("<f4"), "VEC3", 5126),
        "TEXCOORD_0": accessor(np.stack([uv[:, 0], 1 - uv[:, 1]], 1).astype("<f4"), "VEC2", 5126),
        "JOINTS_0": accessor(order.astype("<u2"), "VEC4", 5123), "WEIGHTS_0": accessor(best.astype("<f4"), "VEC4", 5126),
    }, "indices": accessor(t.ravel().astype("<u4"), "SCALAR", 5125), "material": 0}


meshes = [
    {"name": "hand", "primitives": [primitive([
        (skin_t, skin_p, skin_n, skin_w, skin_atlas(skin_uv)), (hand_t, hand_p, hand_n, hand_w, cloth_uv(hand_a, hand_z))])]},
    {"name": "arm", "primitives": [primitive([(arm_t, arm_p, arm_n, arm_w, cloth_uv(arm_a, arm_z))])]},
]
nodes = []
for k, name in enumerate(names):
    local = rest[k] if parents[k] is None else np.linalg.inv(rest[parents[k]]) @ rest[k]
    nodes.append({"name": name, "matrix": local.T.ravel().tolist()})
    children = [i for i, q in enumerate(parents) if q == k]
    if children:
        nodes[k]["children"] = children
nodes += [{"name": "hand", "mesh": 0, "skin": 0}, {"name": "arm-wrap", "mesh": 1, "skin": 0}]
inverse = accessor(np.array([np.linalg.inv(m).T.ravel() for m in rest], "<f4"), "MAT4", 5126)
images = [{"bufferView": view(png(name, rgb)), "mimeType": "image/png", "name": name} for name, rgb in (
    ("color", color), ("normal", normal), ("surface", np.dstack([np.ones_like(rough), rough, np.zeros_like(rough)])))]
gltf = {
    "asset": {"version": "2.0", "generator": "tools/mpfb/hero_hand.py"}, "scene": 0,
    "scenes": [{"nodes": [0, len(names), len(names) + 1]}], "nodes": nodes, "meshes": meshes,
    "skins": [{"joints": list(range(len(names))), "inverseBindMatrices": inverse, "skeleton": 0}],
    "materials": [{"name": "hand", "normalTexture": {"index": 1}, "pbrMetallicRoughness": {
        "baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0}}],
    "textures": [{"source": k} for k in range(3)], "images": images, "accessors": accessors, "bufferViews": views,
    "buffers": [{"byteLength": len(blob)}],
}
text = json.dumps(gltf).encode()
text += b" " * (-len(text) % 4)
while len(blob) % 4:
    blob.append(0)
Path(OUT).write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text
                      + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
