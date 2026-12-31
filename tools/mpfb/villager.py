"""
Trial: a villager from the MPFB2 base mesh (MakeHuman), with the bones of our characters, so that our clips fit.
Needs Blender with the add-on MPFB2 and the unpacked CC0 pack "makehuman_system_assets". Skin, eyes, brows, lashes and hair come from
the pack; the clothes are made here from the clothes helper of the base mesh.

blender -b --python-exit-code 1 --python tools/mpfb/villager.py -- <folder of the pack> <rig of one of our characters.glb> <out.glb>
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(ARGS) != 3 or not Path(ARGS[0], "skins").is_dir() or not Path(ARGS[1]).is_file():
    raise SystemExit(__doc__)
PACK, REFERENCE, OUT = ARGS
# Bones that have the same pose at rest in the two rigs: they take the axes of the reference as they are.
SAME_REST = ("Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder", "LeftFoot", "RightFoot", "LeftToeBase",
             "RightToeBase")
LIMBS = tuple(side + part for side in ("Left", "Right") for part in ("Arm", "ForeArm", "Hand", "UpLeg", "Leg"))

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)

MACRO = {**TargetService.get_default_macro_info_dict(), "gender": 0.95, "age": 0.68, "muscle": 0.62, "weight": 0.52, "height": 0.52,
         "proportions": 0.65, "race": {"asian": 0.85, "caucasian": 0.15, "african": 0.0}}
body = HumanService.create_human(macro_detail_dict=MACRO)
rig = HumanService.add_builtin_rig(body, "mixamo")
HumanService.set_character_skin(f"{PACK}/skins/middleage_asian_male/middleage_asian_male.mhmat", body, skin_type="GAMEENGINE")
parts = [HumanService.add_mhclo_asset(f"{PACK}/{path}.mhclo", body, asset_type=kind, subdiv_levels=0, material_type="GAMEENGINE")
         for path, kind in (("eyes/low-poly/low-poly", "Eyes"), ("eyebrows/eyebrow006/eyebrow006", "Eyebrows"),
                            ("eyelashes/eyelashes02/eyelashes02", "Eyelashes"), ("hair/short02/short02", "Hair"))]
TargetService.bake_targets(body)


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def group_of(obj, name):
    index = obj.vertex_groups[name].index
    return {v.index for v in obj.data.vertices if any(g.group == index and g.weight > 0.5 for g in v.groups)}


# ---------- clothes ----------

def cloth_texture(name, color, front=None):
    """Woven cloth. `front(u, v)` gives a factor for the colour: u around the body (0.5 = front), v = height in metres."""
    size = 1024
    v, u = np.mgrid[0:size, 0:size] / size
    rng = np.random.default_rng(3)
    weave = 0.5 + 0.25 * np.sin(u * size * math.pi / 2) + 0.25 * np.sin(v * size * math.pi / 2)
    wear = sum(np.kron(rng.random((n, n)), np.ones((size // n, size // n))) / k for k, n in ((2, 8), (3, 32), (6, 128)))
    for axis in (0, 1):
        wear = sum(np.roll(wear, s, axis) for s in range(-24, 25, 6)) / 9
    shade = 0.8 + 0.14 * weave + 0.3 * (wear - wear.mean())
    if front:
        shade = shade * front(u, v)
    rgba = np.ones((size, size, 4), np.float32)
    rgba[..., :3] = np.clip(np.array(color) * shade[..., None], 0, 1)
    image = bpy.data.images.new(name, size, size)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    texture = material.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.9
    material.use_backface_culling = True
    return material


HEIGHT = 1.8


def garment(name, keep, offset, material, thickness=0.006):
    """
    Copies the helper faces whose vertices all pass `keep(x, y, z, skirt)`, moves them out by `offset(x, y, z)` and gives them an edge.
    """
    helper = group_of(body, "helper-tights")
    skirt = group_of(body, "helper-skirt")
    obj = body.copy()
    obj.data = body.data.copy()
    obj.name = obj.data.name = name
    bpy.context.collection.objects.link(obj)
    obj.modifiers.clear()
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    good = {v for v in mesh.verts if (v.index in helper or v.index in skirt) and keep(*v.co, v.index in skirt)}
    bmesh.ops.delete(mesh, geom=[v for v in mesh.verts if v not in good], context="VERTS")
    mesh.normal_update()
    moves = {v: v.normal * offset(*v.co) for v in mesh.verts}
    for v, move in moves.items():
        v.co += move
    for _ in range(3):
        bmesh.ops.smooth_vert(mesh, verts=[v for v in mesh.verts if not v.is_boundary], factor=0.4, use_axis_x=True, use_axis_y=True,
                              use_axis_z=True)
    uv = mesh.loops.layers.uv.verify()
    for face in mesh.faces:
        face.smooth = True
        turns = [math.atan2(loop.vert.co.x, -loop.vert.co.y) / math.tau + 0.5 for loop in face.loops]
        wrap = max(turns) - min(turns) > 0.5
        for loop, turn in zip(face.loops, turns):
            loop[uv].uv = (turn + 1 if wrap and turn < 0.5 else turn, loop.vert.co.z / HEIGHT)
    mesh.to_mesh(obj.data)
    mesh.free()
    obj.data.materials.clear()
    obj.data.materials.append(material)
    edge = obj.modifiers.new("edge", "SOLIDIFY")
    edge.thickness, edge.offset = thickness, 1
    activate(obj)
    bpy.ops.object.modifier_apply(modifier="edge")
    obj.modifiers.new("Armature", "ARMATURE").object = rig
    return obj


def collar(u, v):
    """Light band of the collar: two lines that cross on the chest, left over right."""
    z = v * HEIGHT
    x = (u - 0.5) * 2.2
    line = np.minimum(np.abs(x - (z - 1.2) * 0.62), np.where(z > 1.2, np.abs(x + (z - 1.2) * 0.62), 9))
    return np.where((line < 0.035) & (z > 1.0) & (np.abs(x) < 0.5), 4.0, 1.0)


HIP = 0.99
tunic = garment("tunic", lambda x, y, z, skirt: z > 0.66 if skirt else (z > HIP - 0.04 and abs(x) < 0.52),
                lambda x, y, z: 0.016 + 0.02 * max(0.0, abs(x) - 0.2) + 0.012 * max(0.0, 1.0 - z) / 0.3,
                cloth_texture("indigo", (0.075, 0.12, 0.24), collar))
trousers = garment("trousers", lambda x, y, z, skirt: not skirt and 0.13 < z < HIP + 0.02 and abs(x) < 0.32,
                   lambda x, y, z: 0.012 + 0.022 * min(1.0, max(0.0, 0.75 - z) / 0.4), cloth_texture("grey", (0.17, 0.15, 0.13)))
sash = garment("sash", lambda x, y, z, skirt: not skirt and HIP - 0.035 < z < HIP + 0.1 and abs(x) < 0.3,
               lambda x, y, z: 0.031, cloth_texture("rust", (0.36, 0.09, 0.05)), 0.008)

# ---------- body: no helpers, no skin below the clothes ----------

mesh = bmesh.new()
mesh.from_mesh(body.data)
skin = group_of(body, "body")
covers = []
for cloth in (tunic, trousers):
    shell = bmesh.new()
    shell.from_mesh(cloth.data)
    covers.append(BVHTree.FromBMesh(shell))
    shell.free()


def hidden(v):
    """The skin goes away where cloth is outside of it, also a little beside the point: at the edges of the cloth it stays."""
    side = v.normal.orthogonal().normalized()
    other = v.normal.cross(side)
    starts = [v.co + d * 0.035 for d in (Vector(), side, -side, other, -other)]
    return all(any(tree.ray_cast(s, v.normal, 0.09)[0] for tree in covers) for s in starts)


gone = [v for v in mesh.verts if v.index not in skin or hidden(v)]
bmesh.ops.delete(mesh, geom=gone, context="VERTS")
mesh.to_mesh(body.data)
mesh.free()
for obj in (body, *parts):
    for modifier in list(obj.modifiers):
        if modifier.type != "ARMATURE":
            obj.modifiers.remove(modifier)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True

# ---------- materials: solid skin and eyes, cut-out hair ----------


def plain_material(obj, roughness, tint=(1, 1, 1), cut=None):
    """One colour texture. The materials of MPFB2 blend: a game sorts such faces in the wrong order."""
    image = next(n.image for n in obj.data.materials[0].node_tree.nodes
                 if n.type == "TEX_IMAGE" and n.image and not any(k in n.image.name.lower() for k in ("normal", "bump", "spec")))
    pixels = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)
    pixels[:, :3] *= tint
    if cut is None:
        pixels[:, 3] = 1
    copy = bpy.data.images.new(obj.name, *image.size, alpha=cut is not None)
    copy.pixels.foreach_set(pixels.ravel())
    copy.pack()
    material = bpy.data.materials.new(obj.name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = copy
    links.new(texture.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    nodes["Principled BSDF"].inputs["Roughness"].default_value = roughness
    if cut is not None:
        step = nodes.new("ShaderNodeMath")
        step.operation = "GREATER_THAN"
        step.inputs[1].default_value = cut
        links.new(texture.outputs["Alpha"], step.inputs[0])
        links.new(step.outputs[0], nodes["Principled BSDF"].inputs["Alpha"])
    material.use_backface_culling = cut is None
    obj.data.materials.clear()
    obj.data.materials.append(material)


eyes, brows, lashes, hair = parts
plain_material(body, 0.55, (0.9, 0.78, 0.68))
plain_material(eyes, 0.15)
plain_material(brows, 0.8, cut=0.35)
plain_material(lashes, 0.8, cut=0.35)
plain_material(hair, 0.6, (0.55, 0.52, 0.5), cut=0.4)

# ---------- bones: the axes of our rig ----------

bpy.ops.import_scene.gltf(filepath=REFERENCE, bone_heuristic="BLENDER")
reference = next(o for o in bpy.context.selected_objects if o.type == "ARMATURE")
axes = {b.name: (reference.matrix_world @ b.matrix_local).to_3x3().normalized() for b in reference.data.bones}
for o in [reference, *reference.children_recursive]:
    bpy.data.objects.remove(o)
activate(rig)
bpy.ops.object.mode_set(mode="EDIT")
bones = rig.data.edit_bones
for bone in bones:
    bone.use_connect = False
for name in SAME_REST + LIMBS:
    bone = bones["mixamorig:" + name]
    frame = axes[bone.name]
    if name in SAME_REST:
        bone.tail = bone.head + frame.col[1] * bone.length
        bone.align_roll(frame.col[2])
    else:
        # A limb keeps its own direction; only the turn about its length comes from our rig.
        own = (bone.tail - bone.head).normalized()
        bone.align_roll(frame.col[1].rotation_difference(own) @ frame.col[2])


def end_bone(name, parent, place):
    """Bone without skin at the end of a chain: the tools of the game measure the head and the hands with it."""
    bone = bones.new("mixamorig:" + name)
    bone.head = place
    bone.parent = bones["mixamorig:" + parent]
    bone.tail = place + (place - bone.parent.head).normalized() * 0.05


end_bone("HeadTop_End", "Head", Vector((0, bones["mixamorig:Head"].head.y, max((body.matrix_world @ v.co).z for v in body.data.vertices))))
for side in ("Left", "Right"):
    end_bone(side + "HandMiddle4", side + "Hand", bones[f"mixamorig:{side}HandMiddle3"].tail.copy())
bpy.ops.object.mode_set(mode="OBJECT")

meshes = [body, *parts, tunic, trousers, sash]
for obj in meshes:
    obj.data.calc_loop_triangles()
    print("PART", obj.name, len(obj.data.loop_triangles), "triangles", [m.name for m in obj.data.materials])
bpy.ops.object.select_all(action="DESELECT")
for obj in (rig, *meshes):
    obj.hide_set(False)
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_animations=False, export_apply=False,
                          export_yup=True, export_morph=False, export_all_influences=False)
