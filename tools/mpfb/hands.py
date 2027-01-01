"""
Gives a generated person (Meshy) the forearms and hands of the MPFB2 base mesh (MakeHuman), whose fingers are clean. Clothes, face,
bones, one material and one texture stay: the seam lies inside the sleeve, the skin takes the colour of the old hands, and the fingers
rest in a relaxed curl (they follow the hand bone, as our clips have no fingers).
Needs Blender with the add-on MPFB2 and the folder of a skin from the unpacked CC0 pack "makehuman_system_assets".

blender -b --python-exit-code 1 --python tools/mpfb/hands.py -- <folder of the skin> <person rig.glb> <out.glb> [key=value ...]
  gender=1  age=0.7  muscle=0.6  weight=0.5   the person whose hands these are (0..1; gender 1 = man)
  size=1     size of the hand against that of a person of this height
  curl=1     bend of the fingers (0 = flat)
  faces=1100 triangles of one arm
  close=0    1 = close the sleeve behind the wrist, when a look into the sleeve goes through the person
"""
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(ARGS) < 3 or not Path(ARGS[0]).is_dir() or not Path(ARGS[1]).is_file():
    raise SystemExit(__doc__)
SKIN, PERSON, OUT, *rest = ARGS
OPTIONS = {"gender": 1.0, "age": 0.7, "muscle": 0.6, "weight": 0.5, "size": 1.0, "curl": 1.0, "faces": 1100.0, "close": 0.0}
for item in rest:
    key, value = item.split("=")
    if key not in OPTIONS:
        raise SystemExit(f"unknown option {key}\n{__doc__}")
    OPTIONS[key] = float(value)
B = "mixamorig:"
# Bare skin is at most so far from the axis of the forearm (metres).
BARE = 0.06
FINGERS = ("Index", "Middle", "Ring", "Pinky")
# Part of the width of the texture that the new skin gets, and its boxes there: (name, first and last part of the height).
STRIP = 0.125
BOXES = {"LeftHand": (0.0, 0.34), "RightHand": (0.34, 0.68), "LeftForeArm": (0.68, 0.84), "RightForeArm": (0.84, 1.0)}

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)


def pixels_of(image):
    data = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def sample(pixels, u, v):
    """Nearest pixel for arrays of texture coordinates."""
    h, w = pixels.shape[:2]
    return pixels[np.clip((np.asarray(v) % 1 * h).astype(int), 0, h - 1), np.clip((np.asarray(u) % 1 * w).astype(int), 0, w - 1), :3]


def middle_color(colors, areas):
    """Median colour by area: the many small faces of the fingers must not decide alone."""
    out = []
    for channel in np.asarray(colors).T:
        order = np.argsort(channel)
        sums = np.cumsum(np.asarray(areas)[order])
        out.append(channel[order][np.searchsorted(sums, sums[-1] / 2)])
    return np.array(out)


def frame(along, normal):
    """Rotation matrix with the columns: along, side, normal (made square to `along`)."""
    x = along.normalized()
    z = (normal - x * normal.dot(x)).normalized()
    return Matrix((x, z.cross(x), z)).transposed()


def weights_of(obj, test):
    """Sum of the weights of the vertex groups whose name passes the test, for each vertex."""
    groups = {g.index for g in obj.vertex_groups if test(g.name)}
    return np.array([sum(g.weight for g in v.groups if g.group in groups) for v in obj.data.vertices])


# ---------- the person ----------

bpy.ops.import_scene.gltf(filepath=PERSON, bone_heuristic="BLENDER")
people = [o for o in bpy.data.objects if o.type == "MESH" and o.vertex_groups]
if len(people) != 1 or len(people[0].data.materials) != 1:
    raise SystemExit("the person must be one mesh with one material")
person = people[0]
bones = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in [o for o in bpy.data.objects if o.type == "MESH" and o is not person]:
    bpy.data.objects.remove(o)
material = person.data.materials[0]
images = [n for n in material.node_tree.nodes if n.type == "TEX_IMAGE"]
if len(images) != 1:
    raise SystemExit("the material must have one texture (colour): the coordinates of all textures change")
texture = images[0]
person_pixels = pixels_of(texture.image)
place = np.array([person.matrix_world @ v.co for v in person.data.vertices])
# Vertices at the same place (split by the texture seams) count as one.
_, same = np.unique(np.round(place, 5), axis=0, return_inverse=True)
same = same.ravel()
uv = person.data.uv_layers.active.data
polygons = [(p.index, tuple(p.vertices), np.mean([uv[i].uv for i in p.loop_indices], axis=0)) for p in person.data.polygons]
face_color = sample(person_pixels, [p[2][0] for p in polygons], [p[2][1] for p in polygons])


def head_of(name):
    return bones.matrix_world @ bones.data.bones[B + name].head_local


def old_arm(side):
    """Faces of bare skin on the forearm and the hand, the frame of the hand, and the size of the arm at the edge of the sleeve."""
    hand = weights_of(person, lambda n: n.startswith(f"{B}{side}Hand"))
    arm = hand + weights_of(person, lambda n: n == f"{B}{side}ForeArm")
    elbow, wrist = head_of(side + "ForeArm"), head_of(side + "Hand")
    axis = wrist - elbow
    t = (place - np.array(elbow)) @ np.array(axis) / axis.length_squared
    sure = [i for i, (_, vs, _) in enumerate(polygons) if min(hand[list(vs)]) > 0.9 and min(t[list(vs)]) > 1.15]
    tone = np.median(face_color[sure], axis=0)
    # Clothes beside the hand can hang on the bone of the hand too: the walk over the faces starts at the tip of the hand.
    sure = [max(sure, key=lambda i: t[list(polygons[i][1])].mean())]

    def is_skin(i):
        c = face_color[i]
        light = c.sum() / tone.sum()
        return 0.4 < light < 1.9 and np.abs(c / c.sum() - tone / tone.sum()).max() < 0.065

    # Cloth can have the colour of skin: bare skin is near the axis of the arm.
    off = np.linalg.norm(place - np.array(elbow) - np.outer(t, np.array(axis)), axis=1)
    beside = {}
    for i, (_, vs, _) in enumerate(polygons):
        if min(arm[list(vs)]) > 0.5 and min(t[list(vs)]) > 0.35:
            for v in vs:
                beside.setdefault(same[v], []).append(i)
    found, todo = set(sure), list(sure)
    while todo:
        for v in polygons[todo.pop()][1]:
            for j in beside.get(same[v], ()):
                # Past the middle of the hand all is hand, also dark places between the fingers.
                corners = list(polygons[j][1])
                if j not in found and (min(t[corners]) > 1.2 or ((min(t[corners]) > 1 or max(off[corners]) < BARE) and is_skin(j))):
                    found.add(j)
                    todo.append(j)
    skin = np.array(sorted({v for i in found for v in polygons[i][1]}))
    ring = float(np.percentile(t[skin], 1.5))
    if ring < 0.52:
        raise SystemExit(f"{side}: the sleeve ends near the elbow or above it, the seam would be on bare skin")
    if ring > 1.1:
        raise SystemExit(f"{side}: a glove or a wrap covers the wrist, the seam would be on the hand")
    tips = place[skin[t[skin] > np.percentile(t[skin], 97)]].mean(axis=0)
    along = Vector(tips) - wrist
    # The hand is flat: the direction with the least spread is the normal of the palm.
    flat = place[skin[t[skin] > 1.1]]
    flat = flat - flat.mean(axis=0)
    x = np.array(along.normalized())
    _, _, axes = np.linalg.svd(flat - np.outer(flat @ x, x), full_matrices=False)
    edge = skin[(t[skin] >= ring) & (t[skin] < ring + 0.12)]
    bare = [i for i in found if min(t[list(polygons[i][1])]) > 1]
    return {"faces": found, "bare": bare, "elbow": elbow, "wrist": wrist,
            "along": along, "normal": Vector(axes[1]), "ring": ring, "edge": place[edge]}


old = {side: old_arm(side) for side in ("Left", "Right")}

# ---------- the base mesh ----------

MACRO = {**TargetService.get_default_macro_info_dict(), "height": 0.5, "proportions": 0.6,
         "race": {"asian": 0.6, "caucasian": 0.4, "african": 0.0}, **{k: OPTIONS[k] for k in ("gender", "age", "muscle", "weight")}}
body = HumanService.create_human(macro_detail_dict=MACRO)
rig = HumanService.add_builtin_rig(body, "mixamo")
TargetService.bake_targets(body)
for modifier in list(body.modifiers):
    if modifier.type != "ARMATURE":
        body.modifiers.remove(modifier)


def joint(name):
    return rig.matrix_world @ rig.pose.bones[B + name].head


def palm(side):
    """Direction of the hand and normal on the side of the palm."""
    along = joint(side + "HandMiddle1") - joint(side + "Hand")
    across = joint(side + "HandIndex1") - joint(side + "HandPinky1")
    return along, along.cross(across) * (1 if side == "Left" else -1)


bpy.context.view_layer.update()
for side in ("Left", "Right"):
    along, normal = palm(side)
    for k, finger in enumerate(FINGERS):
        for part, bend in ((1, 14 + 5 * k), (2, 24 + 4 * k), (3, 14 + 2 * k)):
            bone = rig.pose.bones[f"{B}{side}Hand{finger}{part}"]
            turn = Matrix.Rotation(np.radians(bend * OPTIONS["curl"]), 4, along.cross(normal).normalized())
            if part == 1:
                # Fingers at rest lie close together.
                together = (-8, 0, 8, 20)[k] * (1 if side == "Left" else -1)
                turn = turn @ Matrix.Rotation(np.radians(together), 4, normal.normalized())
            at = Matrix.Translation(bone.head)
            bone.matrix = at @ turn @ at.inverted() @ bone.matrix
            bpy.context.view_layer.update()
shape = body.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
posed = np.array([body.matrix_world @ v.co for v in shape.vertices])
skin_image = bpy.data.images.load(next(str(p) for p in Path(SKIN).glob("*.png") if "norm" not in p.name.lower()))
skin_pixels = pixels_of(skin_image)
in_body = weights_of(body, lambda n: n == "body") > 0.5
# The weights of this rig do not add up to 1, for example in the palm.
total = np.maximum(weights_of(body, lambda n: n.startswith(B)), 1e-6)
base_uv = body.data.uv_layers.active.data

# ---------- the texture: the old one a little narrower, and a strip for the skin of the hands ----------

height, width = person_pixels.shape[:2]
strip = int(width * STRIP)
atlas = np.ones_like(person_pixels)
main = width - strip
column = (np.arange(main) + 0.5) / main * width - 0.5
left = np.clip(np.floor(column).astype(int), 0, width - 1)
part = np.clip(column - left, 0, 1)[None, :, None]
atlas[:, :main] = person_pixels[:, left] * (1 - part) + person_pixels[:, np.minimum(left + 1, width - 1)] * part
for loop in uv:
    loop.uv.x = loop.uv.x % 1 * (main / width) if not 0 <= loop.uv.x <= 1 else loop.uv.x * (main / width)


def line_colors(faces, line):
    """Mean colour of the base skin at each vertex of `line`, only from inside of the faces: outside of them the texture is not skin."""
    found = {v: [] for v in line}
    for p in faces:
        corners = np.array([base_uv[i].uv for i in p.loop_indices])
        for corner, v in zip(corners, p.vertices):
            if v in found:
                found[v] += [corner + (corners.mean(axis=0) - corner) * s for s in (0.2, 0.4, 0.6)]
    return np.array([sample(skin_pixels, *np.array(found[v]).T).mean(axis=0) for v in line])


def skin_box(name, us, vs, gain, ends, fix):
    """
    Copies the box of the skin texture into its place in the strip, in the colour of the old hand. `fix` is a factor for the colour at
    the points `ends`, which fades out with the distance. Returns the map of the coordinates.
    """
    pad = 0.004
    u0, u1, v0, v1 = us.min() - pad, us.max() + pad, vs.min() - pad, vs.max() + pad
    y0, y1 = (int(b * height) for b in BOXES[name])
    gu, gv = np.meshgrid(u0 + (np.arange(strip) + 0.5) / strip * (u1 - u0), v0 + (np.arange(y1 - y0) + 0.5) / (y1 - y0) * (v1 - v0))
    box = sample(skin_pixels, gu, gv)
    near = np.stack([gu, gv], -1)[:, :, None] - ends
    far = np.sqrt((near ** 2).sum(-1))
    share = 1 / (far + 0.002) ** 3
    change = (share[..., None] * fix).sum(2) / share.sum(2)[..., None]
    fade = np.clip(1 - far.min(-1) / 0.05, 0, 1)[..., None]
    atlas[y0:y1, main:, :3] = np.clip(box * gain * (1 + (change - 1) * fade), 0, 1)
    return lambda u, v: ((main + (u - u0) / (u1 - u0) * strip) / width, (y0 + (v - v0) / (v1 - v0) * (y1 - y0)) / height)


def new_arm(side):
    o = old[side]
    hand = weights_of(body, lambda n: n.startswith(f"{B}{side}Hand")) / total
    fore = weights_of(body, lambda n: n == f"{B}{side}ForeArm") / total
    elbow, wrist = joint(side + "ForeArm"), joint(side + "Hand")
    axis = wrist - elbow
    t = (posed - np.array(elbow)) @ np.array(axis) / axis.length_squared
    along, normal = palm(side)
    # The shoulders, not the whole height: a person can wear a hat. Stylised people have hands a little larger than real ones.
    size = head_of("LeftArm").z / joint("LeftArm").z * 1.08 * OPTIONS["size"]
    target = o["normal"]
    if target.dot(normal) < 0:
        target = -target
    if target.angle(normal) > np.radians(60):
        raise SystemExit(f"{side}: the hand is turned too far from the base mesh, the side of the palm is not sure")
    turn_hand = frame(o["along"], target) @ frame(along, normal).transposed()
    turn_fore = frame(o["wrist"] - o["elbow"], target) @ frame(axis, normal).transposed()
    print("ARM", side, "ring", round(o["ring"], 2), "size", round(size, 2), "old faces", len(o["faces"]),
          "normal turns", round(np.degrees(target.angle(normal))), "deg")
    first = max(0.1, o["ring"] - 0.14)
    pivot, goal = np.array(wrist), np.array(o["wrist"])
    local = (posed - pivot) * size
    share = np.clip(hand, 0, 1)[:, None]
    # The forearm gets the thickness and the middle of the old one at the edge of the sleeve; towards the wrist it is its own.
    new_t = 1 + local @ np.array(axis.normalized()) / (o["wrist"] - o["elbow"]).length
    keep = in_body & (hand + fore > 0.5) & (new_t > first)
    if new_t[keep].min() > o["ring"] - 0.02:
        raise SystemExit(f"{side}: the new forearm is too short to reach the sleeve")
    fore_frame, old_frame = np.array(frame(axis, normal)), np.array(frame(o["wrist"] - o["elbow"], target))
    arm_space = local @ fore_frame
    edge = (o["edge"] - goal) @ old_frame
    near = keep & (np.abs(new_t - o["ring"]) < 0.1)
    fade = np.clip((1.2 - new_t) / max(0.12, 1.2 - o["ring"] - 0.05), 0, 1)
    fade = fade * fade * (3 - 2 * fade)
    for k in (1, 2):
        low, high = np.percentile(edge[:, k], (4, 96))
        mine_low, mine_high = arm_space[near, k].min(), arm_space[near, k].max()
        scale = (high - low) / (mine_high - mine_low) * 1.03
        moved = (arm_space[:, k] - (mine_low + mine_high) / 2) * scale + (low + high) / 2
        print("    ", "side" if k == 1 else "thick", "old", round(high - low, 3), "new", round(mine_high - mine_low, 3))
        arm_space[:, k] += (moved - arm_space[:, k]) * fade
    # The end inside the sleeve gets thin, so that it does not come through the cloth.
    thin = 1 - 0.35 * np.clip((o["ring"] - 0.03 - new_t) / 0.11, 0, 1)[:, None]
    middle = np.array([0, *((np.percentile(edge[:, k], 4) + np.percentile(edge[:, k], 96)) / 2 for k in (1, 2))])
    arm_space = np.where([[False, True, True]], middle + (arm_space - middle) * thin, arm_space)
    local = arm_space @ fore_frame.T
    at = goal + (local @ np.array(turn_hand).T) * share + (local @ np.array(turn_fore).T) * (1 - share)

    mesh = bmesh.new()
    layer = mesh.loops.layers.uv.new(person.data.uv_layers.active.name)
    deform = mesh.verts.layers.deform.verify()
    made = {}
    faces = [p for p in body.data.polygons if all(keep[i] for i in p.vertices)]
    # In the base texture the hand lies near the lower edge and the forearm near the upper one.
    at_hand = {p.index: np.mean([base_uv[i].uv.y for i in p.loop_indices]) < 0.5 for p in faces}
    groups = {side + "Hand": [p for p in faces if at_hand[p.index]], side + "ForeArm": [p for p in faces if not at_hand[p.index]]}
    hands = groups[side + "Hand"]
    # The back of the hand decides the colour: it is what people see, and the old hands have dark places between the fingers.
    turn = person.matrix_world.to_3x3()
    before = [i for i in o["bare"] if (turn @ person.data.polygons[i].normal).dot(-target) > 0.5]
    now = [p for p in hands if (body.matrix_world.to_3x3() @ shape.polygons[p.index].normal).dot(-normal.normalized()) > 0.5]
    tone = middle_color(face_color[before], [person.data.polygons[i].area for i in before])
    centres = np.array([np.mean([base_uv[i].uv for i in p.loop_indices], axis=0) for p in now])
    gain = tone / middle_color(sample(skin_pixels, *centres.T), [p.area for p in now])
    print("     tone", np.round(tone, 2), "gain", np.round(gain, 2))
    shared = {i for p in groups[side + "Hand"] for i in p.vertices} & {i for p in groups[side + "ForeArm"] for i in p.vertices}
    # Places of the line between hand and forearm in the two boxes of the base texture.
    ways = {name: {v: np.array(base_uv[i].uv) for p in members for i, v in zip(p.loop_indices, p.vertices) if v in shared}
            for name, members in groups.items()}
    line = sorted(shared)
    colors = {name: line_colors(members, line) for name, members in groups.items()}
    for name, members in groups.items():
        every = np.array([base_uv[i].uv for p in members for i in p.loop_indices])
        ends = np.array([ways[name][v] for v in line])
        # At the line the two boxes get the mean of their colours, and farther away their own.
        fix = (colors[side + "Hand"] + colors[side + "ForeArm"]) / 2 / colors[name]
        to_atlas = skin_box(name, every[:, 0], every[:, 1], gain, ends, fix)
        for p in members:
            for i in p.vertices:
                if i not in made:
                    made[i] = mesh.verts.new(at[i])
                    made[i][deform][0] = float(share[i, 0])
                    made[i][deform][1] = 1 - float(share[i, 0])
            face = mesh.faces.new([made[i] for i in p.vertices])
            face.smooth = True
            for loop, (u, v) in zip(face.loops, [base_uv[i].uv for i in p.loop_indices]):
                loop[layer].uv = to_atlas(u, v)
    mesh.normal_update()
    data = bpy.data.meshes.new(side)
    mesh.to_mesh(data)
    mesh.free()
    obj = bpy.data.objects.new(side, data)
    bpy.context.collection.objects.link(obj)
    obj.vertex_groups.new(name=f"{B}{side}Hand")
    obj.vertex_groups.new(name=f"{B}{side}ForeArm")
    data.materials.append(material)
    data.calc_loop_triangles()
    fewer = obj.modifiers.new("fewer", "DECIMATE")
    fewer.ratio = min(1.0, OPTIONS["faces"] / len(data.loop_triangles))
    activate(obj)
    bpy.ops.object.modifier_apply(modifier="fewer")
    return obj


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.hide_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


arms = [new_arm(side) for side in ("Left", "Right")]

# ---------- old hands away, all in one mesh ----------

gone = {polygons[i][0] for o in old.values() for i in o["faces"]}
# Teeth at the edge of the sleeve: faces that lost two or more of their neighbours go too.
for _ in range(3):
    lost = {}
    for i in gone:
        vs = polygons[i][1]
        for a, b in zip(vs, (*vs[1:], vs[0])):
            lost[frozenset((same[a], same[b]))] = True
    gone |= {i for i, (_, vs, _) in enumerate(polygons) if i not in gone
             and sum(frozenset((same[a], same[b])) in lost for a, b in zip(vs, (*vs[1:], vs[0]))) >= 2}


def close_sleeves(mesh):
    """Cloth from the edge of each cut to a point inside the sleeve: a look past the wrist must not go through the person."""
    layer, deform = mesh.loops.layers.uv.active, mesh.verts.layers.deform.active
    to_mesh = person.matrix_world.inverted()
    cut = {frozenset((same[a], same[b])) for i in gone for a, b in zip(polygons[i][1], (*polygons[i][1][1:], polygons[i][1][0]))}
    for side, o in old.items():
        axis = o["wrist"] - o["elbow"]
        group = person.vertex_groups[f"{B}{side}ForeArm"].index
        edges = []
        for face in mesh.faces:
            if face.index in gone or (person.matrix_world @ face.calc_center_median() - o["wrist"]).length > 0.25:
                continue
            edges += [loop for loop in face.loops if frozenset((same[loop.vert.index], same[loop.link_loop_next.vert.index])) in cut]
        if not edges:
            continue
        middle = sum((loop.vert.co for loop in edges), Vector()) / len(edges)
        inside = mesh.verts.new(middle - to_mesh.to_3x3() @ axis.normalized() * 0.05)
        inside[deform][group] = 1
        made = [(mesh.faces.new((loop.link_loop_next.vert, loop.vert, inside)), loop) for loop in edges]
        for face, loop in made:
            face.smooth = True
            cloth = loop.link_loop_prev[layer].uv
            for corner, uv_of in zip(face.loops, (loop.link_loop_next[layer].uv, loop[layer].uv, cloth)):
                corner[layer].uv = uv_of


mesh = bmesh.new()
mesh.from_mesh(person.data)
mesh.faces.ensure_lookup_table()
cut_away = [mesh.faces[i] for i in gone]
if OPTIONS["close"]:
    close_sleeves(mesh)
bmesh.ops.delete(mesh, geom=cut_away, context="FACES")
mesh.to_mesh(person.data)
mesh.free()
image = bpy.data.images.new("person", width, height)
image.pixels.foreach_set(atlas.ravel())
image.pack()
texture.image = image
activate(person)
inverse = person.matrix_world.inverted()
for obj in arms:
    obj.data.transform(inverse)
    obj.matrix_world = person.matrix_world
    obj.select_set(True)
bpy.ops.object.join()
person.data.calc_loop_triangles()
print("PERSON", len(person.data.loop_triangles), "triangles,", len(person.data.materials), "material")
bpy.data.objects.remove(body)
bpy.data.objects.remove(rig)
bpy.ops.object.select_all(action="DESELECT")
for obj in (bones, person):
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_animations=False, export_apply=False,
                          export_yup=True, export_morph=False, export_all_influences=False)
