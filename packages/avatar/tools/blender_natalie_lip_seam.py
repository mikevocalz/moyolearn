"""Open Natalie's lip seam, add a mouth bag, and put GNM's teeth and tongue in.

Her mouth in nat-two.glb is one closed, coarse surface with the lips painted
on, so GNM's jaw-open and mouth-open expressions used to stretch the paint.
blender_build_natalie_gnm.py calls `apply` after it has bound her mesh and
added the 383 expression shape keys. Inputs: the Natalie object and the
output of transfer_gnm_mouth_to_reference.py.

1. Lip line. Her face around GNM's mouth is projected to the front (bind
   frame: +y up, +z forward) and sampled from the baked texture at 0.2 mm.
   A dynamic-programming path follows the dark contact line between the
   upper and lower lip, with a small pull toward the geometric crease (where
   the smoothed surface depth is concave across the line). The corners are
   where the line's darkness against the lip above and below fades out.
2. Seam. The line becomes mesh edges: a vertex at each corner (the corner
   triangle is poked and its new vertex moved onto the corner), a vertex
   wherever the line crosses an edge, and an edge across each crossed
   triangle. Then the line's edges are split, corners stay joined. Every new
   vertex takes position, UV, skin weights and normal by linear
   interpolation, and seam vertices keep the pre-split normal as a custom
   normal, so the rest pose looks as before.
3. Expressions. Each face vertex in the mouth box gets its 383 deltas again
   from the closest point on GNM's upper skin if it lies above the line and
   GNM's lower skin if below. Inside the mouth the lookup first maps her
   mouth onto GNM's (corner to corner, lip line to lip line), so her painted
   mouth, 1.3 times GNM's width, parts along its full width.
4. Mouth bag. GNM's mouth sock (its pouch behind the lips) is placed behind
   her lips, 1.15 times the teeth's width so its walls clear the molars, its
   front widened to her corners, and bridged to her new lip borders. It
   takes GNM's own deltas, so its floor drops with the jaw. Its second
   material runs from her lip colour through dark-pink cheek tissue to a
   deep red throat.
5. Teeth, gums and tongue. GNM's own meshes, 1.25x wider at the incisors to
   fill her mouth, tapering to 0.86x at the molars so the back gums stay
   inside her jaw as it opens. They are placed so GNM's lip front lands on
   hers at her lip line, then moved up to 4 mm back until they sit 1.5 mm
   inside her skin (MouthPlacement). Skinned to `head` like GNM's. Upper
   teeth and gums never move. Lower teeth and gums take one rigid transform
   per expression key, fitted to GNM's jaw motion (GNM opens the jaw with
   expressions; it has no jaw joint). The tongue, narrowed to 0.9x so it
   sits inside the lower arch, rides with that transform and deforms only
   under GNM's tongue keys. Colour darkens with depth (a MouthShade colour
   attribute) so the back teeth read as inside the cavity.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: gnm body v4 natalie lip seam mouth bag teeth tongue blender
"""

from __future__ import annotations

import json
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

RES = 0.0002                    # front-projection sample spacing, metres
SEARCH = (0.045, 0.035)         # half-size of the sampled window around GNM's mouth
BAND = (-0.012, 0.004)          # lip line search band, relative to GNM's lip line height
CREASE_WEIGHT = 0.5             # pull of the geometric crease against texture darkness
CORNER_FRACTION = 0.3           # corner = line darkness below this share of the centre's
CORNER_PATIENCE = 25            # columns (5 mm) of faint line tolerated before a corner
SNAP = 0.03                     # crossings this close to an edge end use the existing vertex
FADE_START, FADE_END = 0.015, 0.03
CLEARANCE = 0.0015              # teeth and bag stay this far inside her skin
TEETH_WIDEN = 1.25             # x scale of GNM's teeth at the incisors
MOLAR_WIDEN = 0.86             # x scale at the back molars, so the back gums clear her jaw as it opens
TAPER_FRONT, TAPER_BACK = 0.012, 0.045  # depth behind GNM's lip front over which the x scale tapers
SHADE_BACK = 0.3               # colour left at the molars, relative to the incisors
CUTAWAY_X = 0.012              # side cutaway keeps her face left of this x (m, bind frame)
TONGUE_BAND = (0.001, 0.003)   # tongue dorsum eased into this depth below the lower incisor tips
TONGUE_KEY_RANGE = 2.0         # tongue keys never push it into the teeth between -2 and +2
TONGUE_CLEARANCE = 0.0005      # gap left when the tongue is moved out of the teeth
CLOSED_PAST = 0.0005           # lower incisors raised this far above rest = jaw pushed past shut
PENETRATION_REACH = 0.004      # how far find_nearest looks when testing for penetration
TONGUE_NARROW = 0.9            # x scale of GNM's tongue about the mouth centre
SOCK_SLACK = 1.15              # mouth bag width over the teeth's, so its walls clear the molars
PUSH_LIMIT = 0.004              # teeth move back at most this far behind GNM's lip-relative spot
HEAD_BONE = "head"


def _blur(a, sigma, axis):
    radius = int(3 * sigma) + 1
    kernel = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    pad = [(0, 0)] * a.ndim
    pad[axis] = (radius, radius)
    padded = np.pad(a, pad, mode="edge")
    return np.apply_along_axis(lambda v: np.convolve(v, kernel, mode="valid"), axis, padded)


def _base_color_image(obj):
    for slot in obj.material_slots:
        tree = slot.material.node_tree
        bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        link = bsdf.inputs["Base Color"].links
        if link and link[0].from_node.type == "TEX_IMAGE":
            return link[0].from_node.image
    raise RuntimeError("Natalie's material has no base colour image")


def front_projection(mesh, image, center):
    """Her surface around `center`, seen from the front: colour and depth."""
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3).astype(np.float64)
    tris = np.empty(len(mesh.polygons) * 3, np.int32)
    mesh.polygons.foreach_get("vertices", tris)
    tris = tris.reshape(-1, 3)
    starts = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get("loop_start", starts)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)

    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(height, width, 4)[..., :3]

    xs = np.arange(center[0] - SEARCH[0], center[0] + SEARCH[0], RES)
    ys = np.arange(center[1] - SEARCH[1], center[1] + SEARCH[1], RES)
    gx, gy = np.meshgrid(xs, ys)
    color = np.zeros(gx.shape + (3,), np.float32)
    depth = np.full(gx.shape, -np.inf)
    cen = co[tris].mean(1)
    normal_z = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])[:, 2]
    near = np.flatnonzero((np.abs(cen[:, 0] - center[0]) < SEARCH[0] + 0.01)
                          & (np.abs(cen[:, 1] - center[1]) < SEARCH[1] + 0.01)
                          & (cen[:, 2] > center[2] - 0.05) & (normal_z > 0))
    for f in near:
        a, b, c = co[tris[f]]
        det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(det) < 1e-14:
            continue
        l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / det
        l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / det
        l3 = 1 - l1 - l2
        z = l1 * a[2] + l2 * b[2] + l3 * c[2]
        hit = (l1 >= 0) & (l2 >= 0) & (l3 >= 0) & (z > depth)
        if not hit.any():
            continue
        loops = starts[f] + np.arange(3)
        t = l1[hit, None] * uv[loops[0]] + l2[hit, None] * uv[loops[1]] + l3[hit, None] * uv[loops[2]]
        px = np.clip((t[:, 0] * width).astype(int), 0, width - 1)
        py = np.clip((t[:, 1] * height).astype(int), 0, height - 1)
        color[hit] = pixels[py, px]
        depth[hit] = z[hit]
    del pixels
    return xs, ys, color, depth


def find_lip_line(mesh, image, gnm_corners, gnm_line):
    """Corner-to-corner lip contact line as (N, 3) bind-frame points."""
    center = gnm_corners.mean(0)
    xs, ys, color, depth = front_projection(mesh, image, center)
    lum = _blur(_blur(color.mean(2), 1.0, 0), 1.0, 1)
    z = np.where(np.isfinite(depth), depth, np.nan)
    z = np.nan_to_num(z, nan=np.nanmin(z))
    zs = _blur(_blur(z, 5.0, 0), 5.0, 1)
    k = 5
    concave = np.zeros_like(zs)
    concave[k:-k] = zs[2 * k:] + zs[:-2 * k] - 2 * zs[k:-k]

    gnm_y = float(np.interp(center[0], gnm_line[:, 0], gnm_line[:, 1]))
    r0 = int((gnm_y + BAND[0] - ys[0]) / RES)
    r1 = int((gnm_y + BAND[1] - ys[0]) / RES)
    band_l, band_c = lum[r0:r1], concave[r0:r1]
    cost = (band_l - band_l.mean()) / band_l.std() - CREASE_WEIGHT * (band_c - band_c.mean()) / band_c.std()
    rows, cols = cost.shape
    acc = cost[:, 0].copy()
    back = np.zeros((rows, cols), int)
    for j in range(1, cols):
        best = np.full(rows, np.inf)
        arg = np.zeros(rows, int)
        for step in (-1, 0, 1):
            shifted = np.full(rows, np.inf)
            src = np.arange(rows) - step
            ok = (src >= 0) & (src < rows)
            shifted[ok] = acc[src[ok]] + (0.3 if step else 0.0)
            better = shifted < best
            best[better] = shifted[better]
            arg[better] = src[better]
        acc = best + cost[:, j]
        back[:, j] = arg
    path = np.zeros(cols, int)
    path[-1] = int(np.argmin(acc))
    for j in range(cols - 1, 0, -1):
        path[j - 1] = back[path[j], j]
    path += r0

    # Corners: walk out from the middle while the line stays darker than the
    # lips above and below it.
    halo = 15
    contrast = np.array([lum[max(r - halo, 0):r + halo + 1, j].mean() - lum[r, j] for j, r in enumerate(path)])
    mid = int((center[0] - xs[0]) / RES)
    central = contrast[mid - cols // 5: mid + cols // 5]
    threshold = CORNER_FRACTION * float(np.median(central))

    def walk(direction):
        j, last, misses = mid, mid, 0
        while 0 < j < cols - 1 and misses < CORNER_PATIENCE:
            j += direction
            if contrast[j] >= threshold:
                last, misses = j, 0
            else:
                misses += 1
        return last

    def corner(end, inward):
        # The corner shadow is the darkest stretch near the end of the line;
        # the corner is where its darkness falls to half its peak.
        window = range(end, end + inward * CORNER_PATIENCE * 2, inward)
        peak = max(window, key=lambda j: contrast[j])
        j = peak
        while contrast[j - inward] >= 0.5 * contrast[peak] and j != end:
            j -= inward
        return j

    left, right = corner(walk(-1), 1), corner(walk(1), -1)
    seg = path[left:right + 1].astype(float)
    smooth = _blur(seg, 4.0, 0)
    smooth[0], smooth[-1] = seg[0], seg[-1]
    line_x = xs[left:right + 1]
    line_y = ys[0] + smooth * RES
    keep = np.arange(0, len(line_x), 2)
    if keep[-1] != len(line_x) - 1:
        keep = np.append(keep, len(line_x) - 1)
    line_z = np.array([depth[int(round(r)), left + i] for i, r in enumerate(smooth)])
    points = np.stack([line_x, line_y, line_z], 1)[keep]

    crease_rows = np.array([r0 + int(np.argmax(band_c[:, j])) for j in range(left, right + 1)])
    crease_offset = np.abs(crease_rows - smooth) * RES
    debug = {"color": color, "path_cols": np.arange(left, right + 1), "path_rows": smooth}
    stats = {
        "cornersMm": [[round(float(v) * 1000, 2) for v in points[0]], [round(float(v) * 1000, 2) for v in points[-1]]],
        "widthMm": round(float(points[-1, 0] - points[0, 0]) * 1000, 1),
        "points": len(points),
        "creaseOffsetMedianMm": round(float(np.median(crease_offset)) * 1000, 2),
        "contrastCentre": round(float(np.median(central)), 4),
        "lineColorSrgb": [round(float(c), 3) for c in color[np.round(smooth).astype(int), np.arange(left, right + 1)].mean(0)],
    }
    return points, stats, debug


def save_line_debug(path, debug):
    color = debug["color"].copy()
    rows = np.round(debug["path_rows"]).astype(int)
    color[rows, debug["path_cols"]] = (0.0, 1.0, 1.0)
    h, w, _ = color.shape
    img = bpy.data.images.new("lip_line_debug", w, h, alpha=False)
    rgba = np.concatenate([color, np.ones((h, w, 1), np.float32)], 2)
    img.pixels.foreach_set(rgba.reshape(-1))
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


class LineQuery:
    def __init__(self, points):
        self.p = points
        self.seg_a = points[:-1, :2]
        self.seg_d = points[1:, :2] - points[:-1, :2]
        lengths = np.linalg.norm(self.seg_d, axis=1)
        self.u = np.concatenate([[0.0], np.cumsum(lengths)]) / lengths.sum()

    def y_at(self, x):
        return float(np.interp(x, self.p[:, 0], self.p[:, 1]))

    def distance(self, q):
        rel = np.asarray(q[:2]) - self.seg_a
        t = np.clip((rel * self.seg_d).sum(1) / (self.seg_d ** 2).sum(1), 0, 1)
        d = np.linalg.norm(rel - t[:, None] * self.seg_d, axis=1)
        i = int(np.argmin(d))
        return float(d[i]), float(self.u[i] + t[i] * (self.u[i + 1] - self.u[i]))

    def crossing(self, a, b):
        """Fraction along 2D segment a->b where it crosses the line, or None."""
        d = np.asarray(b[:2]) - np.asarray(a[:2])
        e = self.seg_d
        w = self.seg_a - np.asarray(a[:2])
        den = d[0] * e[:, 1] - d[1] * e[:, 0]
        with np.errstate(divide="ignore", invalid="ignore"):
            s = (w[:, 0] * e[:, 1] - w[:, 1] * e[:, 0]) / den
            t = (w[:, 0] * d[1] - w[:, 1] * d[0]) / den
        hit = np.flatnonzero((np.abs(den) > 1e-14) & (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1))
        if len(hit) == 0:
            return None
        return float(s[hit[0]])


class Seam:
    """bmesh edits with explicit data interpolation for every new vertex."""

    def __init__(self, bm, deform_layer, uv_layer, normal_layer, normals):
        self.bm, self.deform, self.uv, self.nl, self.normals = bm, deform_layer, uv_layer, normal_layer, normals

    def mix(self, vert, sources, weights):
        vert.co = sum((s.co * w for s, w in zip(sources, weights)), Vector())
        n = sum((self.normals[s.index] * w for s, w in zip(sources, weights)), Vector())
        vert[self.nl] = n.normalized()
        groups = {}
        for s, w in zip(sources, weights):
            for g, value in s[self.deform].items():
                groups[g] = groups.get(g, 0.0) + value * w
        dv = vert[self.deform]
        dv.clear()
        for g, value in groups.items():
            if value > 1e-6:
                dv[g] = value


def cut_seam(bm, line, seam):
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    lo = line.p[:, :2].min(0) - 0.006
    hi = line.p[:, :2].max(0) + 0.006
    zmin = line.p[:, 2].min() - 0.02

    def in_region(face):
        c = face.calc_center_median()
        return face.normal.z > 0.05 and lo[0] < c.x < hi[0] and lo[1] < c.y < hi[1] and c.z > zmin

    path = set()
    corners = []
    for end in (line.p[0], line.p[-1]):
        best = None
        for face in bm.faces:
            if not in_region(face):
                continue
            a, b, c = (v.co for v in face.verts)
            det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y)
            if abs(det) < 1e-14:
                continue
            l1 = ((b.y - c.y) * (end[0] - c.x) + (c.x - b.x) * (end[1] - c.y)) / det
            l2 = ((c.y - a.y) * (end[0] - c.x) + (a.x - c.x) * (end[1] - c.y)) / det
            l3 = 1 - l1 - l2
            if min(l1, l2, l3) < -1e-9:
                continue
            z = l1 * a.z + l2 * b.z + l3 * c.z
            if best is None or z > best[0]:
                best = (z, face, (l1, l2, l3))
        _, face, bary = best
        sources = list(face.verts)
        uvs = {l.vert: l[seam.uv].uv.copy() for l in face.loops}
        poked = bmesh.ops.poke(bm, faces=[face])
        vert = poked["verts"][0]
        seam.mix(vert, sources, bary)
        for loop in vert.link_loops:
            loop[seam.uv].uv = sum((uvs[s] * w for s, w in zip(sources, bary)), Vector((0.0, 0.0)))
        corners.append(vert)
        path.add(vert)

    bm.verts.index_update()
    region_edges = {e for f in bm.faces if in_region(f) for e in f.edges}
    splits = []
    for edge in region_edges:
        if any(v in corners for v in edge.verts):
            continue
        a, b = edge.verts
        s = line.crossing(a.co, b.co)
        if s is None:
            continue
        if s < SNAP:
            path.add(a)
        elif s > 1 - SNAP:
            path.add(b)
        else:
            splits.append((edge, a, b, s))
    for edge, a, b, s in splits:
        _, vert = bmesh.utils.edge_split(edge, a, s)
        seam.mix(vert, (a, b), (1 - s, s))
        for loop in vert.link_loops:
            prev, nxt = loop.link_loop_prev, loop.link_loop_next
            la, lb = (prev, nxt) if prev.vert == a else (nxt, prev)
            loop[seam.uv].uv = la[seam.uv].uv.lerp(lb[seam.uv].uv, s)
        path.add(vert)

    changed = True
    while changed:
        changed = False
        for face in {f for v in path for f in v.link_faces}:
            on = [v for v in face.verts if v in path]
            pairs = [(p, q) for i, p in enumerate(on) for q in on[i + 1:]
                     if not any(e.other_vert(p) == q for e in p.link_edges)]
            pairs = [(line.distance((p.co + q.co) / 2)[0], p, q) for p, q in pairs]
            pairs = [t for t in pairs if t[0] < 0.0008]
            if pairs:
                _, p, q = min(pairs, key=lambda t: t[0])
                bmesh.utils.face_split(face, p, q)
                changed = True
                break
    big = [f for v in path for f in v.link_faces if len(f.verts) > 3]
    if big:
        bmesh.ops.triangulate(bm, faces=list(set(big)))
    chain = [e for v in path for e in v.link_edges
             if e.other_vert(v) in path and line.distance((e.verts[0].co + e.verts[1].co) / 2)[0] < 0.0006]
    chain = list(set(chain))
    return path, corners, chain


def side_of(line, co):
    return 1 if co.y > line.y_at(co.x) else -1


def rip(bm, path, corners, chain, line, id_layer):
    for i, v in enumerate(path):
        v[id_layer] = i + 1
    inner = [v for v in path if v not in corners]
    bmesh.ops.split_edges(bm, edges=chain, verts=inner, use_verts=True)
    upper, lower, pinched = [], [], []
    for v in [v for v in bm.verts if v[id_layer] > 0]:
        if v in corners:
            continue
        sides = {side_of(line, f.calc_center_median()) for f in v.link_faces}
        if sides == {1}:
            upper.append(v)
        elif sides == {-1}:
            lower.append(v)
        else:
            pinched.append(v)
    return upper, lower, pinched


class GnmSides:
    def __init__(self, mouth):
        self.v = [Vector(p) for p in mouth["region_vertices"]]
        self.mask = mouth["region_mask"]
        self.deltas = mouth["region_deltas"]  # (E, R, 3)
        self.faces = {1: mouth["region_upper_faces"], -1: mouth["region_lower_faces"]}
        self.trees = {s: BVHTree.FromPolygons(self.v, f.tolist()) for s, f in self.faces.items()}

    def deltas_at(self, point, side):
        loc, _, index, dist = self.trees[side].find_nearest(point)
        tri = self.faces[side][index]
        a, b, c = (self.v[i] for i in tri)
        bary = np.array(_barycentric(loc, a, b, c))
        mask_at = float(self.mask[tri] @ bary)
        if mask_at <= 0.01 or dist >= FADE_END:
            return None
        fade = mask_at * min(max((FADE_END - dist) / (FADE_END - FADE_START), 0.0), 1.0)
        return np.einsum("ekc,k->ec", self.deltas[:, tri], bary) * fade


def _barycentric(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11 = v0.dot(v0), v0.dot(v1), v1.dot(v1)
    d20, d21 = v2.dot(v0), v2.dot(v1)
    den = d00 * d11 - d01 * d01
    v = (d11 * d20 - d01 * d21) / den
    w = (d00 * d21 - d01 * d20) / den
    return max(1 - v - w, 0.0), max(v, 0.0), max(w, 0.0)


class MouthMap:
    """Maps her mouth onto GNM's for lookups, fading to identity outside it."""

    def __init__(self, line, gnm_corners, gnm_line):
        self.nl, self.nr = Vector(line.p[0]), Vector(line.p[-1])
        self.gl, self.gr = Vector(gnm_corners[0]), Vector(gnm_corners[1])
        self.nat_c = (self.nl + self.nr) / 2
        self.gnm_c = (self.gl + self.gr) / 2
        self.k = (self.gr.x - self.gl.x) / (self.nr.x - self.nl.x)
        self.half = (self.nr.x - self.nl.x) / 2
        self.line, self.gnm_line = line, gnm_line

    def weight(self, p):
        dx = abs(p.x - self.nat_c.x) - self.half
        dy = abs(p.y - self.line.y_at(p.x))
        wx = _smoothstep(0.02, 0.004, dx)
        wy = _smoothstep(0.025, 0.01, dy)
        return wx * wy

    def to_gnm(self, p):
        w = self.weight(p)
        x = self.gnm_c.x + (p.x - self.nat_c.x) * self.k
        y = float(np.interp(x, self.gnm_line[:, 0], self.gnm_line[:, 1])) + (p.y - self.line.y_at(p.x))
        z = p.z + (self.gnm_c.z - self.nat_c.z)
        return p.lerp(Vector((x, y, z)), w), w


def _smoothstep(edge0, edge1, x):
    t = min(max((x - edge0) / (edge1 - edge0), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def interior_texture(name, lip_srgb):
    """A 256x4 gradient for the mouth bag (u = depth): her lip-line colour at
    the lip border, so the bag's edge is invisible at rest, through dark-pink
    cheek and gum tissue to a deep red throat."""
    lip = np.where(np.asarray(lip_srgb) <= 0.04045, np.asarray(lip_srgb) / 12.92,
                   ((np.asarray(lip_srgb) + 0.055) / 1.055) ** 2.4)
    stops = np.array([[0.0, *(lip * 0.8)], [0.12, 0.30, 0.085, 0.085], [0.5, 0.17, 0.042, 0.048],
                      [1.0, 0.06, 0.012, 0.016]])
    u = np.linspace(0, 1, 256)
    rgb = np.stack([np.interp(u, stops[:, 0], stops[:, i]) for i in (1, 2, 3)], 1)
    px = np.concatenate([np.tile(rgb[None], (4, 1, 1)), np.ones((4, 256, 1))], 2).astype(np.float32)
    img = bpy.data.images.get(name) or bpy.data.images.new(name, 256, 4, alpha=False)
    img.colorspace_settings.name = "Linear Rec.709"
    img.pixels.foreach_set(px.reshape(-1))
    img.pack()
    return img


def textured_material(name, image, roughness):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Linear"
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def plain_material(name, rgb, roughness, subsurface=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    if subsurface:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
    return mat


MOUTH_SHADE = "MouthShade"


def shade_by_colour_attribute(mat):
    """Multiply the base colour by the mesh's MOUTH_SHADE colour attribute."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = MOUTH_SHADE
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    mix.inputs[6].default_value = bsdf.inputs["Base Color"].default_value
    links.new(attr.outputs["Color"], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])


class MouthPlacement:
    """Map from GNM's mouth to hers, widened in x only, then moved back.

    Her painted mouth is 1.32 times GNM's width. The teeth widen by
    TEETH_WIDEN in x at the incisors, tapering to GNM's own width at
    TAPER_BACK behind GNM's lip front, so the front teeth fill her mouth
    and the back gums stay inside her jaw. Height and depth keep GNM's
    size; the identity fit already matched GNM's skull to hers. Centre:
    midway between the lip corners, at the lip line height, at the lip
    front. The set then moves back, at most PUSH_LIMIT, until every vertex
    sits CLEARANCE inside her skin; vertices still outside after that are
    moved onto the inside of the closest skin.
    """

    def __init__(self, mouth, line, skin_tree):
        gl, gr = mouth["gnm_lip_corners"].astype(np.float64)
        gnm_line = mouth["gnm_lip_line"].astype(np.float64)
        gx = (gl[0] + gr[0]) / 2
        self.origin = np.array([gx, np.interp(gx, gnm_line[:, 0], gnm_line[:, 1]), float(mouth["gnm_lip_front_z"])])
        nx = (line.p[0, 0] + line.p[-1, 0]) / 2
        mid = int(np.argmin(np.abs(line.p[:, 0] - nx)))
        self.target = np.array([nx, line.y_at(nx), float(line.p[mid, 2])])
        self.width_ratio = (line.p[-1, 0] - line.p[0, 0]) / (gr[0] - gl[0])
        self.push = 0.0
        self.tree = skin_tree
        inner = mouth["inner_vertices"].astype(np.float64)
        while self.push < PUSH_LIMIT:
            if not any(_clearance_miss(skin_tree, p) > 0 for p in self(inner)[::2]):
                break
            self.push += 0.0005

    def widen(self, points):
        depth = self.origin[2] - np.asarray(points, np.float64)[..., 2]
        return MOLAR_WIDEN + (TEETH_WIDEN - MOLAR_WIDEN) * np.clip(1.0 - (depth - TAPER_FRONT) / (TAPER_BACK - TAPER_FRONT), 0.0, 1.0)

    def __call__(self, points):
        points = np.asarray(points, np.float64)
        out = self.target + (points - self.origin)
        out[..., 0] = self.target[0] + (points[..., 0] - self.origin[0]) * self.widen(points)
        out[..., 2] -= self.push
        return out

    def place_inside(self, points):
        """Placed points, with stragglers moved inside her skin; also their count."""
        out = self(points)
        moved = 0
        for i, p in enumerate(out):
            if _clearance_miss(self.tree, p) > 0:
                loc, normal, _, _ = self.tree.find_nearest(Vector(p))
                out[i] = np.array(loc - normal * (CLEARANCE * 4))  # room for the jaw to open
                moved += 1
        return out, moved


# A point is inside her head when a ray in each of these directions leaves
# through a surface facing along the ray: forward through the lips, out
# through either cheek, down through the chin.
PROBE_DIRECTIONS = (Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, -1, 0)))


def _clearance_miss(tree, p):
    """How far `p` is from sitting CLEARANCE inside her skin (<= 0 is fine)."""
    p = Vector(p)
    worst = -1.0
    for direction in PROBE_DIRECTIONS:
        loc, normal, _, dist = tree.ray_cast(p, direction)
        if loc is None or normal.dot(direction) <= 0:
            return CLEARANCE + 0.01
        worst = max(worst, CLEARANCE - dist)
    return worst


def apply(nat, mouth, transfer, expr_names, debug_png=None):
    """Split her lips, add the mouth bag and the teeth/tongue object."""
    mesh = nat.data
    image = _base_color_image(nat)
    gnm_corners = mouth["gnm_lip_corners"].astype(np.float64)
    gnm_line = mouth["gnm_lip_line"].astype(np.float64)
    points, line_stats, debug = find_lip_line(mesh, image, gnm_corners, gnm_line)
    if debug_png:
        save_line_debug(debug_png, debug)
    line = LineQuery(points)

    n0 = len(mesh.vertices)
    normals0 = np.empty(n0 * 3, np.float32)
    mesh.vertex_normals.foreach_get("vector", normals0)
    normals = [Vector(n) for n in normals0.reshape(-1, 3)]
    hair0 = transfer["nat_hair"]

    # bmesh writes vertex positions back into the active shape key; keep that
    # the basis so no expression key moves.
    nat.active_shape_key_index = 0
    bm = bmesh.new()
    bm.from_mesh(mesh)
    deform = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.active
    nl = bm.verts.layers.float_vector.new("lip_seam_normal")
    origin = bm.verts.layers.int.new("lip_seam_origin")
    seam_id = bm.verts.layers.int.new("lip_seam_id")
    marker = bm.verts.layers.int.new("lip_seam_track")
    for v in bm.verts:
        v[origin] = v.index + 1
    seam = Seam(bm, deform, uv, nl, normals)

    path, corners, chain = cut_seam(bm, line, seam)
    upper, lower, pinched = rip(bm, path, corners, chain, line, seam_id)
    for v in upper + lower:
        if v[origin] > 0:
            v[nl] = normals[v[origin] - 1]
    if pinched:
        raise RuntimeError(f"{len(pinched)} seam vertices still join both lips")

    # Side-specific deltas for every face vertex around the mouth.
    sides = GnmSides(mouth)
    mapping = MouthMap(line, gnm_corners, gnm_line)
    span = mapping.half + 0.018
    upper_set, lower_set = set(upper), set(lower)
    new_deltas = {}
    for v in bm.verts:
        p = v.co
        if abs(p.x - mapping.nat_c.x) > span or abs(p.y - line.y_at(p.x)) > 0.025:
            continue
        if p.z < mapping.nat_c.z - 0.025 or (v[origin] > 0 and hair0[v[origin] - 1]):
            continue
        q, w = mapping.to_gnm(p.copy())
        if v in corners:
            got = [sides.deltas_at(q, s) for s in (1, -1)]
            d = None if any(g is None for g in got) else (got[0] + got[1]) / 2
        else:
            side = 1 if v in upper_set else -1 if v in lower_set else side_of(line, p)
            d = sides.deltas_at(q, side)
        if d is None:
            d = np.zeros((len(expr_names), 3), np.float32)
        d = d.copy()
        d[:, 0] *= 1.0 + w * (1.0 / mapping.k - 1.0)
        new_deltas[v] = d

    # Mouth bag: GNM's sock behind her lips, bridged to her lip borders.
    skin_tree = BVHTree.FromBMesh(bm)
    place = MouthPlacement(mouth, line, skin_tree)
    gnm_c, nat_c = place.origin, place.target
    sock = mouth["sock_vertices"].astype(np.float64)
    # GNM's sock is narrower than GNM's back gums (its cheeks close the gap),
    # so an opaque bag would cut through the molars. Widen it SOCK_SLACK past
    # the teeth, and its front further to her lip corners, then pull any
    # vertex that ends up outside her face back inside.
    depth = gnm_c[2] - sock[:, 2]
    extra = max(place.width_ratio / TEETH_WIDEN, SOCK_SLACK)
    widen = SOCK_SLACK + (extra - SOCK_SLACK) * np.clip(1.0 - (depth - 0.004) / 0.012, 0.0, 1.0)
    base_widen = place.widen(sock)
    sock_pos = place(sock)
    sock_pos[:, 0] = nat_c[0] + (sock_pos[:, 0] - nat_c[0]) * widen
    moved_in = 0
    for i, p in enumerate(sock_pos):
        if _clearance_miss(skin_tree, p) > 0:
            loc, normal, _, _ = skin_tree.find_nearest(Vector(p))
            sock_pos[i] = np.array(loc - normal * CLEARANCE)
            moved_in += 1
    head_group = nat.vertex_groups[HEAD_BONE].index
    sock_verts = []
    for i, p in enumerate(sock_pos):
        v = bm.verts.new(Vector(p))
        v[deform][head_group] = 1.0
        v[nl] = Vector()
        d = mouth["sock_deltas"][:, i].astype(np.float64).copy()
        d[:, 0] *= widen[i] * base_widen[i]
        new_deltas[v] = d
        sock_verts.append(v)
    bm.verts.ensure_lookup_table()
    mat_bag = len(mesh.materials)
    bag_faces = []
    for tri in mouth["sock_triangles"]:
        f = bm.faces.new([sock_verts[i] for i in tri])
        bag_faces.append(f)

    loop_idx = list(mouth["sock_loop"])
    lx = [sock_pos[i][0] for i in loop_idx]
    i_left, i_right = int(np.argmin(lx)), int(np.argmax(lx))

    def walk(a, b, step):
        out, i = [a], a
        while i != b:
            i = (i + step) % len(loop_idx)
            out.append(i)
        return [sock_verts[loop_idx[j]] for j in out]

    chain_a, chain_b = walk(i_left, i_right, 1), walk(i_left, i_right, -1)
    if np.mean([v.co.y for v in chain_a]) > np.mean([v.co.y for v in chain_b]):
        sock_upper, sock_lower = chain_a, chain_b
    else:
        sock_upper, sock_lower = chain_b, chain_a

    def border(verts):
        # UV-seam duplicates share a position; bridge one of them.
        reps = {}
        for v in verts:
            reps.setdefault(_key(v.co), v)
        reps = sorted(reps.values(), key=lambda v: line.distance(v.co)[1])
        return [corners[0]] + reps + [corners[1]]

    def zipper(a, b):
        ua = _params(a)
        ub = _params(b)
        i = j = 0
        faces = []
        while i < len(a) - 1 or j < len(b) - 1:
            if j == len(b) - 1 or (i < len(a) - 1 and ua[i + 1] <= ub[j + 1]):
                faces.append(bm.faces.new((a[i], a[i + 1], b[j])))
                i += 1
            else:
                faces.append(bm.faces.new((a[i], b[j + 1], b[j])))
                j += 1
        return faces

    nat_upper, nat_lower = border(upper), border(lower)
    bridge = zipper(nat_upper, sock_upper) + zipper(nat_lower, sock_lower)
    bag_faces += bridge
    bm.normal_update()
    cavity = Vector(nat_c) - Vector((0.0, 0.0, 0.012 + place.push))
    for f in bridge:
        if f.normal.dot(cavity - f.calc_center_median()) < 0:
            f.normal_flip()
    sock_flip = sum(f.normal.dot(cavity - f.calc_center_median()) < 0 for f in bag_faces[:len(mouth["sock_triangles"])])
    if sock_flip > len(mouth["sock_triangles"]) / 2:
        for f in bag_faces[:len(mouth["sock_triangles"])]:
            f.normal_flip()
    deepest = max(float(gnm_c[2] - p[2]) for p in sock) or 1.0
    sock_u = {v: 0.18 + 0.82 * min(max((gnm_c[2] - sock[i, 2]) / deepest, 0.0), 1.0) for i, v in enumerate(sock_verts)}
    for f in bag_faces:
        f.material_index = mat_bag
        f.smooth = True
        for loop in f.loops:
            loop[uv].uv = (sock_u.get(loop.vert, 0.0), 0.5)
    border_edges = {e for f in bridge for e in f.edges if all(v[seam_id] > 0 for v in e.verts)}
    for e in border_edges:
        e.smooth = False

    tracked = {}
    for n, (v, d) in enumerate(new_deltas.items()):
        v[marker] = n + 1
        tracked[n + 1] = d
    split_pairs = len({_key(v.co) for v in upper} & {_key(v.co) for v in lower})
    bm.to_mesh(mesh)
    bm.free()

    mat = textured_material("MAT_Natalie_MouthInterior", interior_texture("T_Natalie_MouthInterior", line_stats["lineColorSrgb"]), 0.6)
    mesh.materials.append(mat)
    write_deltas(mesh, expr_names, tracked)
    set_custom_normals(mesh, mat_bag)

    teeth, teeth_moved = build_inner(nat, mouth, place, expr_names)
    for name in ("lip_seam_origin", "lip_seam_id", "lip_seam_track", "lip_seam_normal"):
        if name in mesh.attributes:
            mesh.attributes.remove(mesh.attributes[name])
    mesh.update()
    report = {
        "lipLine": line_stats,
        "seamVertices": len(path),
        "splitVertices": split_pairs,
        "upperBorderVertices": len(upper),
        "lowerBorderVertices": len(lower),
        "cornerVertices": len(corners),
        "seamEdges": len(chain),
        "verticesBefore": n0,
        "verticesAfter": len(mesh.vertices),
        "reDerivedDeltaVertices": len(new_deltas) - len(sock_verts),
        "mouthBagFaces": len(bag_faces),
        "mouthBagBridgeFaces": len(bridge),
        "mouthBagVerticesMovedInside": moved_in,
        "teethWidenX": {"incisors": TEETH_WIDEN, "molars": MOLAR_WIDEN, "fadesOutMmBehindLipFront": TAPER_BACK * 1000},
        "teethPushBackMm": round(place.push * 1000, 1),
        "innerVerticesMovedInside": teeth_moved,
        "innerObject": teeth.name,
        "innerVertices": len(teeth.data.vertices),
        "innerTriangles": len(teeth.data.polygons),
        "innerShapeKeys": len(teeth.data.shape_keys.key_blocks) - 1,
        "lowerJawRigidFitMaxErrorMm": teeth["lower_jaw_rigid_fit_max_error_mm"],
        "tongue": json.loads(teeth["tongue_report"]),
        "mouthWidthScale": round(1.0 / mapping.k, 3),
    }
    return teeth, report


def _key(co):
    return (round(co.x, 6), round(co.y, 6), round(co.z, 6))


def _params(chain):
    pts = np.array([v.co.x for v in chain])
    return (pts - pts[0]) / max(pts[-1] - pts[0], 1e-9)


def write_deltas(mesh, expr_names, tracked):
    keys = mesh.shape_keys.key_blocks
    n = len(mesh.vertices)
    marker = np.empty(n, np.int32)
    mesh.attributes["lip_seam_track"].data.foreach_get("value", marker)
    rows = np.flatnonzero(marker > 0)
    deltas = np.stack([tracked[int(m)] for m in marker[rows]], 1)  # (E, rows, 3)
    base = np.empty(n * 3, np.float32)
    mesh.vertices.foreach_get("co", base)
    base = base.reshape(-1, 3)
    co = np.empty(n * 3, np.float32)
    keys[0].data.foreach_set("co", base.reshape(-1))
    for e, name in enumerate(expr_names):
        key = keys[name]
        key.data.foreach_get("co", co)
        arr = co.reshape(-1, 3)
        arr[rows] = base[rows] + deltas[e]
        key.data.foreach_set("co", arr.reshape(-1))


def set_custom_normals(mesh, bag_material):
    n = len(mesh.vertices)
    stored = np.empty(n * 3, np.float32)
    mesh.attributes["lip_seam_normal"].data.foreach_get("vector", stored)
    stored = stored.reshape(-1, 3)
    loop_vert = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", loop_vert)
    poly_mat = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get("material_index", poly_mat)
    starts = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get("loop_start", starts)
    totals = np.empty(len(mesh.polygons), np.int32)
    mesh.polygons.foreach_get("loop_total", totals)
    loop_mat = np.repeat(poly_mat, totals)
    custom = stored[loop_vert].copy()
    custom[loop_mat == bag_material] = 0.0
    mesh.normals_split_custom_set(custom.tolist())


def _rigid_fit(src, dst):
    """Least-squares rotation and translation taking src onto dst (Kabsch)."""
    cs, cd = src.mean(0), dst.mean(0)
    u, _, vt = np.linalg.svd((src - cs).T @ (dst - cd))
    d = np.sign(np.linalg.det(vt.T @ u.T))
    rot = vt.T @ np.diag([1.0, 1.0, d]) @ u.T
    return rot, cd - cs @ rot.T


def lower_teeth(mouth):
    """Vertex indices of each lower tooth: connected pieces of the lower
    set's tooth triangles."""
    tris = mouth["inner_triangles"]
    bodies = mouth["inner_vertex_bodies"]
    tris = tris[(mouth["inner_face_parts"] == 0) & np.all(bodies[tris] == 1, 1)]
    parent = np.arange(len(bodies))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a, b, c in tris:
        parent[find(a)] = find(b)
        parent[find(b)] = find(c)
    used = np.unique(tris)
    roots = np.array([find(v) for v in used])
    return [used[roots == r] for r in np.unique(roots) if (roots == r).sum() > 20]


def occlusal_heights(inner, teeth_list):
    """Top of each lower tooth in the current pose, mm relative to the
    highest lower incisor, with the tooth's side and depth."""
    graph = bpy.context.evaluated_depsgraph_get()
    inner_eval = inner.evaluated_get(graph)
    mesh = inner_eval.to_mesh()
    co = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", co)
    inner_eval.to_mesh_clear()
    co = co.reshape(-1, 3)
    rows = [(co[t, 0].mean(), co[t, 2].mean(), co[t, 1].max()) for t in teeth_list]
    front = max(r[1] for r in rows)
    tip = max(r[2] for r in rows if r[1] > front - 0.006)
    return [{"xMm": round(x * 1000, 1), "depthMm": round((front - z) * 1000, 1),
             "topAboveIncisorTipsMm": round((y - tip) * 1000, 2)} for x, z, y in sorted(rows)]


def _penetration(tree, points):
    """Depth of each point inside the closed surfaces of `tree` (0 outside)."""
    depth = np.zeros(len(points))
    for i, p in enumerate(points):
        loc, normal, _, dist = tree.find_nearest(Vector(p), PENETRATION_REACH)
        if loc is not None and (Vector(p) - loc).dot(normal) < 0:
            depth[i] = dist
    return depth


def _cap_tongue(rest, delta, trees):
    """Tongue key positions with each vertex's delta scaled down until neither
    end of the key range, -TONGUE_KEY_RANGE or +TONGUE_KEY_RANGE, puts it
    inside the teeth or gums."""
    scale = np.ones(len(rest))
    for _ in range(8):
        bad = np.zeros(len(rest), bool)
        for value in (-TONGUE_KEY_RANGE, TONGUE_KEY_RANGE):
            posed = rest + value * scale[:, None] * delta
            bad |= (_penetration(trees[0], posed) > 0) | (_penetration(trees[1], posed) > 0)
        if not bad.any():
            break
        scale[bad] *= 0.6
    scale[bad] = 0.0
    return rest + scale[:, None] * delta


def build_inner(nat, mouth, place, expr_names):
    """GNM's teeth, gums and tongue as one skinned, shape-keyed object.

    Upper teeth and gums are rigid on `head` (no key moves them). Lower teeth
    and gums move rigidly per key. Only the tongue deforms.
    """
    bodies = mouth["inner_vertex_bodies"]
    lower, tongue = bodies == 1, bodies == 2
    # GNM's tongue edges lie over the lingual cusps of its lower molars;
    # narrowed, they sit inside the arch.
    gnm = mouth["inner_vertices"].astype(np.float64)
    gnm[tongue, 0] = place.origin[0] + (gnm[tongue, 0] - place.origin[0]) * TONGUE_NARROW
    verts, moved = place.place_inside(gnm)
    tris = mouth["inner_triangles"]
    mesh_pushed = set()
    # GNM's tongue fills the mouth up to the palate. Its dorsum is eased down
    # into a band 1 to 3 mm below the lower incisor tips (the lower teeth's
    # tops lie within 1.6 mm of that height at rest), so it fills the floor
    # between the molar rows without rising over them. It rides with the
    # jaw, so it keeps that height relative to the lower teeth.
    teeth_list = lower_teeth(mouth)
    tops = np.array([[verts[t, 2].mean(), verts[t, 1].max()] for t in teeth_list])
    incisor_tip = tops[tops[:, 0] > tops[:, 0].max() - 0.006, 1].max()
    base = np.full(tongue.sum(), incisor_tip - TONGUE_BAND[1])
    band = TONGUE_BAND[1] - TONGUE_BAND[0]
    above = verts[tongue, 1] > base
    eased = verts[tongue, 1].copy()
    eased[above] = base[above] + band * np.tanh((eased[above] - base[above]) / band)
    verts[tongue, 1] = eased
    trees = {body: BVHTree.FromPolygons(verts.tolist(), tris[np.all(bodies[tris] == body, 1)].tolist())
             for body in (0, 1)}
    # Lowered, the tongue tip dips behind the lower incisors and its sides
    # into the lingual slope of the lower gums: move those vertices out.
    tongue_ids = np.flatnonzero(tongue)
    for _ in range(3):
        for tree in trees.values():
            for i in tongue_ids[_penetration(tree, verts[tongue_ids]) > 0]:
                loc, normal, _, _ = tree.find_nearest(Vector(verts[i]), PENETRATION_REACH)
                verts[i] = np.array(loc + normal * TONGUE_CLEARANCE)
                mesh_pushed.add(int(i))
    mesh = bpy.data.meshes.new("NatalieMouth")
    mesh.from_pydata(verts.tolist(), [], tris.tolist())
    parts = [str(p) for p in mouth["inner_part_names"]]
    colours = {"teeth": ((0.80, 0.76, 0.66), 0.25, 0.0), "gums": ((0.48, 0.13, 0.13), 0.45, 0.1),
               "tongue": ((0.45, 0.12, 0.12), 0.55, 0.1)}
    for part in parts:
        rgb, rough, sss = colours[part]
        mat = plain_material(f"MAT_Natalie_{part.capitalize()}", rgb, rough, sss)
        shade_by_colour_attribute(mat)
        mesh.materials.append(mat)
    # Light falls off into the mouth: full colour at the incisors, SHADE_BACK
    # of it at the molars, so the back teeth read as inside a cavity.
    depth = place.origin[2] - gnm[:, 2]
    shade = 1.0 - (1.0 - SHADE_BACK) * np.clip((depth - 0.006) / 0.03, 0.0, 1.0)
    colours_attr = mesh.color_attributes.new(MOUTH_SHADE, "FLOAT_COLOR", "POINT")
    rgba = np.ones((len(shade), 4), np.float32)
    rgba[:, :3] = shade[:, None]
    colours_attr.data.foreach_set("color", rgba.ravel())
    mesh.polygons.foreach_set("material_index", mouth["inner_face_parts"].astype(np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(tris), bool))
    obj = bpy.data.objects.new("NatalieMouth", mesh)
    bpy.context.scene.collection.objects.link(obj)
    names = [g.name for g in nat.vertex_groups]
    deform_names = [n for n in names]
    groups = {}
    for v, (joints, values) in enumerate(zip(mouth["inner_weight_joints"], mouth["inner_weight_values"])):
        for j, w in zip(joints, values):
            if w > 1e-4:
                name = deform_names[int(j)]
                if name not in groups:
                    groups[name] = obj.vertex_groups.new(name=name)
                groups[name].add([v], float(w), "REPLACE")
    obj.shape_key_add(name="Basis", from_mix=False)
    moving = mouth["inner_moving_expressions"]
    rigid_error = 0.0
    worst = {"rest": max(_penetration(trees[1], verts[tongue]).max(), _penetration(trees[0], verts[tongue]).max()),
             "lower": 0.0, "upper": 0.0}
    worst_key = None
    closed_past = []
    incisor_verts = np.concatenate([t for t in teeth_list if verts[t, 2].mean() > tops[:, 0].max() - 0.006])
    for e, name in enumerate(expr_names):
        if not moving[e]:
            continue
        delta = mouth["inner_deltas"][e].astype(np.float64)
        delta[tongue, 0] *= TONGUE_NARROW
        moved_pts = verts.copy()
        # Lower teeth and gums: one rigid transform per key, fitted to where
        # GNM's own (slightly non-rigid) deltas put them in her mouth.
        target = place(gnm[lower] + delta[lower]) - place(gnm[lower]) + verts[lower]
        rot, trans = _rigid_fit(verts[lower], target)
        moved_pts[lower] = verts[lower] @ rot.T + trans
        rigid_error = max(rigid_error, float(np.abs(moved_pts[lower] - target).max()))
        # Tongue: carried by the jaw in jaw and lip keys, so the jaw never
        # drops out from under it; deformed by GNM's own tongue keys.
        if name.startswith("tongue"):
            moved_pts[tongue] = place(gnm[tongue] + delta[tongue]) - place(gnm[tongue]) + verts[tongue]
            moved_pts[tongue] = _cap_tongue(verts[tongue], moved_pts[tongue] - verts[tongue], trees)
        else:
            moved_pts[tongue] = verts[tongue] @ rot.T + trans
        for value in (-TONGUE_KEY_RANGE, TONGUE_KEY_RANGE):
            posed = verts + value * (moved_pts - verts)
            # Relative to the lower set, a jaw key is one affine map for both,
            # so tongue and lower teeth are tested in the lower set's own pose.
            lower_frame = verts[tongue] + value * (moved_pts[tongue] - verts[tongue]) if name.startswith("tongue") \
                else verts[tongue]
            worst["lower"] = max(worst["lower"], _penetration(trees[1], lower_frame).max())
            # A key value that raises the lower incisors above rest pushes the
            # jaw past shut, through the upper teeth; a real mouth cannot do
            # that, so those poses are listed and skipped.
            if (posed[incisor_verts, 1] - verts[incisor_verts, 1]).mean() > CLOSED_PAST:
                closed_past.append([name, value])
                continue
            upper_depth = _penetration(trees[0], posed[tongue]).max()
            if upper_depth > worst["upper"]:
                worst["upper"], worst_key = upper_depth, (name, value)
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", moved_pts.reshape(-1).astype(np.float32))
        key.slider_min, key.slider_max = -5.0, 5.0
    obj["lower_jaw_rigid_fit_max_error_mm"] = round(rigid_error * 1000, 3)
    obj["tongue_report"] = json.dumps({
        "dorsumBandBelowIncisorTipsMm": [TONGUE_BAND[0] * 1000, TONGUE_BAND[1] * 1000],
        "restVerticesMovedOutOfTeeth": len(mesh_pushed),
        "topBelowLowerIncisorTipsMm": round((incisor_tip - verts[tongue, 1].max()) * 1000, 2),
        "maxPenetrationMm": {k: round(float(v) * 1000, 3) for k, v in worst.items()},
        "keysTestedAt": [-TONGUE_KEY_RANGE, TONGUE_KEY_RANGE],
        "worstUpperKey": worst_key,
        "skippedJawPastShut": closed_past,
    })
    return obj, moved


# Mouth shots, picked from the 383 GNM components by what they do to GNM's
# own lips and teeth (transfer_gnm_mouth_to_reference.py measures them):
# lower_face_region_000 at -1 drops GNM's lower teeth 3.6 mm and parts its
# lips 3.0 mm (jaw open); lower_face_region_003 at -1 parts the lips 3.3 mm
# with the teeth still (mouth open); lower_face_region_001 at -1 lifts the
# lip corners 2.8 mm and widens the mouth 6.3 mm (smile).
MOUTH_SHOTS = {
    "neutral": {},
    "jaw_open": {"lower_face_region_000": -3.0},
    "open_wide": {"lower_face_region_000": -4.0, "lower_face_region_003": -2.0},
    "smile": {"lower_face_region_001": -2.5},
    "ah_front": {"lower_face_region_000": -2.5, "lower_face_region_003": -1.0},
    "ah_three_quarter": {"lower_face_region_000": -2.5, "lower_face_region_003": -1.0},
}


def mouth_target(report_line, rig):
    """World-space mouth centre from the lip line corners (bind frame)."""
    left, right = (Vector(c) / 1000.0 for c in report_line["cornersMm"])
    return rig.matrix_world @ ((left + right) / 2)


def mouth_camera(target, yaw_degrees, ortho=0.11, distance=0.6):
    data = bpy.data.cameras.get("MouthCam") or bpy.data.cameras.new("MouthCam")
    data.type = "ORTHO"
    data.ortho_scale = ortho
    obj = bpy.data.objects.get("MouthCam") or bpy.data.objects.new("MouthCam", data)
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    yaw = math.radians(yaw_degrees)
    obj.location = target + Vector((distance * math.sin(yaw), -distance * math.cos(yaw), 0.0))
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = obj
    return obj


def lip_pixel_box(camera, rig, report_line, margin_mm=(4.0, 8.0)):
    """Pixel rectangle around the lips in the current render, (x0, y0, x1, y1)."""
    from bpy_extras.object_utils import world_to_camera_view

    scene = bpy.context.scene
    left, right = (Vector(c) / 1000.0 for c in report_line["cornersMm"])
    mx, my = margin_mm[0] / 1000.0, margin_mm[1] / 1000.0
    corners = [left + Vector((-mx, -my, 0)), left + Vector((-mx, my, 0)),
               right + Vector((mx, -my, 0)), right + Vector((mx, my, 0))]
    w, h = scene.render.resolution_x, scene.render.resolution_y
    pts = [world_to_camera_view(scene, camera, rig.matrix_world @ c) for c in corners]
    xs = [p.x * w for p in pts]
    ys = [(1 - p.y) * h for p in pts]
    return int(min(xs)), int(min(ys)), int(math.ceil(max(xs))), int(math.ceil(max(ys)))


def max_pixel_delta(path_a, path_b, box):
    """Largest per-channel difference (0-255) inside `box`, plus the mean."""
    imgs = []
    for path in (path_a, path_b):
        img = bpy.data.images.load(path, check_existing=False)
        w, h = img.size
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        imgs.append(px.reshape(h, w, 4)[::-1, :, :3])
        bpy.data.images.remove(img)
    x0, y0, x1, y1 = box
    diff = np.abs(imgs[0][y0:y1, x0:x1] - imgs[1][y0:y1, x0:x1]) * 255.0
    return round(float(diff.max()), 2), round(float(diff.mean()), 4), int((diff.max(2) > 8).sum())


def render_to(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def count_outside_skin(nat, inner, vertices):
    """How many of `vertices` of `inner` sit outside her skin in the current pose.

    The mouth bag is left out of the test surface, so an open mouth has a hole
    at the lips; a vertex counts as outside only when the rays out through both
    cheeks and down through the chin all fail to leave through her skin.
    """
    graph = bpy.context.evaluated_depsgraph_get()
    skin_eval = nat.evaluated_get(graph)
    skin = skin_eval.to_mesh()
    bag = {i for i, m in enumerate(nat.data.materials) if m and m.name == "MAT_Natalie_MouthInterior"}
    tree = BVHTree.FromPolygons([v.co.copy() for v in skin.vertices],
                                [tuple(p.vertices) for p in skin.polygons if p.material_index not in bag])
    skin_eval.to_mesh_clear()
    inner_eval = inner.evaluated_get(graph)
    mesh = inner_eval.to_mesh()
    to_skin = nat.matrix_world.inverted() @ inner.matrix_world
    outside = 0
    for i in vertices:
        p = to_skin @ mesh.vertices[int(i)].co
        if all(hit is None or normal.dot(d) < 0
               for d in PROBE_DIRECTIONS[1:] for hit, normal, _, _ in [tree.ray_cast(p, d)]):
            outside += 1
    inner_eval.to_mesh_clear()
    return outside


def build_mouth(args, out, rig, nat, tr, expr_names, renders, set_expression):
    """Called by blender_build_natalie_gnm.py: seam, bag, teeth, mouth renders, report."""
    mouth = dict(np.load(args["mouth"]))
    rig.hide_render = True
    set_expression((nat,), {})  # new shape keys start at 1.0
    probe, _, _ = find_lip_line(nat.data, _base_color_image(nat),
                                mouth["gnm_lip_corners"].astype(np.float64),
                                mouth["gnm_lip_line"].astype(np.float64))
    corners = {"cornersMm": [[float(v) * 1000 for v in probe[0]], [float(v) * 1000 for v in probe[-1]]]}
    target = mouth_target(corners, rig)
    cam = mouth_camera(target, 0.0)
    bpy.context.view_layer.update()
    box = lip_pixel_box(cam, rig, corners)
    before = render_to(os.path.join(out, "natalie_mouth_neutral_before_seam.png"))

    teeth, report = apply(nat, mouth, tr, expr_names, debug_png=os.path.join(out, "natalie_lip_line.png"))
    teeth.parent = rig
    modifier = teeth.modifiers.new("Armature", "ARMATURE")
    modifier.object = rig
    faces = (nat, teeth)
    lower = np.flatnonzero(mouth["inner_vertex_bodies"] == 1)
    report["lowerJawVerticesOutsideSkin"] = {}
    report["lowerTeethOcclusalHeights"] = {}
    teeth_list = lower_teeth(mouth)
    for label, values in MOUTH_SHOTS.items():
        set_expression(faces, values)
        report["lowerJawVerticesOutsideSkin"][label] = count_outside_skin(nat, teeth, lower)
        if label in ("neutral", "ah_front"):
            report["lowerTeethOcclusalHeights"][label] = occlusal_heights(teeth, teeth_list)
        mouth_camera(target, 35.0 if label.endswith("three_quarter") else 0.0)
        renders[f"mouth_{label}"] = render_to(os.path.join(out, f"natalie_mouth_{label}.png"))
    # Side cutaway at "ah": her near (+x) cheek hidden so the lower arch
    # shows in profile.
    set_expression(faces, MOUTH_SHOTS["ah_front"])
    near = nat.vertex_groups.new(name="CutawayFar")
    near.add([v.index for v in nat.data.vertices if v.co.x < CUTAWAY_X], 1.0, "REPLACE")
    mask = nat.modifiers.new("Cutaway", "MASK")
    mask.vertex_group = near.name
    mouth_camera(target, 90.0, ortho=0.16)
    culling = [(m, m.use_backface_culling) for m in nat.data.materials if m]
    for m, _ in culling:
        m.use_backface_culling = False  # show the inside of her far cheek
    renders["mouth_ah_side_cutaway"] = render_to(os.path.join(out, "natalie_mouth_ah_side_cutaway.png"))
    for m, flag in culling:
        m.use_backface_culling = flag
    nat.modifiers.remove(mask)
    nat.vertex_groups.remove(near)
    set_expression(faces, {})
    peak, mean, over8 = max_pixel_delta(before, renders["mouth_neutral"], box)
    report["neutralLipRegion"] = {"box": list(box), "maxPixelDelta": peak, "meanPixelDelta": mean,
                                  "pixelsOver8": over8}
    report["mouthShots"] = MOUTH_SHOTS
    with open(os.path.join(out, "lip_seam_report.json"), "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2)
    return faces, report
