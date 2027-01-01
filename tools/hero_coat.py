"""
Loose cloth of the hero. The raw model is one closed surface: coat, sash tails and wide trousers hang together, and the crotch of the
trousers is at the knees. This tool cuts them apart:
- coat and sash tails below the belt: own surfaces with a lining, on chains of two bones each (`coat:<Chain>1`, `coat:<Chain>2`);
- trousers: cut between the legs; each leg becomes a closed tube that goes up below the coat, and has no weight of the other leg.
The chains are moved by `src/game/client/coat.ts`. Frame: metres, Y up, the model faces +Z, its left side is +X.
Needs numpy, scipy and Pillow.

python3 tools/hero_coat.py <hero rig.glb> <out.glb>
"""
import io
import json
import struct
import sys
from collections import Counter, defaultdict

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import breadth_first_order, maximum_flow
from scipy.spatial import cKDTree

if len(sys.argv) != 3:
    raise SystemExit(__doc__)
REST, COAT, TAIL, TROUSERS = range(4)
# Chains: name, angle from the front to the left side (degrees). The coat is open between the two front chains.
CHAINS = [("FrontRight", -38), ("SideRight", -95), ("BackRight", -150), ("BackLeft", 150), ("SideLeft", 95), ("FrontLeft", 38)]
BASE, MIDDLE = 0.9, 0.745       # heights of the two bones of a chain
BELT_LOW, LOOSE = 0.925, 0.865  # the cloth goes from the belt (upper height) over to the chains (lower height)
LINING = 0.005
# A face of the coat that looks this much to the middle of the body (cosine) is in the inner layer.
INWARD = -0.2
# Clean grey cloth in the picture for the new inner side of the trousers: u0, v0 (top, dark), u1, v1.
CLOTH = (1345 / 2048, 1570 / 2048, 1505 / 2048, 1960 / 2048)
TYPES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
KINDS = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}


def step(a, b, v):
    k = np.clip((np.asarray(v, float) - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


# ---------- read ----------
raw = open(sys.argv[1], "rb").read()
size = struct.unpack("<I", raw[12:16])[0]
gltf, body = json.loads(raw[20:20 + size]), raw[28 + size:]


def view_bytes(i):
    v = gltf["bufferViews"][i]
    return body[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]


def read(i):
    a = gltf["accessors"][i]
    n = TYPES[a["type"]]
    data = np.frombuffer(view_bytes(a["bufferView"]), KINDS[a["componentType"]], a["count"] * n, a.get("byteOffset", 0))
    return data.reshape(-1, n)


if any(n.get("name", "").startswith("coat:") for n in gltf["nodes"]):
    sys.exit("The model has a cut coat already: give the raw rig as the input.")
if gltf.get("animations") or len(gltf["meshes"]) != 1 or len(gltf["meshes"][0]["primitives"]) != 1 or len(gltf["skins"]) != 1:
    sys.exit("The tool needs a model with one mesh, one skin and no clips.")
primitive = gltf["meshes"][0]["primitives"][0]
names = primitive["attributes"]
skin = gltf["skins"][0]
bone_names = [gltf["nodes"][k]["name"].replace("mixamorig:", "") for k in skin["joints"]]
bone = {name: i for i, name in enumerate(bone_names)}
pos, normal, uv = (read(names[k]).astype(float) for k in ("POSITION", "NORMAL", "TEXCOORD_0"))
tri = read(primitive["indices"]).reshape(-1, 3).astype(int)
weight = np.zeros((len(pos), len(bone_names) + 2 * len(CHAINS) + 2))
for joints, values in zip(read(names["JOINTS_0"]).T, read(names["WEIGHTS_0"]).T):
    np.add.at(weight, (np.arange(len(pos)), joints), values)
picture = np.asarray(Image.open(io.BytesIO(view_bytes(gltf["images"][0]["bufferView"]))).convert("RGB")) / 255.0

# ---------- what is coat, tail, trousers: colour as evidence, the cut goes along inner folds (minimum cut) ----------
_, weld = np.unique(np.round(pos, 5), axis=0, return_inverse=True)
weld = weld.ravel()
point = np.zeros((weld.max() + 1, 3))
point[weld] = pos
wtri = weld[tri]
middle = point[wtri].mean(1)
cross = np.cross(point[wtri[:, 1]] - point[wtri[:, 0]], point[wtri[:, 2]] - point[wtri[:, 0]])
face = unit(cross)
reach = np.sqrt(np.linalg.norm(cross, axis=1) / 2)
colour = np.zeros((len(tri), 3))
for w in ((1 / 3, 1 / 3, 1 / 3), (.6, .2, .2), (.2, .6, .2), (.2, .2, .6)):
    at = np.einsum("k,nkd->nd", w, uv[tri])
    px = np.clip((at * picture.shape[0]).astype(int), 0, picture.shape[0] - 1)
    colour += picture[px[:, 1], px[:, 0]] / 4
edges = defaultdict(list)
for f, t in enumerate(wtri):
    for a, b in ((0, 1), (1, 2), (2, 0)):
        edges[min(t[a], t[b]), max(t[a], t[b])].append(f)
links, costs = [], []
for (a, b), fs in edges.items():
    for f, g in zip(fs, fs[1:]):
        angle = np.degrees(np.arccos(np.clip(face[f] @ face[g], -1, 1)))
        inner = (middle[g] - middle[f]) @ face[f] > 0
        links.append((f, g))
        costs.append(np.linalg.norm(point[a] - point[b]) * np.exp(-angle / (12 if inner else 90)) + 1e-5)
links, costs = np.array(links), np.array(costs)


def cut(inside, outside):
    n = len(tri)
    rows = np.r_[links[:, 0], links[:, 1], np.full(n, n), np.arange(n)]
    cols = np.r_[links[:, 1], links[:, 0], np.arange(n), np.full(n, n + 1)]
    values = (np.r_[costs, costs, inside, outside] * 1e7).astype(np.int32)
    graph = coo_matrix((values, (rows, cols)), shape=(n + 2, n + 2)).tocsr()
    left = graph - maximum_flow(graph, n, n + 1).flow
    left.data[left.data < 0] = 0
    left.eliminate_zeros()
    found = np.zeros(n + 2, bool)
    found[breadth_first_order(left, n)[0]] = True
    return found[:n]


r, g, b = colour.T
x, y, z = middle.T
SURE = 5.0
arms = [i for i, n in enumerate(bone_names) if "Arm" in n or "Hand" in n or "Shoulder" in n]
arm_weight = weight[:, arms].sum(1)
hand = (arm_weight[tri].mean(1) > 0.3) & (np.abs(x) > 0.2)
low = (y < 0.932) & ~hand
blue, red, gold = b > r * 1.45, r > g * 1.7, (r > 0.25) & (r > b * 1.8)
trim = (r > 0.25) & (r > b * 1.12) & ~red & (z > 0.1) & (y > 0.52)
is_tail = cut(
    np.where((red | gold) & low & (y > 0.55) & (z > 0.1), reach, 0),
    np.where(blue | (trim & ~gold), reach, 0) + np.where(~low | (y < 0.53) | (np.abs(x + 0.02) > 0.16) | (z < 0.1), SURE, 0))
gap = (x > -0.075) & (x < 0.05) & (z > 0)  # the trousers show here, between the two front edges of the coat
is_coat = cut(
    np.where(blue & ~is_tail & (y > 0.56) & ~gap, reach, 0) + np.where((y > 0.72) & ~gap, reach / 2, 0) + np.where(trim, reach * 3, 0),
    np.where(~blue & ~trim & (y < 0.62), reach / 2, 0) + np.where((y < 0.52) | ~low | is_tail, SURE, 0)
    + np.where(gap & (face[:, 2] > 0.5) & (y < 0.85) & ~trim, reach * 0.75, 0))
part = np.full(len(tri), REST)
part[~hand & (y < 0.932) & (y > 0.3) & ~is_tail & ~is_coat] = TROUSERS
part[is_coat] = COAT
part[is_tail] = TAIL
# Very small pieces at the edges belong to the part around them.
for kind, small in ((COAT, 80), (TAIL, 40), (TROUSERS, 40), (REST, 2)):
    own = part == kind
    both = own[links[:, 0]] & own[links[:, 1]]
    group = np.arange(len(tri))
    for _ in range(400):
        m = np.minimum(group[links[both, 0]], group[links[both, 1]])
        before = group.copy()
        np.minimum.at(group, links[both, 0], m)
        np.minimum.at(group, links[both, 1], m)
        if (before == group).all():
            break
    for g_id, count in Counter(group[own]).items():
        if count > small:
            continue
        members = own & (group == g_id)
        touch = Counter(part[o] for f, o in np.r_[links, links[:, ::-1]] if members[f] and not members[o])
        if touch:
            part[members] = touch.most_common(1)[0][0]

# ---------- new mesh, part by part ----------
out = {k: [] for k in ("pos", "normal", "uv", "weight", "tri")}
count = 0


def add(p, n, t, w, faces):
    global count
    for key, value in zip(("pos", "normal", "uv", "weight"), (p, n, t, w)):
        out[key].append(value)
    out["tri"].append(np.asarray(faces) + count)
    count += len(p)


def take(faces):
    used, index = np.unique(faces, return_inverse=True)
    return used, index.reshape(-1, 3)


LEGS = {s: [bone[s + b] for b in ("UpLeg", "Leg", "Foot", "ToeBase", "Toe_End")] for s in ("Left", "Right")}
all_legs = LEGS["Left"] + LEGS["Right"]


def without_legs(w):
    w = w.copy()
    w[:, bone["Hips"]] += w[:, all_legs].sum(1)
    w[:, all_legs] = 0
    return w


def leg_only(w, side):
    w = w.copy()
    other = "Left" if side == "Right" else "Right"
    for mine, its in zip(LEGS[side], LEGS[other]):
        w[:, mine] += w[:, its]
        w[:, its] = 0
    return w


# The body: the belt does not follow the legs, and no leg follows the other one.
used, faces = take(tri[part == REST])
w = weight[used]
belt = (pos[used, 1] > 0.8) & (arm_weight[used] < 0.3)
w[belt] = without_legs(w[belt])
for side, s in (("Left", 1), ("Right", -1)):
    shank = (pos[used, 1] < 0.5) & (pos[used, 0] * s > 0)
    w[shank] = leg_only(w[shank], side)
add(pos[used], normal[used], uv[used], w, faces)

# ---------- coat and tails ----------
coat_points = pos[np.unique(tri[part == COAT])]


def surface(angle, height):
    """Point of the coat at an angle and a height."""
    a = np.arctan2(coat_points[:, 0], coat_points[:, 2])
    d = np.abs(np.angle(np.exp(1j * (a - np.radians(angle)))))
    near = np.argsort(d * 0.25 + np.abs(coat_points[:, 1] - height))[:6]
    radius = np.hypot(coat_points[near, 0], coat_points[near, 2]).mean()
    return np.array([np.sin(np.radians(angle)) * radius, height, np.cos(np.radians(angle)) * radius])


tail_points = pos[np.unique(tri[part == TAIL])]
chains = []
for name, angle in CHAINS:
    a = np.arctan2(coat_points[:, 0], coat_points[:, 2])
    near = np.abs(np.angle(np.exp(1j * (a - np.radians(angle))))) < 0.25
    chains.append((name, [surface(angle, BASE), surface(angle, MIDDLE), surface(angle, coat_points[near, 1].min() + 0.01)]))
long_tail = tail_points[tail_points[:, 0] < 0.03]
tail_at = lambda h: np.array([-0.02, h, long_tail[np.abs(long_tail[:, 1] - h) < 0.03, 2].mean()])
chains.append(("Tail", [tail_at(BASE), tail_at(MIDDLE), tail_at(0.6)]))
first = len(bone_names)


def chain_weight(p, w, tail):
    out_w = without_legs(w)
    loose = step(BELT_LOW, LOOSE, p[:, 1])
    lower = step(MIDDLE + 0.06, MIDDLE - 0.06, p[:, 1])
    out_w *= (1 - loose)[:, None]
    rows = np.arange(len(p))

    def give(chain, share):
        out_w[rows, first + 2 * chain] += loose * share * (1 - lower)
        out_w[rows, first + 2 * chain + 1] += loose * share * lower

    if tail:
        give(np.full(len(p), len(CHAINS)), 1.0)
        return out_w
    # Angle from the front over the right side and the back to the left side: no connection over the open front.
    around = np.degrees(np.arctan2(-p[:, 0], p[:, 2])) % 360
    at = np.array([(-a) % 360 for _, a in CHAINS])
    k = np.clip(np.searchsorted(at, around) - 1, 0, len(at) - 2)
    share = step(0, 1, (around - at[k]) / (at[k + 1] - at[k]))
    give(k, 1 - share)
    give(k + 1, share)
    return out_w


# The model has a second, inner layer behind most of the coat. It goes away: the lining takes its place, at an even distance.
facing = (face[:, 0] * middle[:, 0] + face[:, 2] * middle[:, 2]) / np.maximum(np.hypot(middle[:, 0], middle[:, 2]), 1e-6)
inner_layer = (part == COAT) & (facing < INWARD)
for kind, thick in ((COAT, LINING), (TAIL, 0.003)):
    used, faces = take(tri[(part == kind) & ~inner_layer])
    p, n = pos[used], normal[used]
    w = chain_weight(p, weight[used], kind == TAIL)
    add(p, n, uv[used], w, faces)
    # Lining: the same surface turned inside out. Corners with one place get one direction, so that it has no slits.
    _, same = np.unique(np.round(p, 5), axis=0, return_inverse=True)
    same = same.ravel()
    mean = np.zeros((same.max() + 1, 3))
    np.add.at(mean, same, n)
    inside = p - unit(mean)[same] * thick * step(BELT_LOW, LOOSE, p[:, 1])[:, None]
    add(inside, -n, uv[used], w, faces[:, ::-1])
    # Edge between the two surfaces.
    seen = Counter()
    for t in same[faces]:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            seen[min(t[a], t[b]), max(t[a], t[b])] += 1
    rim = []
    for t in faces:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            i, k = same[t[a]], same[t[b]]
            if seen[min(i, k), max(i, k)] == 1 and min(p[t[a], 1], p[t[b], 1]) < 0.91:
                rim.append((t[a], t[b]))
    for a, b in rim:
        corners = np.array([p[a], p[b], inside[b], inside[a]])
        side = unit(np.cross(corners[3] - corners[0], corners[1] - corners[0]))
        add(corners, np.tile(side, (4, 1)), uv[used][[a, b, b, a]], w[[a, b, b, a]], [[0, 3, 1], [1, 3, 2]])

# ---------- trousers ----------
trousers = tri[part == TROUSERS]
below = tri[(part == REST)]


DROP = 0.05   # the middle of the crotch is this much lower than its front and back
FOLD = 0.03  # the deep fold between the legs is cut out this far from the middle


def room_to_cut(p, s):
    """Distance to the cut: positive on the side of the leg. Below the crotch the legs are apart already."""
    return p[:, 0] * s - FOLD * step(0.4, 0.425, p[:, 1])


def clip(faces, s):
    """The part of the triangles on the side of one leg, with new corners on the cut."""
    value = room_to_cut(pos, s)
    extra = {k: [] for k in ("p", "n", "t", "w")}
    made, result = {}, []

    def corner(i, k):
        key = (min(i, k), max(i, k))
        if key not in made:
            f = value[key[0]] / (value[key[0]] - value[key[1]])
            made[key] = len(pos) + len(made)
            for name, data in zip(("p", "n", "t", "w"), (pos, normal, uv, weight)):
                extra[name].append(data[key[0]] * (1 - f) + data[key[1]] * f)
        return made[key]

    for t in faces:
        ring = []
        for i, k in zip(t, np.roll(t, -1)):
            if value[i] >= 0:
                ring.append(i)
            if value[i] * value[k] < 0:
                ring.append(corner(i, k))
        result += [(ring[0], ring[m], ring[m + 1]) for m in range(1, len(ring) - 1)]
    empty = not made
    data = [full if empty else np.r_[full, np.array(extra[k])] for k, full in zip(("p", "n", "t", "w"), (pos, normal, uv, weight))]
    return data, np.array(result)


def hit(origin, direction, a, b, c):
    """Longest distance from each origin to the triangles along its direction; nan = no hit."""
    e1, e2 = b - a, c - a
    far = np.full(len(origin), np.nan)
    for i, (o, d) in enumerate(zip(origin, direction)):
        h = np.cross(d, e2)
        det = np.einsum("ij,ij->i", e1, h)
        ok = np.abs(det) > 1e-12
        f = np.where(ok, 1 / np.where(ok, det, 1), 0)
        s_ = o - a
        u = f * np.einsum("ij,ij->i", s_, h)
        q = np.cross(s_, e1)
        v = f * (q @ d)
        t = f * np.einsum("ij,ij->i", e2, q)
        good = ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 0.01)
        if good.any():
            far[i] = t[good].max()
    return far


AROUND, HEIGHTS = 40, np.r_[0.408, 0.412, 0.42, 0.432, np.arange(0.446, 0.66, 0.02), np.arange(0.66, 0.941, 0.028)]
coat_faces = pos[tri[part == COAT]]
for side, s in (("Left", 1), ("Right", -1)):
    (p, n, t, w), faces = clip(trousers, s)
    w = leg_only(w, side)
    used, index = take(faces)
    p, n, t, w = p[used], n[used], t[used], w[used]
    # Share of the shin by height, as the model has it; the hips take over at the top.
    levels = np.arange(0.36, 0.66, 0.02)
    shin = np.array([w[np.abs(p[:, 1] - h) < 0.02][:, LEGS[side][1]].mean() for h in levels])

    def by_height(h):
        result = np.zeros((len(h), weight.shape[1]))
        hips = step(0.77, 0.92, h)
        knee = np.interp(h, levels, shin) * step(0.64, 0.56, h)
        result[:, bone["Hips"]] = hips
        result[:, LEGS[side][1]] = (1 - hips) * knee
        result[:, LEGS[side][0]] = (1 - hips) * (1 - knee)
        return result

    k = step(0.4, 0.5, p[:, 1])[:, None]
    w = w * (1 - k) + by_height(p[:, 1]) * k
    # The tube: known where the old trousers are, filled in smoothly where they are not (inner side, below the coat).
    mine = p[index]
    ring = p[(p[:, 1] > 0.46) & (p[:, 1] < 0.6)]
    axis_x = s * 0.122
    axis_z = (ring[:, 2].min() + ring[:, 2].max()) / 2
    theta = np.arange(AROUND) / AROUND * 2 * np.pi
    way = np.stack([np.sin(theta), np.zeros(AROUND), np.cos(theta)], 1)
    grid = [(h, k) for h in HEIGHTS for k in range(AROUND)]
    origin = np.array([[axis_x, h, axis_z] for h, _ in grid])
    direction = np.array([way[k] for _, k in grid])
    lower = pos[below]
    lower = lower[(lower[..., 1].max(1) < 0.5) & (lower[..., 0].mean(1) * s > 0)]
    both = np.concatenate([mine, lower]) if len(lower) else mine
    radius = hit(origin, direction, both[:, 0], both[:, 1], both[:, 2])
    radius[(origin[:, 0] + direction[:, 0] * radius) * s < (FOLD + 0.002) * step(0.4, 0.425, origin[:, 1]) + 0.002] = np.nan
    radius = radius.reshape(len(HEIGHTS), AROUND) - 0.003
    known = ~np.isnan(radius)
    top = np.full(AROUND, 0.112)
    field = np.where(known, radius, 0.14)
    field[-1], known[-1] = top, True
    for _ in range(4000):
        up, down = np.r_[field[:1], field[:-1]], np.r_[field[1:], field[-1:]]
        mixed = (up * 0.5 + down * 0.5 + np.roll(field, 1, 1) + np.roll(field, -1, 1)) / 3
        field = np.where(known, field, mixed)
    # Not far over the middle, and not through the coat.
    toward = np.maximum(-way[:, 0] * s, 1e-6)
    field = np.where(known, field, np.minimum(field, (np.abs(axis_x) + 0.018) / toward))
    room = hit(origin, direction, coat_faces[:, 0], coat_faces[:, 1], coat_faces[:, 2]).reshape(field.shape) - 0.022
    field = np.where(known & (np.arange(len(HEIGHTS)) < len(HEIGHTS) - 1)[:, None], field, np.fmin(field, room))
    # The old surface runs into the tube at the cut, so that it has no open edge there.
    a = (np.arctan2(p[:, 0] - axis_x, p[:, 2] - axis_z) / (2 * np.pi) % 1) * AROUND
    h = np.interp(p[:, 1], HEIGHTS, np.arange(len(HEIGHTS)))
    k0, h0 = np.floor(a).astype(int) % AROUND, np.minimum(np.floor(h).astype(int), len(HEIGHTS) - 2)
    fa, fh = a - np.floor(a), h - h0
    at = lambda i, k: field[i, k % AROUND]
    tube = (at(h0, k0) * (1 - fa) + at(h0, k0 + 1) * fa) * (1 - fh) + (at(h0 + 1, k0) * (1 - fa) + at(h0 + 1, k0 + 1) * fa) * fh
    old = np.hypot(p[:, 0] - axis_x, p[:, 2] - axis_z)
    near = step(0.025, 0.003, room_to_cut(p, s)) * step(0.43, 0.45, p[:, 1])
    scale = (1 + ((tube - 0.001) / np.maximum(old, 1e-6) - 1) * near)
    p[:, 0], p[:, 2] = axis_x + (p[:, 0] - axis_x) * scale, axis_z + (p[:, 2] - axis_z) * scale
    add(p, n, t, w, index)
    # Round bottom inside the old leg. On the inner side it starts lower: there it is the crotch that one sees.
    start = 0.475 - 0.03 * step(0.2, 0.7, -way[:, 0] * s)
    field = field * np.sqrt(np.clip(1 - np.clip((start[None] - HEIGHTS[:, None]) / (start - 0.407), 0, 1) ** 2, 0, 1))
    drop = DROP * step(0.3, 0.8, -way[:, 0] * s)[None] * step(0.52, 0.42, HEIGHTS)[:, None]
    q = np.stack([axis_x + field * way[:, 0], HEIGHTS[:, None] - drop, axis_z + field * way[:, 2]], 2)
    q = np.concatenate([q, q[:, :1]], 1)
    size_ = AROUND + 1
    around = q[:, (np.arange(size_) + 1) % AROUND] - q[:, (np.arange(size_) - 1) % AROUND]
    along = np.gradient(q, axis=0)
    nn = unit(np.cross(along, around))
    fold = np.abs(((np.arange(size_) / AROUND) * 2) % 2 - 1)
    u0, v0, u1, v1 = CLOTH
    tt = np.stack(np.broadcast_arrays(u0 + (u1 - u0) * fold[None], v1 + (v0 - v1) * ((HEIGHTS - 0.4) / 0.54)[:, None]), 2)
    quads = []
    for i in range(len(HEIGHTS) - 1):
        for k in range(AROUND):
            c0 = i * size_ + k
            quads += [(c0, c0 + 1, c0 + size_), (c0 + 1, c0 + size_ + 1, c0 + size_)]
    if np.einsum("ij,ij->", nn[5], q[5] - [axis_x, HEIGHTS[5], axis_z]) < 0:
        nn = -nn
    quads = np.array(quads)
    flat = q.reshape(-1, 3)
    a = flat[quads[200]]
    if np.cross(a[1] - a[0], a[2] - a[0]) @ nn.reshape(-1, 3)[quads[200][0]] < 0:
        quads = quads[:, ::-1]
    # Near the knee it follows the old cloth around it.
    around_ = np.unique(below)
    around_ = around_[(pos[around_, 1] < 0.5) & (pos[around_, 1] > 0.25) & (pos[around_, 0] * s > 0)]
    old_p, old_w = np.r_[p, pos[around_]], np.r_[w, leg_only(weight[around_], side)]
    far, near_ = cKDTree(old_p).query(flat, k=6)
    share = 1 / (far + 0.004)
    share /= share.sum(1, keepdims=True)
    follow = np.einsum("ij,ijk->ik", share, old_w[near_])
    k = step(0.56, 0.46, flat[:, 1])[:, None]
    add(flat, nn.reshape(-1, 3), tt.reshape(-1, 2), by_height(flat[:, 1]) * (1 - k) + follow * k, quads)

pos, normal, uv, weight = (np.concatenate(out[k]) for k in ("pos", "normal", "uv", "weight"))
tri = np.concatenate(out["tri"])
normal = unit(normal)

# ---------- tangents ----------
e1, e2 = pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]]
d1, d2 = uv[tri[:, 1]] - uv[tri[:, 0]], uv[tri[:, 2]] - uv[tri[:, 0]]
det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
f = np.where(np.abs(det) > 1e-14, 1 / np.where(np.abs(det) > 1e-14, det, 1), 0)[:, None]
ta, bi = np.zeros_like(pos), np.zeros_like(pos)
for k in range(3):
    np.add.at(ta, tri[:, k], unit((e1 * d2[:, 1:] - e2 * d1[:, 1:]) * f))
    np.add.at(bi, tri[:, k], unit((e2 * d1[:, :1] - e1 * d2[:, :1]) * f))
ta -= normal * np.einsum("ij,ij->i", normal, ta)[:, None]
weak = np.linalg.norm(ta, axis=1) < 1e-6
ta[weak] = np.cross(normal[weak], [0.577, 0.577, 0.577])
ta = unit(ta)
tangent = np.c_[ta, np.where(np.einsum("ij,ij->i", np.cross(normal, ta), bi) < 0, 1.0, -1.0)]

# ---------- bones ----------
nodes = gltf["nodes"]
hips = next(i for i, n in enumerate(nodes) if n["name"] == "mixamorig:Hips")


def matrix(position, quat):
    a, b, c, d = quat
    m = np.eye(4)
    m[:3, :3] = [[1 - 2 * (b * b + c * c), 2 * (a * b - c * d), 2 * (a * c + b * d)],
                 [2 * (a * b + c * d), 1 - 2 * (a * a + c * c), 2 * (b * c - a * d)],
                 [2 * (a * c - b * d), 2 * (b * c + a * d), 1 - 2 * (a * a + b * b)]]
    m[:3, 3] = position
    return m


def quaternion(m):
    w_ = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w_ > 1e-3:
        return [(m[2, 1] - m[1, 2]) / 4 / w_, (m[0, 2] - m[2, 0]) / 4 / w_, (m[1, 0] - m[0, 1]) / 4 / w_, w_]
    i = int(np.argmax(np.diag(m)[:3]))
    k, l = (i + 1) % 3, (i + 2) % 3
    v = np.zeros(4)
    v[i] = np.sqrt(max(0, 1 + m[i, i] - m[k, k] - m[l, l])) / 2
    v[k], v[l] = (m[i, k] + m[k, i]) / 4 / v[i], (m[i, l] + m[l, i]) / 4 / v[i]
    v[3] = (m[l, k] - m[k, l]) / 4 / v[i]
    return v.tolist()


bind = read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
hips_world = np.linalg.inv(bind[bone["Hips"]])
new_bind = list(bind)
ends = []  # the asset build removes nodes that are not joints
for name, (top_, mid, tip) in chains:
    parent, parent_world = hips, hips_world
    for k, (start, end) in enumerate(((top_, mid), (mid, tip))):
        # +Y along the cloth, +Z away from the body.
        down = unit(end - start)
        outward = np.array([start[0], 0, start[2]])
        outward = unit(outward - down * (outward @ down))
        world = np.eye(4)
        world[:3, :3] = np.stack([np.cross(down, outward), down, outward], 1)
        world[:3, 3] = start
        local = np.linalg.inv(parent_world) @ world
        nodes.append({"name": f"coat:{name}{k + 1}", "translation": local[:3, 3].tolist(), "rotation": list(map(float, quaternion(local)))})
        nodes[parent].setdefault("children", []).append(len(nodes) - 1)
        skin["joints"].append(len(nodes) - 1)
        new_bind.append(np.linalg.inv(world))
        parent, parent_world = len(nodes) - 1, world
    nodes.append({"name": f"coat:{name}End", "translation": [0, float(np.linalg.norm(tip - mid)), 0]})
    nodes[parent].setdefault("children", []).append(len(nodes) - 1)
    last = np.eye(4)
    last[1, 3] = np.linalg.norm(tip - mid)
    ends.append((len(nodes) - 1, np.linalg.inv(parent_world @ last)))
for node, inverse_ in ends:
    skin["joints"].append(node)
    new_bind.append(inverse_)

# ---------- write ----------
order = np.argsort(-weight, axis=1)[:, :4]
four = np.take_along_axis(weight, order, 1)
lost = 1 - four.sum(1)
if lost.max() > 0.02:
    sys.exit(f"Corners lose up to {lost.max():.3f} of their bone weight: too many bones for one corner.")
four /= four.sum(1, keepdims=True)
order = np.where(four > 0, order, 0)
blob, views, accessors = bytearray(), [], []


def store(data, kind=None, target=None):
    while len(blob) % 4:
        blob.append(0)
    v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data) if kind is None else data.nbytes}
    if target:
        v["target"] = target
    views.append(v)
    blob.extend(data if kind is None else data.tobytes())
    if kind is None:
        return len(views) - 1
    a = {"bufferView": len(views) - 1, "componentType": next(k for k, t in KINDS.items() if t == data.dtype.type), "count": len(data)
         if kind != "SCALAR" else data.size, "type": kind}
    if kind == "VEC3":
        a["min"], a["max"] = data.min(0).tolist(), data.max(0).tolist()
    accessors.append(a)
    return len(accessors) - 1


image = bytes(view_bytes(gltf["images"][0]["bufferView"]))
primitive["attributes"] = {
    "POSITION": store(pos.astype(np.float32), "VEC3", 34962), "NORMAL": store(normal.astype(np.float32), "VEC3", 34962),
    "TEXCOORD_0": store(uv.astype(np.float32), "VEC2", 34962), "TANGENT": store(tangent.astype(np.float32), "VEC4", 34962),
    "JOINTS_0": store(order.astype(np.uint8), "VEC4", 34962), "WEIGHTS_0": store(four.astype(np.float32), "VEC4", 34962),
}
primitive["indices"] = store(tri.astype(np.uint32).ravel(), "SCALAR", 34963)
skin["inverseBindMatrices"] = store(np.array(new_bind).transpose(0, 2, 1).astype(np.float32).reshape(-1, 16), "MAT4")
gltf["images"][0]["bufferView"] = store(image)
while len(blob) % 4:
    blob.append(0)
gltf["bufferViews"], gltf["accessors"], gltf["buffers"] = views, accessors, [{"byteLength": len(blob)}]
text = json.dumps(gltf, separators=(",", ":")).encode()
text += b" " * (-len(text) % 4)
with open(sys.argv[2], "wb") as file:
    file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)))
    file.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
print(json.dumps({
    "triangles": len(tri), "vertices": len(pos), "parts": {k: int((part == v).sum()) for k, v in
        (("coat", COAT), ("tail", TAIL), ("trousers", TROUSERS))}, "lostWeight": round(float(lost.max()), 3),
    "chains": {n: [np.round(q, 3).tolist() for q in c] for n, c in chains}}))
