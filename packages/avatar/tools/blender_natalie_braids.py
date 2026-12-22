"""Give each of Natalie's braids its own bone chain, weights and colliders.

Called by blender_build_natalie_gnm.py after her mesh is bound to the GNM rig
and before anything is rendered or exported. It follows BRAID-CONTRACT.md
(docs/pack/38 section 11):

1. Finds the braids. Hair (above her waist, off her face) is her dark
   texels, plus small light regions that touch them or float outside her
   clothes next to them, plus every vertex the transfer step bound rigidly
   to `head`. Below the root height (2 cm above
   GNM's head joint) the hair is sliced every centimetre; each slice is split
   into blobs, and blobs are tracked from the braid tips upward to the root
   height, so each braid tip starts a track and touching braids keep separate
   tracks. A loose part that one track mostly owns goes to that track whole,
   so a connected piece of mesh is not torn between chains.
2. Frees the braids from her clothes. nat-two.glb welds some braids into
   the sweater, collar and jeans meshes, so faces are labelled (body, scalp,
   or one braid) and every edge between body and hair faces, or between two
   braids, is split. bmesh appends the new vertices, so original indices,
   shape keys and expression deltas stay valid. Hair faces the bake painted
   with sweater or jeans colour get a plain hair texel.
3. Re-seats the braids in the bind pose: the head's rigid move plus, below
   the root, the median offset the transfer gave each 2 cm of braid, so a
   braid keeps its cross-section and has no kink where the transfer's hair
   mask ended.
4. Builds one chain per braid: `braid_{ii}_{j}` from the root down, 3-8
   segments of 5-8 cm, root parented to `head`, plus a non-deforming leaf
   `braid_{ii}_tip` at the tip.
5. Weights: above the root and for the first 1.5 cm below it, `head`; below
   that a linear blend between the two segments whose midpoints bracket the
   vertex's arc length (the head counts as a segment ending 1.5 cm down).
   Body copies of vertices that were hair take the nearest body vertex's
   top four weights. Braid vertices keep no body influence.
6. Fits capsule colliders to her clothed surface (head, neck, the three
   spine bones in 5 cm rows on her back and front, shoulders, upper arms,
   forearms). Each non-hair vertex above the waist belongs to its nearest
   capsule axis; radius = 95th-percentile distance from the axis of those
   that project inside the segment, plus 4 mm.
7. Writes the `natalieBraids` custom property on the armature; glTF export
   with `export_extras=True` puts it in the armature node's extras.
8. Adds the sweater the source never had under the braids, on her back
   and under the front bundle (clothes_panel).
9. Settles the rest pose: the solver below (which also keeps chains apart,
   see BraidSolver.separate) runs for 4 s with her body still,
   and the hanging chains (bones and braid vertices) become the rest and
   bind pose, so no joint starts inside a capsule.

Collider points are stored in each bone's local space as Blender defines it
(bone Y along the bone). The glTF exporter writes joint nodes in those same
frames, which blender_natalie_braids_verify.py checks on the exported GLB.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: natalie braids bone chains colliders natalieBraids extras weights
"""

from __future__ import annotations

import numpy as np

try:  # The segmentation below is plain numpy so it can run outside Blender.
    import bpy
    from mathutils import Matrix, Quaternion, Vector
except ImportError:  # pragma: no cover
    bpy = None

PARAMS = {"stiffness": 0.08, "damping": 0.12, "gravity": [0.0, -9.81, 0.0], "substeps": 2}
DARK_VALUE = 0.15          # hair texels are darker than this (HSV value)
DARK_REGION_MIN = 10       # smaller dark islands are texture speckle
SURFACE_REGION_MIN = 300   # non-dark regions this big are clothing or skin
FLOAT_MIN = 0.002          # a small region this far outside them is hair
NEAR_HAIR = 0.015          # ... if it is also this close to dark hair
MAX_LIGHT_WIDTH = 0.05     # and narrower than this across (x and z)
WAIST_REST_Y = 1.0         # no hair below this height in nat-two.glb
ROOT_ABOVE_HEAD = 0.02     # braid roots sit this far above GNM's head joint
SCALP_HOLD = 0.015         # contract: the first 1.5 cm below the root is head
SLICE = 0.01
BLOB_GAP = 0.006           # points closer than this in a slice are one blob
TRACK_REACH = 0.012        # a track follows a blob this close to its prediction
TRACK_COAST = 6            # slices a track survives without a blob
SEGMENT_TARGET, SEGMENT_MIN, SEGMENT_MAX = 0.065, 0.05, 0.08
WHOLE_PIECE_MAX = 1500     # hair pieces up to this size stay on one chain
MIN_CHAIN = 0.12           # shorter tracks join their nearest neighbour
MAX_CHAINS = 99            # two-digit braid index
RESEAT_BIN = 0.02          # arc-length bin for the bind-pose body offset
COLLIDER_MARGIN = 0.004
PANEL_CELL = 0.01          # back panel grid spacing
PANEL_HALF_WIDTH = 0.25    # the grid spans x in [-0.25, 0.25]
PANEL_INSET = 0.003        # the panel sits this far inside the sweater
PANEL_COLLAR_BELOW_NECK = -0.01  # above this (relative to the neck joint) is skin, not sweater
PANEL_NECK_FRONT = 0.06    # skin swatch: the neck surface this far in front of the neck joint
PANEL_LOOSE_DEPTH = 0.015  # back pieces deeper than this under the panel are ignored
PANEL_UNDER_HAIR = 0.004   # and at least this far in front of the innermost braid,
PANEL_MAX_PUSH = 0.01      # moving no more than this for it
PANEL_MIN_VALUE = 0.5      # texels for the panel come from bright,
PANEL_MIN_SATURATION = 0.6 # saturated (sweater-coloured) body faces
SETTLE_STEPS = 240         # 4 s at 60 fps of hanging still before the rest pose is taken
TORSO_ROW = 0.05           # vertical spacing of the torso capsule rows
NAT_HEAD_GROUPS = ("spine.005", "head_end", "headfront")


# ------------------------------------------------------------- numpy ----

def union_find(n: int, pairs: np.ndarray) -> np.ndarray:
    """Connected-component labels for n items joined by index pairs."""
    parent = np.arange(n)
    if len(pairs):
        a, b = pairs[:, 0].copy(), pairs[:, 1].copy()
        while True:
            pa, pb = parent[a], parent[b]
            lo, hi = np.minimum(pa, pb), np.maximum(pa, pb)
            moved = lo != hi
            if not moved.any():
                break
            np.minimum.at(parent, hi[moved], lo[moved])
            while True:
                nxt = parent[parent]
                if (nxt == parent).all():
                    break
                parent = nxt
    while True:
        nxt = parent[parent]
        if (nxt == parent).all():
            return np.unique(parent, return_inverse=True)[1]
        parent = nxt


def mesh_parts(n: int, triangles: np.ndarray, mask: np.ndarray | None = None) -> np.ndarray:
    edges = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    if mask is not None:
        edges = edges[mask[edges[:, 0]] & mask[edges[:, 1]]]
    return union_find(n, edges)


def nearest(points: np.ndarray, queries: np.ndarray) -> np.ndarray:
    """Index of the nearest point for each query (mathutils in Blender, else scipy)."""
    if bpy is not None:
        from mathutils.kdtree import KDTree
        tree = KDTree(len(points))
        for i, p in enumerate(points):
            tree.insert(p, i)
        tree.balance()
        return np.array([tree.find(q)[1] for q in queries], int)
    from scipy.spatial import cKDTree
    return cKDTree(points).query(queries)[1]


def hair_candidates(rest, normals, albedo, triangles, transfer_hair, face_idx) -> np.ndarray:
    """Hair vertices of nat-two.glb, by colour and geometry.

    Colour alone fails: the bake painted the sweater onto the hidden sides of
    braids that touch it, and one loose part holds both her back panel and
    the braids over it. So: dark vertices in dark regions or mostly dark
    loose parts are hair; large
    non-dark regions are clothing or skin; a small non-dark region is hair if
    it is under 5 cm across and touches dark hair, or floats more than
    2 mm outside that surface within 1.5 cm of dark hair. A small narrow
    loose part within 1.5 cm of dark hair that is partly dark or holds hair
    is hair throughout."""
    n = len(rest)
    value = albedo.max(1)
    dark = value < DARK_VALUE
    edges = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    face = np.zeros(n, bool)
    face[face_idx] = True
    above = (rest[:, 1] > WAIST_REST_Y) & ~face

    dark_lab = mesh_parts(n, triangles, dark)
    parts = mesh_parts(n, triangles)
    dark_share = np.bincount(parts, weights=dark) / np.bincount(parts)
    hair = above & dark & ((np.bincount(dark_lab)[dark_lab] >= DARK_REGION_MIN) | (dark_share[parts] > 0.5))

    light_lab = mesh_parts(n, triangles, ~dark)
    light_size = np.bincount(light_lab)[light_lab]
    surface = ~dark & (light_size >= SURFACE_REGION_MIN)
    small = above & ~dark & ~surface
    touching = np.zeros(light_lab.max() + 1, bool)
    for pair in (edges, edges[:, ::-1]):
        u, v = pair[:, 0], pair[:, 1]
        hit = small[u] & hair[v]
        touching[light_lab[u[hit]]] = True
    idx = np.flatnonzero(surface)
    near = idx[nearest(rest[idx], rest[small])]
    outward = np.einsum("ij,ij->i", rest[small] - rest[near], normals[near])
    floating = np.zeros(light_lab.max() + 1)
    np.maximum.at(floating, light_lab[small], outward)
    dark_idx = np.flatnonzero(hair)
    gap = np.linalg.norm(rest[small] - rest[dark_idx[nearest(rest[dark_idx], rest[small])]], axis=1)
    closest = np.full(light_lab.max() + 1, np.inf)
    np.minimum.at(closest, light_lab[small], gap)
    floats = (floating > FLOAT_MIN) & (closest < NEAR_HAIR)
    # Braid pieces are narrow; a wide light strip is a sweater band or seam.
    lo = np.full((light_lab.max() + 1, 2), np.inf)
    hi = np.full((light_lab.max() + 1, 2), -np.inf)
    np.minimum.at(lo, light_lab[small], rest[small][:, [0, 2]])
    np.maximum.at(hi, light_lab[small], rest[small][:, [0, 2]])
    narrow = (hi - lo).max(1) < MAX_LIGHT_WIDTH
    hair |= small & narrow[light_lab] & (touching[light_lab] | floats[light_lab])

    # A small narrow loose part that is partly dark or already holds hair is
    # one piece of braid: all of it is hair.
    size = np.bincount(parts)
    lo = np.full((parts.max() + 1, 2), np.inf)
    hi = np.full((parts.max() + 1, 2), -np.inf)
    np.minimum.at(lo, parts, rest[:, [0, 2]])
    np.maximum.at(hi, parts, rest[:, [0, 2]])
    has_hair = np.bincount(parts, weights=hair) > 0
    whole = (size < SURFACE_REGION_MIN) & ((hi - lo).max(1) < MAX_LIGHT_WIDTH) & (has_hair | (dark_share >= 0.25))
    ask = np.flatnonzero(above & whole[parts])
    gap = np.linalg.norm(rest[ask] - rest[dark_idx[nearest(rest[dark_idx], rest[ask])]], axis=1)
    part_gap = np.full(parts.max() + 1, np.inf)
    np.minimum.at(part_gap, parts[ask], gap)
    whole &= part_gap < NEAR_HAIR
    hair |= above & whole[parts]
    return hair | transfer_hair


def slice_blobs(points2d: np.ndarray) -> np.ndarray:
    if len(points2d) < 2:
        return np.zeros(len(points2d), int)
    d = np.linalg.norm(points2d[:, None] - points2d[None], axis=2)
    i, j = np.nonzero(np.triu(d < BLOB_GAP, 1))
    return union_find(len(points2d), np.stack([i, j], 1))


def track_braids(points: np.ndarray, root_y: float) -> tuple[np.ndarray, list[dict]]:
    """Tracks braids from their tips up to root_y. points: (N, 3), y up.

    Returns a track label per point (-1 above the root) and, per track, its
    centre per slice from the root down to the tip."""
    labels = np.full(len(points), -1)
    below = points[:, 1] < root_y
    y_min = points[below, 1].min()
    edges = np.arange(y_min, root_y + SLICE, SLICE)
    tracks: list[dict] = []
    active: list[int] = []
    for k in range(len(edges) - 1):
        in_slice = np.flatnonzero(below & (points[:, 1] >= edges[k]) & (points[:, 1] < edges[k + 1]))
        xz = points[in_slice][:, [0, 2]]
        blob = slice_blobs(xz) if len(in_slice) else np.zeros(0, int)
        owners: dict[int, list[int]] = {}
        for t in list(active):
            track = tracks[t]
            predicted = track["xz"][-1] + track["vel"]
            if len(xz):
                near = np.linalg.norm(xz - predicted, axis=1)
                nearest = int(np.argmin(near))
                if near[nearest] < TRACK_REACH:
                    owners.setdefault(int(blob[nearest]), []).append(t)
                    continue
            track["miss"] += 1
            track["xz"].append(predicted)
            track["y"].append(0.5 * (edges[k] + edges[k + 1]))
            if track["miss"] > TRACK_COAST:
                active.remove(t)
        for b in np.unique(blob):
            members = np.flatnonzero(blob == b)
            ts = owners.get(int(b))
            if not ts:
                tracks.append({"xz": [xz[members].mean(0)], "y": [0.5 * (edges[k] + edges[k + 1])],
                               "vel": np.zeros(2), "miss": 0, "born": k})
                active.append(len(tracks) - 1)
                labels[in_slice[members]] = len(tracks) - 1
                continue
            predicted = np.array([tracks[t]["xz"][-1] + tracks[t]["vel"] for t in ts])
            pick = np.argmin(np.linalg.norm(xz[members][:, None] - predicted[None], axis=2), axis=1)
            for slot, t in enumerate(ts):
                mine = members[pick == slot]
                track = tracks[t]
                centre = xz[mine].mean(0) if len(mine) else predicted[slot]
                track["vel"] = 0.5 * track["vel"] + 0.5 * (centre - track["xz"][-1])
                track["xz"].append(centre)
                track["y"].append(0.5 * (edges[k] + edges[k + 1]))
                track["miss"] = 0
                labels[in_slice[mine]] = t
    for t, track in enumerate(tracks):
        # Top first; drop the coasting tail past the last real blob.
        xz = np.array(track["xz"])[::-1]
        y = np.array(track["y"])[::-1]
        track["alive_at_root"] = t in active
        track["line"] = np.stack([xz[:, 0], y, xz[:, 1]], 1)
    return labels, tracks


def polyline_project(line: np.ndarray, pts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Arc length of each point's closest point on a polyline, and distance."""
    a, b = line[:-1], line[1:]
    ab = b - a
    seg_len = np.linalg.norm(ab, axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg_len)])
    rel = pts[:, None] - a[None]
    t = np.clip((rel * ab[None]).sum(2) / np.maximum(seg_len ** 2, 1e-12)[None], 0, 1)
    closest = a[None] + t[..., None] * ab[None]
    dist = np.linalg.norm(pts[:, None] - closest, axis=2)
    best = np.argmin(dist, axis=1)
    rows = np.arange(len(pts))
    return cum[best] + t[rows, best] * seg_len[best], dist[rows, best]


def smooth_line(line: np.ndarray, passes: int = 3) -> np.ndarray:
    out = line.copy()
    for _ in range(passes):
        out[1:-1] = 0.25 * out[:-2] + 0.5 * out[1:-1] + 0.25 * out[2:]
    return out


def resample(line: np.ndarray, count: int) -> np.ndarray:
    seg = np.linalg.norm(np.diff(line, axis=0), axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    at = np.linspace(0, cum[-1], count + 1)
    return np.stack([np.interp(at, cum, line[:, i]) for i in range(3)], 1)


def segment_braids(rest, normals, albedo, triangles, transfer_hair, face_idx, root_y) -> dict:
    """All braid geometry in rest space (glTF axes). Pure numpy."""
    hair = hair_candidates(rest, normals, albedo, triangles, transfer_hair, face_idx)
    idx = np.flatnonzero(hair)
    labels_h, tracks = track_braids(rest[idx], root_y)
    labels = np.full(len(rest), -1)
    labels[idx] = labels_h

    # A connected piece of hair below the root goes whole to the track that
    # holds most of it, so a piece is never torn between chains. Only the
    # big pieces welded into her clothes are split vertex by vertex.
    atoms = mesh_parts(len(rest), triangles, hair)
    for atom in np.unique(atoms[idx]):
        members = idx[atoms[idx] == atom]
        below = members[labels[members] >= 0]
        if len(below) == 0 or len(members) > WHOLE_PIECE_MAX:
            continue
        values, counts = np.unique(labels[below], return_counts=True)
        labels[below] = values[np.argmax(counts)]

    # Tracks that never reach the root height, or are too short, join the
    # nearest kept track.
    def length(t):
        return root_y - tracks[t]["line"][-1, 1]

    keep = [t for t, tr in enumerate(tracks)
            if tr["alive_at_root"] and length(t) >= MIN_CHAIN and (labels == t).sum() >= 20]
    keep.sort(key=lambda t: -(labels == t).sum())
    if len(keep) > MAX_CHAINS:
        keep = keep[:MAX_CHAINS]
    keep_set = set(keep)
    kept_pts = {t: rest[labels == t] for t in keep}
    for t in range(len(tracks)):
        if t in keep_set:
            continue
        members = np.flatnonzero(labels == t)
        if len(members) == 0:
            continue
        centre = rest[members].mean(0)
        best = min(keep, key=lambda k: np.min(np.linalg.norm(kept_pts[k] - centre, axis=1)))
        labels[members] = best
    # Order braids left to right around the head (by angle), for stable names.
    order = sorted(keep, key=lambda t: np.arctan2(tracks[t]["line"][0, 0], -tracks[t]["line"][0, 2]))
    remap = {t: i for i, t in enumerate(order)}
    braid_of = np.array([remap.get(int(l), -1) for l in labels])
    lines = [smooth_line(tracks[t]["line"]) for t in order]
    return {"hair": hair, "braid_of": braid_of, "lines": lines}


def chain_joints(line: np.ndarray) -> np.ndarray:
    """Root-to-tip joints: 3-8 segments, 5-8 cm where the length allows."""
    total = float(np.linalg.norm(np.diff(line, axis=0), axis=1).sum())
    count = int(np.clip(round(total / SEGMENT_TARGET), 3, 8))
    return resample(line, count)


def braid_weights(joints: np.ndarray, s: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Per vertex: (k0, k1) segment pair and blend t. Segment -1 is the head,
    whose 'midpoint' is SCALP_HOLD. Returns columns [head, seg0..segN-1]."""
    seg = np.linalg.norm(np.diff(joints, axis=0), axis=1)
    starts = np.concatenate([[0.0], np.cumsum(seg)])[:-1]
    mids = np.concatenate([[SCALP_HOLD], np.maximum(starts + 0.5 * seg, SCALP_HOLD + 1e-4)])
    w = np.zeros((len(s), len(mids)))
    s = np.clip(s, mids[0], mids[-1])
    k = np.clip(np.searchsorted(mids, s, side="right") - 1, 0, len(mids) - 2)
    t = (s - mids[k]) / (mids[k + 1] - mids[k])
    rows = np.arange(len(s))
    w[rows, k] = 1 - t
    w[rows, k + 1] += t
    return w


def rigid_fit(a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    ma, mb = a.mean(0), b.mean(0)
    u, _, vt = np.linalg.svd((a - ma).T @ (b - mb))
    d = np.sign(np.linalg.det(vt.T @ u.T))
    r = vt.T @ np.diag([1, 1, d]) @ u.T
    return r, mb - r @ ma


def capsule_distance(points, a, b):
    ab = b - a
    t = np.clip(((points - a) @ ab) / max(float(ab @ ab), 1e-12), 0, 1)
    return np.linalg.norm(points - (a + t[:, None] * ab), axis=1), t


EPS = 1e-9


# ------------------------------------------------------ quaternions ----
# (w, x, y, z) rows, vectorised over chains.

def qmul(a, b):
    aw, ax, ay, az = a.T
    bw, bx, by, bz = b.T
    return np.stack([aw * bw - ax * bx - ay * by - az * bz,
                     aw * bx + ax * bw + ay * bz - az * by,
                     aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw], 1)


def qinv(q):
    return q * np.array([1, -1, -1, -1])


def qrot(q, v):
    u = q[:, 1:]
    w = q[:, :1]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def q_from_unit_vectors(a, b):
    """three.js Quaternion.setFromUnitVectors."""
    r = (a * b).sum(1) + 1
    out = np.empty((len(a), 4))
    flip = r < EPS
    c = np.cross(a, b)
    out[:, 0] = r
    out[:, 1:] = c
    if flip.any():
        af = a[flip]
        alt = np.where((np.abs(af[:, 0]) > np.abs(af[:, 2]))[:, None],
                       np.stack([-af[:, 1], af[:, 0], np.zeros(len(af))], 1),
                       np.stack([np.zeros(len(af)), -af[:, 2], af[:, 1]], 1))
        out[flip, 0] = 0
        out[flip, 1:] = alt
    return out / np.linalg.norm(out, axis=1, keepdims=True)


def mq(m: Matrix) -> np.ndarray:
    q = m.to_quaternion()
    return np.array([q.w, q.x, q.y, q.z])


# ----------------------------------------------------------- solver ----

class BraidSolver:
    """The BRAID-CONTRACT solver, ported from src/braids.ts step for step."""

    def __init__(self, rig, data: dict):
        self.rig = rig
        p = data["params"]
        self.stiffness, self.damping, self.substeps = p["stiffness"], p["damping"], int(p["substeps"])
        self.gravity = np.array(p["gravity"], float)
        self.chains = data["chains"]
        bones = rig.data.bones
        self.n = len(self.chains)
        self.depth = max(len(c["bones"]) - 1 for c in self.chains)
        self.count = np.array([len(c["bones"]) - 1 for c in self.chains])
        self.radius = np.array([c["radius"] for c in self.chains])
        d = self.depth
        self.rest_local = np.tile([1.0, 0, 0, 0], (self.n, d, 1))
        self.rest_dir = np.zeros((self.n, d, 3))
        self.length = np.ones((self.n, d))
        self.root_local = np.zeros((self.n, 3))
        head = bones["head"]
        for i, c in enumerate(self.chains):
            names = c["bones"][:-1]
            first = bones[names[0]]
            self.root_local[i] = np.array(head.matrix_local.inverted() @ first.head_local)
            for k, name in enumerate(names):
                b = bones[name]
                rel = b.parent.matrix_local.inverted() @ b.matrix_local
                self.rest_local[i, k] = mq(rel)
                # Segment along the bone's own Y; in the parent's space.
                self.rest_dir[i, k] = qrot(self.rest_local[i, k][None], np.array([[0.0, 1.0, 0.0]]))[0]
                self.length[i, k] = b.length
        self.colliders = [
            (c["bone"], np.array(c["a"]), np.array(c["b"]), c["radius"]) for c in data["colliders"]]
        self.joints = np.zeros((self.n, d + 1, 3))
        self.previous = np.zeros_like(self.joints)
        self.solved_local = self.rest_local.copy()
        self.prev_root = np.zeros((self.n, 3))
        self.cur_root = np.zeros((self.n, 3))
        self.head_q = np.zeros(4)
        self.world_colliders = []
        self.min_gap = None
        self.needs_reset = True

    def read_frame(self):
        pb = self.rig.pose.bones
        head = pb["head"].matrix
        self.head_q = mq(head)
        self.cur_root = np.array([head @ Vector(p) for p in self.root_local])
        self.world_colliders = []
        for bone, a, b, r in self.colliders:
            m = pb[bone].matrix
            self.world_colliders.append((np.array(m @ Vector(a)), np.array(m @ Vector(b)), r))

    def seed(self):
        frame = np.tile(self.head_q, (self.n, 1))
        pos = self.cur_root.copy()
        self.joints[:, 0] = pos
        for k in range(self.depth):
            off = qrot(frame, self.rest_dir[:, k]) * self.length[:, k, None]
            pos = pos + off
            self.joints[:, k + 1] = pos
            frame = qmul(frame, self.rest_local[:, k])
        self.solved_local = self.rest_local.copy()
        self.prev_root = self.cur_root.copy()
        self.previous = self.joints.copy()
        if self.min_gap is None:
            # Chains keep apart by the sum of their radii, or by their rest
            # spacing where the braids already lie closer than that.
            gap = np.linalg.norm(self.joints[:, None] - self.joints[None], axis=3)  # n, n, depth+1
            radii = self.radius[:, None] + self.radius[None]
            self.min_gap = np.minimum(gap, radii[..., None])
            live = np.arange(self.depth + 1)[None] <= self.count[:, None]
            both = live[:, None] & live[None]
            self.min_gap = np.where(both, self.min_gap, 0.0)
            idx = np.arange(self.n)
            self.min_gap[idx, idx] = 0.0

    def collide(self, point, chain_radius, fallback):
        for a, b, r in self.world_colliders:
            axis = b - a
            ll = float(axis @ axis)
            along = np.clip(((point - a) @ axis) / ll, 0, 1) if ll > EPS else np.zeros(len(point))
            closest = a + along[:, None] * axis
            minimum = r + chain_radius
            off = point - closest
            dist = np.linalg.norm(off, axis=1)
            hit = dist < minimum
            if not hit.any():
                continue
            ok = hit & (dist > EPS)
            point[ok] = closest[ok] + off[ok] * (minimum[ok] / dist[ok])[:, None]
            dead = hit & ~ok
            if dead.any():
                alt = fallback[dead] - closest[dead]
                nrm = np.linalg.norm(alt, axis=1, keepdims=True)
                alt = np.where(nrm < EPS, np.array([0.0, 1.0, 0.0]), alt / np.maximum(nrm, EPS))
                point[dead] = closest[dead] + alt * minimum[dead, None]
        return point

    def separate(self, point, level):
        """Pushes apart joints of different chains at the same level that are
        closer than min_gap, half each, all pairs at once."""
        need = self.min_gap[:, :, level]
        off = point[:, None] - point[None]
        dist = np.linalg.norm(off, axis=2)
        short = np.maximum(need - dist, 0.0)
        short[dist < EPS] = 0.0
        push = (0.5 * short / np.maximum(dist, EPS))[..., None] * off
        return point + push.sum(axis=1)

    def solve(self, h, root_alpha):
        keep = 1 - self.damping
        parent = self.prev_root + (self.cur_root - self.prev_root) * root_alpha
        self.joints[:, 0] = parent
        self.previous[:, 0] = parent
        frame = np.tile(self.head_q, (self.n, 1))
        for k in range(self.depth):
            live = k < self.count
            pos = self.joints[:, k + 1].copy()
            before = self.previous[:, k + 1].copy()
            self.previous[:, k + 1] = pos
            pos = pos + (pos - before) * keep + self.gravity * h * h
            length = self.length[:, k]
            rest_dir = self.rest_dir[:, k]
            target = qrot(frame, rest_dir) * length[:, None] + parent
            pos = pos + (target - pos) * self.stiffness
            for _ in range(2):
                pos = self.separate(pos, k + 1)
                pos = self.collide(pos, self.radius, parent)
                off = pos - parent
                dist = np.linalg.norm(off, axis=1)
                ok = dist > EPS
                pos = np.where(ok[:, None], parent + off * (length / np.maximum(dist, EPS))[:, None], target)
            inv = qinv(frame)
            direction = qrot(inv, (pos - parent) / np.maximum(np.linalg.norm(pos - parent, axis=1, keepdims=True), EPS))
            solved = qmul(q_from_unit_vectors(rest_dir, direction), self.rest_local[:, k])
            solved = np.where(live[:, None], solved, self.rest_local[:, k])
            pos = np.where(live[:, None], pos, self.joints[:, k + 1])
            self.solved_local[:, k] = solved
            self.joints[:, k + 1] = pos
            frame = qmul(frame, solved)
            parent = pos

    def step(self, dt):
        self.read_frame()
        if self.needs_reset:
            self.seed()
            self.needs_reset = False
            return
        h = dt / self.substeps
        for sub in range(1, self.substeps + 1):
            self.solve(h, sub / self.substeps)
        self.prev_root = self.cur_root.copy()

    def rigid_joints(self):
        """Joints if every braid stayed in its rest pose on the head."""
        saved = (self.joints.copy(), self.previous.copy(), self.solved_local.copy(), self.prev_root.copy())
        self.seed()
        rigid = self.joints.copy()
        self.joints, self.previous, self.solved_local, self.prev_root = saved
        return rigid

    def penetration(self, joints):
        """Deepest joint (below the root) inside collider radius + chain radius."""
        worst = 0.0
        for k in range(1, self.depth + 1):
            live = k <= self.count
            pts = joints[live, k]
            for a, b, r in self.world_colliders:
                axis = b - a
                ll = float(axis @ axis)
                along = np.clip(((pts - a) @ axis) / ll, 0, 1) if ll > EPS else np.zeros(len(pts))
                dist = np.linalg.norm(pts - (a + along[:, None] * axis), axis=1)
                depth = r + self.radius[live] - dist
                worst = max(worst, float(depth.max()))
        return max(worst, 0.0)

    def chain_overlap(self, joints):
        """Deepest same-level joint pair closer than min_gap, any level."""
        worst = 0.0
        for level in range(1, self.depth + 1):
            dist = np.linalg.norm(joints[:, None, level] - joints[None, :, level], axis=2)
            worst = max(worst, float((self.min_gap[:, :, level] - dist).max()))
        return max(worst, 0.0)

    def write_pose(self, rest: bool):
        pb = self.rig.pose.bones
        for i, c in enumerate(self.chains):
            for k, name in enumerate(c["bones"][:-1]):
                basis = qmul(qinv(self.rest_local[i, k][None]), self.solved_local[i, k][None])[0]
                pb[name].rotation_mode = "QUATERNION"
                pb[name].rotation_quaternion = (1, 0, 0, 0) if rest else tuple(basis)


# ----------------------------------------------------------- blender ----

def _bone_local(rig, bone_name, point):
    m = rig.data.bones[bone_name].matrix_local.inverted()
    return [round(float(c), 6) for c in (m @ Vector(point))]


def collider_axes(bind, body_mask, joints):
    """Capsule axes (bone, a, b) in the bind pose, glTF axes."""
    j = joints
    axes = []
    head_pts = bind[body_mask & (bind[:, 1] > j["head"][1])]
    head_pts = head_pts[np.linalg.norm(head_pts[:, [0, 2]] - j["head"][[0, 2]], axis=1) < 0.15]
    # Mid-range, not the median: her earrings are dense and pull the median.
    c = 0.5 * (np.percentile(head_pts, 2, axis=0) + np.percentile(head_pts, 98, axis=0))
    axes.append(("head", np.array([c[0], j["head"][1] + 0.03, c[2]]),
                 np.array([c[0], j["head"][1] + 0.11, c[2]])))
    axes.append(("neck", j["neck"], j["head"]))
    # Torso: rows of left-right capsules every TORSO_ROW, one hugging her back
    # and one her front, each on the spine bone whose band holds the row.
    spine = (("spine_1", "spine_2"), ("spine_2", "spine_3"), ("spine_3", "neck"))
    rows = np.arange(j["spine_1"][1] + 0.5 * TORSO_ROW, j["neck"][1], TORSO_ROW)
    for y in rows:
        bone = next(b for b, c in spine if y < j[c][1])
        band = body_mask & (np.abs(bind[:, 1] - y) < 0.5 * TORSO_ROW) & (np.abs(bind[:, 0]) < 0.2)
        lo, hi = np.percentile(bind[band], 2, axis=0), np.percentile(bind[band], 98, axis=0)
        cx = 0.5 * (lo[0] + hi[0])
        quarter = 0.25 * (hi[2] - lo[2])
        half = max(0.5 * (hi[0] - lo[0]) - quarter, 0.0)
        for z in (lo[2] + quarter, hi[2] - quarter):
            axes.append((bone, np.array([cx - half, y, z]), np.array([cx + half, y, z])))
    for side in ("left", "right"):
        axes.append((f"{side}_shoulder", j[f"{side}_shoulder"], j[f"{side}_arm"]))
        axes.append((f"{side}_arm", j[f"{side}_arm"], j[f"{side}_elbow"]))
        axes.append((f"{side}_elbow", j[f"{side}_elbow"], j[f"{side}_hand"]))
    return axes


def fit_colliders(rig, bind, body_mask, joints):
    """Capsules fitted to her clothed surface. Each non-hair vertex above the
    waist belongs to the capsule axis nearest to it. A capsule's radius is the
    95th-percentile distance, plus 4 mm, of its vertices that project inside
    the segment: vertices past the ends belong to the neighbouring capsules'
    ends and would only fatten this one."""
    axes = collider_axes(bind, body_mask, joints)
    pts = bind[body_mask & (bind[:, 1] > joints["spine_1"][1])]
    fits = [capsule_distance(pts, a, b) for _, a, b in axes]
    dist = np.stack([d for d, _ in fits], 1)
    owner = np.argmin(dist, axis=1)
    out = []
    for k, (bone, a, b) in enumerate(axes):
        d, t = fits[k]
        mine = (owner == k) & (t > 0.02) & (t < 0.98)
        if mine.sum() < 20:
            continue
        radius = float(np.percentile(d[mine], 95)) + COLLIDER_MARGIN
        out.append({"bone": bone, "radius": round(radius, 5),
                    "a": _bone_local(rig, bone, a), "b": _bone_local(rig, bone, b),
                    "_a": a, "_b": b, "_points": int(mine.sum())})
    return out


def braid_profiles(seg, rest, bind, by_head):
    """Per braid: the rest-space centre line and the bind-pose body offset
    as a function of arc length (zero at the root)."""
    offset = bind - by_head
    out = []
    for b, line in enumerate(seg["lines"]):
        members = np.flatnonzero(seg["braid_of"] == b)
        s, _ = polyline_project(line, rest[members])
        s[rest[members, 1] >= line[0][1]] = 0.0
        knots = np.arange(0.0, max(s.max(), 0.0) + 2 * RESEAT_BIN, RESEAT_BIN)
        profile = np.zeros((len(knots), 3))
        for i, k in enumerate(knots[1:], 1):
            near = np.abs(s - k) < RESEAT_BIN
            profile[i] = np.median(offset[members[near]], axis=0) if near.any() else profile[i - 1]
        profile = smooth_line(profile, 4)
        profile[0] = 0.0
        out.append({"line": line, "knots": knots, "profile": profile})
    return out


def profile_at(prof, s):
    return np.stack([np.interp(s, prof["knots"], prof["profile"][:, i]) for i in range(3)], -1)


def arc_length(prof, points):
    s, _ = polyline_project(prof["line"], points)
    s[points[:, 1] >= prof["line"][0][1]] = 0.0
    return s


def split_by_label(mesh, vertex_label: np.ndarray):
    """Labels faces (body -1, scalp -2, braid b >= 0) from their vertices and
    splits every edge between body and hair faces or between two braids.
    Returns (original index per vertex, face label per polygon)."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(mesh)
    orig = bm.verts.layers.int.new("braid_orig")
    for v in bm.verts:
        v[orig] = v.index
    face_label = np.empty(len(bm.faces), int)
    for f in bm.faces:
        labels = vertex_label[[v.index for v in f.verts]]
        braids = labels[labels >= 0]
        if (labels == -1).sum() * 2 >= len(labels):
            face_label[f.index] = -1
        elif len(braids):
            values, counts = np.unique(braids, return_counts=True)
            face_label[f.index] = values[np.argmax(counts)]
        else:
            face_label[f.index] = -2
    cut = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        a, b = (face_label[f.index] for f in e.link_faces)
        if a == b:
            continue
        if (a == -1) != (b == -1) or (a >= 0 and b >= 0):
            cut.append(e)
    bmesh.ops.split_edges(bm, edges=cut)
    bm.verts.ensure_lookup_table()
    origin = np.array([v[orig] for v in bm.verts], int)
    bm.verts.layers.int.remove(orig)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return origin, face_label, len(cut)


def clothes_panel(nat, joints: dict, body: np.ndarray, albedo: np.ndarray, side: str) -> dict:
    """Adds the sweater that nat-two.glb never had under the braids.

    Under most of the braids the source mesh has no sweater: the braids were
    the surface, so once they swing, her back (and her chest under the front
    bundle) shows straight through her. Written for the back; side "front"
    runs it mirrored in z.

    A 1 cm grid over her back keeps the outermost back vertex of her clothes
    per cell. The patch is the cells under braids (two-cell margin) inside
    her outline, with no pinholes or notches; on her front it stops below the
    collar. Heights are harmonic, fixed by the back cells around the patch;
    the panel sits 3 mm inside the sweater and, moving at most 1 cm for it,
    4 mm in front of the innermost braid. Each new vertex copies the top four
    weights of the nearest back vertex. All faces sample one sweater swatch
    (the face nearest the median sweater colour); on her back, cells above
    the collar sample skin from the front of her neck instead."""
    import bmesh
    from mathutils.kdtree import KDTree

    mesh = nat.data
    n = len(mesh.vertices)
    co = np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    sign = 1.0 if side == "back" else -1.0
    cz = co[:, 2] * sign  # back is -cz on both sides
    lo, hi = joints["spine_1"][1] - 0.08, joints["neck"][1] + 0.10
    xs = np.arange(-PANEL_HALF_WIDTH, PANEL_HALF_WIDTH + 1e-9, PANEL_CELL)
    ys = np.arange(lo, hi + 1e-9, PANEL_CELL)
    nx, ny = len(xs), len(ys)

    band = body & (co[:, 1] > lo - 0.05) & (co[:, 1] < hi + 0.05) & (np.abs(co[:, 0]) < 0.3)
    core = band & (np.abs(co[:, 0]) < 0.1)
    centre_z = np.full(ny, np.nan)
    for j, y in enumerate(ys):
        m = core & (np.abs(co[:, 1] - y) < 0.02)
        if m.sum() > 10:
            centre_z[j] = 0.5 * (np.percentile(cz[m], 2) + np.percentile(cz[m], 98))
    centre_z = np.interp(ys, ys[~np.isnan(centre_z)], centre_z[~np.isnan(centre_z)])

    known = np.full((ny, nx), np.nan)
    back = np.flatnonzero(band)
    back = back[cz[back] < np.interp(co[back, 1], ys, centre_z)]
    ix = np.round((co[back, 0] - xs[0]) / PANEL_CELL).astype(int)
    iy = np.round((co[back, 1] - ys[0]) / PANEL_CELL).astype(int)
    ok = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny)
    for i, j, z in zip(ix[ok], iy[ok], cz[back[ok]]):
        known[j, i] = z if np.isnan(known[j, i]) else min(known[j, i], z)

    # Openings: empty cells with back cells above, below, left and right,
    # so nothing grows past her outline at the shoulders and sides.
    empty = np.isnan(known)
    have = ~empty
    hole = empty & (np.maximum.accumulate(have, 0) & np.maximum.accumulate(have[::-1], 0)[::-1]
                    & np.maximum.accumulate(have, 1) & np.maximum.accumulate(have[:, ::-1], 1)[:, ::-1])
    outside = empty & ~hole
    if not hole.any():
        return {"panelCells": 0, "verticesAdded": 0}

    # The patch covers the cells under the braids (two-cell margin) that are
    # inside her outline (clothes in the cell or next to it): only there did
    # the braids hide the missing sweater. On her front it stops below the
    # collar so her neck stays skin.
    hair = ~body
    hx = np.round((co[hair, 0] - xs[0]) / PANEL_CELL).astype(int)
    hy = np.round((co[hair, 1] - ys[0]) / PANEL_CELL).astype(int)
    hz = cz[hair]
    behind = hz < np.interp(co[hair, 1], ys, centre_z)
    ok = (hx >= 0) & (hx < nx) & (hy >= 0) & (hy < ny) & behind
    under_hair = np.zeros((ny, nx), bool)
    under_hair[hy[ok], hx[ok]] = True
    for _ in range(2):
        grown = under_hair.copy()
        for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            grown |= np.roll(np.roll(under_hair, dj, 0), di, 1)
        under_hair = grown
    every = np.flatnonzero(band)
    ex = np.round((co[every, 0] - xs[0]) / PANEL_CELL).astype(int)
    ey = np.round((co[every, 1] - ys[0]) / PANEL_CELL).astype(int)
    ok = (ex >= 0) & (ex < nx) & (ey >= 0) & (ey < ny)
    inside = np.zeros((ny, nx), bool)
    inside[ey[ok], ex[ok]] = True
    for dj, di in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        inside = inside | np.roll(np.roll(inside, dj, 0), di, 1)

    def enclosed_by(mask):
        return (np.maximum.accumulate(mask, 0) & np.maximum.accumulate(mask[::-1], 0)[::-1]
                & np.maximum.accumulate(mask, 1) & np.maximum.accumulate(mask[:, ::-1], 1)[:, ::-1])

    inside |= enclosed_by(inside)  # the front has openings under the braids too
    patch = under_hair & inside & (hole | ~empty)
    patch |= enclosed_by(patch) & inside  # no pinholes inside the patch
    # Nor notches at its edge: a morphological closing, two cells wide.
    steps = [(dj, di) for dj in (-1, 0, 1) for di in (-1, 0, 1)]
    grown = patch.copy()
    for _ in range(2):
        grown = np.any([np.roll(np.roll(grown, dj, 0), di, 1) for dj, di in steps], axis=0)
    for _ in range(2):
        grown = np.all([np.roll(np.roll(grown, dj, 0), di, 1) for dj, di in steps], axis=0)
    patch |= grown & inside
    collar = ys >= joints["neck"][1] - PANEL_COLLAR_BELOW_NECK
    if side == "front":
        patch &= ~collar[:, None]
    z = np.where(empty, np.nanmean(known), known)
    for _ in range(1500):
        padded = np.pad(z, 1, mode="edge")
        avg = 0.25 * (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2] + padded[1:-1, 2:])
        z = np.where(patch, avg, z)
    under = patch & ~empty & (known - z < PANEL_LOOSE_DEPTH)
    z = np.where(under, np.maximum(z, known), z)
    z = z + PANEL_INSET  # inside the sweater: back is -z

    # Stay in front of the innermost braid in each column.
    inner = np.full((ny, nx), -np.inf)
    ok = (hx >= 0) & (hx < nx) & (hy >= 0) & (hy < ny) & behind
    np.maximum.at(inner, (hy[ok], hx[ok]), hz[ok])
    # A braid that runs deeper than that is left to clip: pushing the panel
    # further would sink it into her and open a hole.
    z = np.maximum(z, np.minimum(inner + PANEL_UNDER_HAIR, z + PANEL_MAX_PUSH))
    base = z.copy()
    for _ in range(4):
        padded = np.pad(z, 1, mode="edge")
        avg = 0.25 * (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2] + padded[1:-1, 2:])
        z = np.where(patch, 0.5 * z + 0.5 * avg, z)
    z = np.maximum(z, np.minimum(inner + PANEL_UNDER_HAIR, base))

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    deform = bm.verts.layers.deform.active
    shapes = list(bm.verts.layers.shape.values())
    uv = bm.loops.layers.uv.active
    donors = back
    tree = KDTree(len(donors))
    for k, i in enumerate(donors):
        tree.insert(co[i], k)
    tree.balance()
    donor_weights = {int(i): sorted(bm.verts[int(i)][deform].items(), key=lambda kv: -kv[1])[:4]
                     for i in donors}
    faces = list(bm.faces)
    bright = albedo.max(1)
    sat = (bright - albedo.min(1)) / np.maximum(bright, 1e-6)
    sweater = body & (bright > PANEL_MIN_VALUE) & (sat > PANEL_MIN_SATURATION)
    body_face = np.array([all(sweater[v.index] for v in f.verts) for f in faces])
    face_idx = np.flatnonzero(body_face)
    # One swatch for the whole panel: the sweater face nearest the median
    # sweater colour. Per-face samples gave a patchwork of baked shading.
    face_colour = np.array([albedo[[v.index for v in faces[i].verts]].mean(0) for i in face_idx])
    median = np.median(face_colour, axis=0)
    swatch = faces[int(face_idx[np.argmin(np.linalg.norm(face_colour - median, axis=1))])]
    swatch_uv = sum((l[uv].uv for l in swatch.loops), Vector((0.0, 0.0))) / len(swatch.loops)
    # Above the collar the panel closes the nape, so it takes her skin from
    # the front of the neck instead.
    neck_front = Vector(joints["neck"]) + Vector((0.0, 0.04, PANEL_NECK_FRONT))
    skin = min((f for f in faces if all(body[v.index] for v in f.verts)),
               key=lambda f: (f.calc_center_median() - neck_front).length)
    skin_uv = sum((l[uv].uv for l in skin.loops), Vector((0.0, 0.0))) / len(skin.loops)

    # Node (corner) grid: a node exists if any patch cell touches it.
    node = {}

    def corner(j, i):
        if (j, i) not in node:
            cells = [(jj, ii) for jj in (j - 1, j) for ii in (i - 1, i)
                     if 0 <= jj < ny and 0 <= ii < nx and patch[jj, ii]]
            zz = float(np.mean([z[c] for c in cells]))
            p = Vector((xs[0] + (i - 0.5) * PANEL_CELL, ys[0] + (j - 0.5) * PANEL_CELL, zz * sign))
            v = bm.verts.new(p)
            donor = int(donors[tree.find(p)[1]])
            weights = donor_weights[donor]
            total = sum(w for _, w in weights) or 1.0
            for g, w in weights:
                v[deform][g] = w / total
            for layer in shapes:
                v[layer] = p
            node[(j, i)] = v
        return node[(j, i)]

    added = []
    for j in range(ny):
        for i in range(nx):
            if not patch[j, i]:
                continue
            quad = [corner(j, i), corner(j, i + 1), corner(j + 1, i + 1), corner(j + 1, i)]
            f = bm.faces.new(quad)
            f.normal_update()
            if f.normal.z * sign > 0:  # must face away from her
                f.normal_flip()
            src, src_uv = (skin, skin_uv) if collar[j] else (swatch, swatch_uv)
            f.material_index = src.material_index
            for l in f.loops:
                l[uv].uv = src_uv
            added.append(f)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return {"panelCells": int(patch.sum()), "openingCells": int(hole.sum()),
            "verticesAdded": len(node), "facesAdded": len(added)}


def settle_rest(rig, nat, chain_meta, steps: int = SETTLE_STEPS) -> dict:
    """Lets every chain hang under the solver for a few seconds with her body
    still, then makes that the rest and bind pose of bones and braid vertices.

    The capsules are round and her back is not, so a capsule fitted to the
    95th percentile stands up to a few cm proud of the sweater, and the
    source mesh lays some braids against the sweater itself. Without this,
    the first frame of any motion would shove those joints out of the
    capsules at once."""
    data = rig["natalieBraids"].to_dict()
    bpy.context.view_layer.update()
    solver = BraidSolver(rig, data)
    solver.step(1.0 / 60.0)
    before = solver.penetration(solver.joints)
    start = solver.joints.copy()
    for _ in range(steps):
        solver.step(1.0 / 60.0)
    after = solver.penetration(solver.joints)
    moved = np.linalg.norm(solver.joints - start, axis=2)
    solver.write_pose(rest=False)
    bpy.context.view_layer.update()

    pose, bones, mesh = rig.pose.bones, rig.data.bones, nat.data
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    new = co.copy()
    posed = {}
    for meta in chain_meta:
        members, w = meta["_members"], meta["_w"]
        points = np.c_[co[members], np.ones(len(members))]
        acc = w[:, :1] * co[members]  # the head does not move
        for k, name in enumerate(meta["bones"][:-1]):
            m = np.array(pose[name].matrix @ bones[name].matrix_local.inverted())
            acc += w[:, k + 1:k + 2] * (points @ m.T)[:, :3]
        new[members] = acc
        for name in meta["bones"]:
            posed[name] = pose[name].matrix.copy()
    shift = (new - co).astype(np.float32).reshape(-1)
    mesh.vertices.foreach_set("co", new.astype(np.float32).reshape(-1))
    if mesh.shape_keys:
        for key in mesh.shape_keys.key_blocks:
            buf = np.empty(len(mesh.vertices) * 3, np.float32)
            key.data.foreach_get("co", buf)
            key.data.foreach_set("co", buf + shift)
    mesh.update()

    solver.write_pose(rest=True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit = rig.data.edit_bones
    for meta in chain_meta:
        for name in meta["bones"]:
            edit[name].matrix = posed[name]
    bpy.ops.object.mode_set(mode="OBJECT")
    for meta in chain_meta:
        for name in meta["bones"]:
            rig.data.bones[name].use_deform = not name.endswith("_tip")
    return {"steps": steps, "restPenetrationBeforeMm": round(before * 1000, 2),
            "restPenetrationAfterMm": round(after * 1000, 2),
            "jointMoveMaxMm": round(float(moved.max()) * 1000, 1),
            "jointMoveMedianMm": round(float(np.median(moved[moved > 0])) * 1000, 1)}


def add_braids(rig, nat, tr: dict, dump: dict, joint_names: list[str]) -> dict:
    """Adds braid chains, weights, colliders and extras. Returns a report."""
    rest = dump["vertices"].astype(np.float64)
    bind = tr["nat_bind_vertices"].astype(np.float64)
    head_joint_bind = tr["bind_joint_positions"][joint_names.index("head")].astype(np.float64)
    joints = {n: tr["bind_joint_positions"][i].astype(np.float64) for i, n in enumerate(joint_names)}
    transfer_hair = tr["nat_hair"].astype(bool)
    n_orig = len(rest)
    mesh = nat.data
    if len(mesh.vertices) != n_orig:
        raise RuntimeError(f"Natalie has {len(mesh.vertices)} vertices, the dump {n_orig}")

    # The head's rest->bind move, exactly rigid on the vertices the transfer
    # bound to `head` alone.
    r_head, t_head = rigid_fit(rest[transfer_hair], bind[transfer_hair])
    by_head = rest @ r_head.T + t_head
    root_y_rest = float((r_head.T @ (head_joint_bind - t_head))[1] + ROOT_ABOVE_HEAD)
    seg = segment_braids(rest, dump["normals"].astype(np.float64), dump["albedo"], dump["triangles"],
                         transfer_hair, tr["face_vertex_indices"], root_y_rest)
    hair = seg["hair"]
    label0 = np.where(seg["braid_of"] >= 0, seg["braid_of"], np.where(hair, -2, -1))
    profiles = braid_profiles(seg, rest, bind, by_head)

    # Free the braids from the clothes they are welded to.
    basis_before = np.empty(n_orig * 3, np.float32)
    mesh.vertices.foreach_get("co", basis_before)
    key_deltas = []
    if mesh.shape_keys:
        for key in mesh.shape_keys.key_blocks[1:]:
            buf = np.empty(n_orig * 3, np.float32)
            key.data.foreach_get("co", buf)
            key_deltas.append(buf - basis_before)
    origin, face_label, cut_edges = split_by_label(mesh, label0)
    n = len(mesh.vertices)

    # Each vertex's label now follows its faces.
    loop_vert = np.empty(len(mesh.loops), int)
    mesh.loops.foreach_get("vertex_index", loop_vert)
    loop_total = np.empty(len(mesh.polygons), int)
    mesh.polygons.foreach_get("loop_total", loop_total)
    loop_face = np.repeat(np.arange(len(mesh.polygons)), loop_total)
    label = label0[origin].copy()
    touch_body = np.zeros(n, bool)
    touch_body[loop_vert[face_label[loop_face] == -1]] = True
    braid_face = face_label[loop_face] >= 0
    label[loop_vert[braid_face]] = face_label[loop_face[braid_face]]
    label[touch_body] = -1
    scalp_face = face_label[loop_face] == -2
    only_scalp = np.zeros(n, bool)
    only_scalp[loop_vert[scalp_face]] = True
    only_scalp &= ~touch_body & ~np.isin(np.arange(n), loop_vert[braid_face])
    label[only_scalp] = -2

    # Bind-pose positions per copy.
    co = bind[origin].copy()
    co[label == -2] = by_head[origin[label == -2]]
    s_rest = np.zeros(n)
    for b, prof in enumerate(profiles):
        mine = np.flatnonzero(label == b)
        s_rest[mine] = arc_length(prof, rest[origin[mine]])
        co[mine] = by_head[origin[mine]] + profile_at(prof, s_rest[mine])
    flat = co.astype(np.float32).reshape(-1)
    mesh.vertices.foreach_set("co", flat)
    if mesh.shape_keys:
        keys = mesh.shape_keys.key_blocks
        keys[0].data.foreach_set("co", flat)
        for key, delta in zip(keys[1:], key_deltas):
            key.data.foreach_set("co", flat + delta.reshape(-1, 3)[origin].reshape(-1))
    mesh.update()

    # Bones.
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    edit = rig.data.edit_bones
    chain_meta = []
    for b, prof in enumerate(profiles):
        name = f"braid_{b + 1:02d}"
        line = prof["line"]
        line_s = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        line_bind = line @ r_head.T + t_head + profile_at(prof, line_s)
        jts = chain_joints(line_bind)
        parent = edit["head"]
        bones = []
        for k in range(len(jts) - 1):
            bone = edit.new(f"{name}_{k}")
            bone.head, bone.tail = Vector(jts[k]), Vector(jts[k + 1])
            bone.roll = 0.0
            bone.parent = parent
            bone.use_connect = k > 0
            parent = bone
            bones.append(bone.name)
        tip = edit.new(f"{name}_tip")
        direction = Vector(jts[-1] - jts[-2]).normalized()
        tip.head, tip.tail = Vector(jts[-1]), Vector(jts[-1]) + direction * 0.01
        tip.parent = parent
        tip.use_connect = True
        bones.append(tip.name)
        members = np.flatnonzero(label == b)
        s_bind, dist = polyline_project(jts, co[members])
        s_bind[s_rest[members] <= 0.0] = 0.0
        radius = float(np.clip(np.median(dist), 0.004, 0.015)) if len(members) else 0.006
        chain_meta.append({"name": name, "bones": bones, "radius": round(radius, 5),
                           "_members": members, "_s": s_bind, "_joints": jts,
                           "_w": braid_weights(jts, s_bind)})
    bpy.ops.object.mode_set(mode="OBJECT")
    for meta in chain_meta:
        for bone_name in meta["bones"]:
            rig.data.bones[bone_name].use_deform = not bone_name.endswith("_tip")

    # Weights. Body copies of vertices the transfer bound to the head (or that
    # were hair) take the weights of the nearest true body vertex.
    groups = list(nat.vertex_groups)
    body_true = np.flatnonzero((label == -1) & ~hair[origin] & ~transfer_hair[origin])
    body_fix = np.flatnonzero((label == -1) & (hair[origin] | transfer_hair[origin]))
    donors = body_true[nearest(co[body_true], co[body_fix])] if len(body_fix) else np.zeros(0, int)
    donor_weights = []
    for d in donors:  # top four influences, renormalised
        pairs = sorted(((g.group, g.weight) for g in mesh.vertices[int(d)].groups if g.weight > 0),
                       key=lambda gw: -gw[1])[:4]
        total = sum(w for _, w in pairs) or 1.0
        donor_weights.append([(g, w / total) for g, w in pairs])
    reset = np.flatnonzero(label != -1).tolist() + body_fix.tolist()
    for group in groups:
        group.remove(reset)
    for v, pairs in zip(body_fix, donor_weights):
        for g, w in pairs:
            groups[g].add([int(v)], w, "REPLACE")
    head_group = nat.vertex_groups["head"]
    head_group.add(np.flatnonzero(label == -2).tolist(), 1.0, "REPLACE")
    for meta in chain_meta:
        w = meta["_w"]
        chain_groups = [head_group] + [nat.vertex_groups.new(name=b) for b in meta["bones"][:-1]]
        for col, group in enumerate(chain_groups):
            nz = np.flatnonzero(w[:, col] > 1e-4)
            values = np.round(w[nz, col], 4)
            for value in np.unique(values):
                group.add(meta["_members"][nz[values == value]].tolist(), float(value), "REPLACE")

    # Hair faces the bake painted with her clothes get a plain hair texel.
    albedo = dump["albedo"][origin]
    value = albedo.max(1)
    saturation = (value - albedo.min(1)) / np.maximum(value, 1e-6)
    colored = (saturation > 0.5) & (value > 0.2)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    hair_face = face_label != -1
    dark_hair = (label != -1) & (value < DARK_VALUE)
    face_dark = np.bincount(loop_face, weights=dark_hair[loop_vert], minlength=len(face_label)) == loop_total
    target = np.median(value[dark_hair])
    pick = np.flatnonzero(face_dark & hair_face)
    face_value = np.bincount(loop_face, weights=value[loop_vert], minlength=len(face_label)) / loop_total
    best = pick[np.argmin(np.abs(face_value[pick] - target))]
    hair_uv = uv[np.flatnonzero(loop_face == best)[0]].copy()
    face_colored = np.bincount(loop_face, weights=colored[loop_vert], minlength=len(face_label)) > 0
    repaint = hair_face & face_colored
    uv[repaint[loop_face]] = hair_uv
    mesh.uv_layers.active.data.foreach_set("uv", uv.reshape(-1))

    flags = mesh.attributes.get("natalie_hair") or mesh.attributes.new("natalie_hair", "BOOLEAN", "POINT")
    flags.data.foreach_set("value", label != -1)

    colliders = fit_colliders(rig, co, label == -1, joints)
    rig["natalieBraids"] = {
        "version": 1,
        "chains": [{k: v for k, v in m.items() if not k.startswith("_")} for m in chain_meta],
        "colliders": [{k: v for k, v in c.items() if not k.startswith("_")} for c in colliders],
        "params": PARAMS,
    }
    panel = {side: clothes_panel(nat, joints, np.r_[label == -1, np.ones(len(nat.data.vertices) - n, bool)],
                                 np.r_[dump["albedo"][origin], np.ones((len(nat.data.vertices) - n, 3))], side)
             for side in ("back", "front")}
    settle = settle_rest(rig, nat, chain_meta)
    return {
        "backPanel": panel,
        "braids": len(chain_meta),
        "settle": settle,
        "braidBones": sum(len(m["bones"]) - 1 for m in chain_meta),
        "tipBones": len(chain_meta),
        "segmentsPerBraid": [len(m["bones"]) - 1 for m in chain_meta],
        "colliders": len(colliders),
        "verticesBefore": n_orig,
        "verticesAfterSplit": n,
        "splitEdges": cut_edges,
        "braidVertices": int((label >= 0).sum()),
        "scalpHairVertices": int((label == -2).sum()),
        "bodyCopiesReweighted": int(len(body_fix)),
        "hairFacesRepainted": int(repaint.sum()),
        "rootRestY": round(root_y_rest, 4),
        "colliderPoints": {f"{c['bone']}#{i}": c["_points"] for i, c in enumerate(colliders)},
    }
