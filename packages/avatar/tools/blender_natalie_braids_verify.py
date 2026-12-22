"""Verify Natalie's braid rig: solver bake, collision counts, renders, GLB.

Runs headless on the .blend that blender_build_natalie_gnm.py saves (after
blender_natalie_braids.add_braids ran):

  blender -b --factory-startup --python blender_natalie_braids_verify.py -- \
    --blend OUT/natalie_gnm_body_v4.blend --glb OUT/natalie_gnm_body_v4.glb \
    --out-dir OUT/braids

1. Poses the GNM control bones through a 4 s test motion at 60 fps: head turn
   to +45 and -45 degrees, a 30 degree forward bend, a 30 degree side bend,
   both arms raised 75 degrees, then a 70 degree hip turn in 0.25 s that stops
   dead so the braids swing.
2. Runs the BRAID-CONTRACT solver (a line-for-line port of
   packages/avatar/src/braids.ts) on the `natalieBraids` block and bakes the
   braid bone rotations, with the control bone keys, into the action
   `NatalieBraidsTest`.
3. Per frame, for the solved braids and for braids held rigid on the head:
   (a) the deepest braid joint inside any collider, measured against
       collider radius + chain radius, and
   (b) how many braid vertices sit inside the rest of her mesh: the closest
       point on the non-hair surface has a normal facing away from the vertex
       (by more than 2 mm, within 6 cm of the surface).
4. Renders EEVEE stills, and with --glb checks the exported file: braid and
   tip joints present, `natalieBraids` in the armature node's extras, joint
   frames equal to Blender's bone frames (so collider points read the same in
   both), and every skin weight sum equal to 1.

Writes braids_report.json in --out-dir.

SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
SOT-KEYWORDS: natalie braids verification bake penetration renders glb
"""

from __future__ import annotations

import json
import math
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from blender_natalie_braids import BraidSolver, qinv, qmul  # noqa: E402

FPS = 60
SECONDS = 4.0
INSIDE_TOLERANCE = 0.002
INSIDE_REACH = 0.06
EPS = 1e-9


def parse_args() -> dict:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    return {k.lstrip("-").replace("-", "_"): v for k, v in zip(argv[::2], argv[1::2])}


# ------------------------------------------------------------ motion ----

def ease(keys, t):
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            return v0 + (v1 - v0) * (0.5 - 0.5 * math.cos(math.pi * u))
    return keys[-1][1]


MOTION = {
    "head_yaw": [(0.0, 0), (0.25, 0), (0.5, 45), (0.85, -45), (1.1, 0)],
    "bend_forward": [(1.1, 0), (1.4, 30), (1.7, 0)],
    "bend_side": [(1.7, 0), (2.0, 30), (2.3, 0)],
    "arms_up": [(2.3, 0), (2.65, 75), (3.0, 0)],
    "hip_yaw": [(3.0, 0), (3.25, 70), (4.0, 70)],
}


def control_pose(t: float) -> dict[str, Quaternion]:
    """Rotations in rig space (glTF axes: x her left, y up, z forward)."""
    v = {k: math.radians(ease(keys, t)) for k, keys in MOTION.items()}
    up, fwd, left = Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
    pose = {
        "neck": Quaternion(up, 0.4 * v["head_yaw"]),
        "head": Quaternion(up, 0.6 * v["head_yaw"]),
        "hips": Quaternion(up, v["hip_yaw"]),
        "left_arm": Quaternion(fwd, v["arms_up"]),
        "right_arm": Quaternion(fwd, -v["arms_up"]),
    }
    for bone in ("spine_1", "spine_2", "spine_3"):
        pose[bone] = Quaternion(left, v["bend_forward"] / 3) @ Quaternion(fwd, -v["bend_side"] / 3)
    return pose


def apply_control(rig, t: float) -> None:
    for name, q in control_pose(t).items():
        rest = rig.data.bones[name].matrix_local.to_quaternion()
        rig.pose.bones[name].rotation_quaternion = rest.inverted() @ q @ rest
    bpy.context.view_layer.update()
    rig.update_tag(refresh={"OBJECT", "DATA"})
    bpy.context.view_layer.update()


# ------------------------------------------------------- inside test ----

class InsideCounter:
    def __init__(self, nat, braid_vertices: np.ndarray, hair: np.ndarray):
        mesh = nat.data.copy()
        self.obj = bpy.data.objects.new("NatalieBraidProbe", mesh)
        bpy.context.scene.collection.objects.link(self.obj)
        if mesh.shape_keys:
            self.obj.shape_key_clear()
        self.obj.parent = nat.parent
        self.obj.matrix_parent_inverse = nat.matrix_parent_inverse.copy()
        mod = self.obj.modifiers.new("Armature", "ARMATURE")
        mod.object = nat.parent
        self.obj.hide_render = True
        mesh.calc_loop_triangles()
        tris = np.empty(len(mesh.loop_triangles) * 3, np.int32)
        mesh.loop_triangles.foreach_get("vertices", tris)
        tris = tris.reshape(-1, 3)
        self.body_tris = tris[~hair[tris].any(1)].tolist()
        self.braid = braid_vertices
        self.n = len(mesh.vertices)

    def coords(self):
        dg = bpy.context.evaluated_depsgraph_get()
        ev = self.obj.evaluated_get(dg)
        m = ev.to_mesh()
        co = np.empty(len(m.vertices) * 3, np.float32)
        m.vertices.foreach_get("co", co)
        ev.to_mesh_clear()
        return co.reshape(-1, 3)

    def count(self):
        co = self.coords()
        bvh = BVHTree.FromPolygons([tuple(v) for v in co], self.body_tris, all_triangles=True)
        inside = 0
        for p in co[self.braid]:
            hit = bvh.find_nearest(Vector(p), INSIDE_REACH)
            if hit[0] is None:
                continue
            loc, normal, _, _ = hit
            if (Vector(p) - loc).dot(normal) < -INSIDE_TOLERANCE:
                inside += 1
        return inside


# ------------------------------------------------------------ renders ----

def setup_camera(target, direction, ortho):
    data = bpy.data.cameras.get("BraidCam") or bpy.data.cameras.new("BraidCam")
    data.type = "ORTHO"
    data.ortho_scale = ortho
    cam = bpy.data.objects.get("BraidCam") or bpy.data.objects.new("BraidCam", data)
    if cam.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(target) + Vector(direction) * 3.0
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


VIEWS = {  # Blender world: z up, her front faces -y.
    "front": (0, -1, 0), "back": (0, 1, 0), "side": (1, 0, 0),
}


def render(path, view, target=(0, 0, 1.25), ortho=0.95):
    setup_camera(target, VIEWS[view], ortho)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return os.path.basename(path)


# --------------------------------------------------------------- GLB ----

def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    _, _, _ = struct.unpack_from("<III", data, 0)
    jlen, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20:20 + jlen])
    blen, _ = struct.unpack_from("<II", data, 20 + jlen)
    return gltf, data[28 + jlen:28 + jlen + blen]


def accessor(gltf, binary, index):
    acc = gltf["accessors"][index]
    view = gltf["bufferViews"][acc["bufferView"]]
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    dtype = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[acc["componentType"]]
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = view.get("byteStride", 0)
    itemsize = np.dtype(dtype).itemsize * comps
    if stride and stride != itemsize:
        raw = np.frombuffer(binary, np.uint8, count=stride * acc["count"], offset=start).reshape(acc["count"], stride)
        arr = raw[:, :itemsize].copy().view(dtype).reshape(acc["count"], comps)
    else:
        arr = np.frombuffer(binary, dtype, count=acc["count"] * comps, offset=start).reshape(acc["count"], comps)
    if acc.get("normalized"):
        arr = arr.astype(np.float64) / np.iinfo(dtype).max
    return arr


def node_matrix(node):
    if "matrix" in node:
        return np.array(node["matrix"]).reshape(4, 4).T
    t = node.get("translation", [0, 0, 0])
    x, y, z, w = node.get("rotation", [0, 0, 0, 1])
    s = node.get("scale", [1, 1, 1])
    r = np.array(Quaternion((w, x, y, z)).to_matrix())
    m = np.eye(4)
    m[:3, :3] = r * np.array(s)
    m[:3, 3] = t
    return m


def check_glb(path, rig) -> dict:
    gltf, binary = read_glb(path)
    nodes = gltf["nodes"]
    parent = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
    world = {}

    def wm(i):
        if i not in world:
            m = node_matrix(nodes[i])
            world[i] = wm(parent[i]) @ m if i in parent else m
        return world[i]

    by_name = {n.get("name"): i for i, n in enumerate(nodes)}
    carriers = [n for n in nodes if "natalieBraids" in n.get("extras", {})]
    extras = carriers[0]["extras"]["natalieBraids"] if carriers else None
    braid_nodes = [n for n in by_name if n and n.startswith("braid_")]
    # Joint frames in glTF vs Blender bone frames in rig space.
    worst = 0.0
    for name in ["head", "neck", "spine_1", "spine_2", "spine_3", "left_shoulder", "left_arm",
                 "right_arm", "left_elbow"] + [n for n in braid_nodes[:60]]:
        if name not in by_name:
            continue
        g = wm(by_name[name])
        b = np.array(rig.data.bones[name].matrix_local)
        worst = max(worst, float(np.abs(g - b).max()))
    sums_min, sums_max, verts, most, braid_verts, braid_foreign = 1.0, 1.0, 0, 0, 0, 0
    skin = gltf["skins"][0] if gltf.get("skins") else {"joints": []}
    joint_name = [nodes[j].get("name", "") for j in skin["joints"]]
    allowed = np.array([n == "head" or n.startswith("braid_") for n in joint_name] + [False])
    is_braid = np.array([n.startswith("braid_") for n in joint_name] + [False])
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            weight_sets = [accessor(gltf, binary, attrs[k]).astype(np.float64)
                           for k in sorted(k for k in attrs if k.startswith("WEIGHTS_"))]
            joint_sets = [accessor(gltf, binary, attrs[k]).astype(np.int64)
                          for k in sorted(k for k in attrs if k.startswith("JOINTS_"))]
            if not weight_sets:
                continue
            w = np.concatenate(weight_sets, 1)
            j = np.concatenate(joint_sets, 1)
            total = w.sum(1)
            sums_min = min(sums_min, float(total.min()))
            sums_max = max(sums_max, float(total.max()))
            verts += len(total)
            used = w > 1e-6
            most = max(most, int(used.sum(1).max()))
            on_braid = (used & is_braid[np.minimum(j, len(joint_name))]).any(1)
            foreign = used & ~allowed[np.minimum(j, len(joint_name))]
            braid_verts += int(on_braid.sum())
            braid_foreign += int((on_braid & foreign.any(1)).sum())
    skin_joints = sum(len(s["joints"]) for s in gltf.get("skins", []))
    # Blender's own importer must see the same chains and extras.
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    imported = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in imported if o.type == "ARMATURE")
    reimport = {
        "braidBones": sum(1 for b in arm.data.bones if b.name.startswith("braid_") and not b.name.endswith("_tip")),
        "tipBones": sum(1 for b in arm.data.bones if b.name.endswith("_tip")),
        "extrasChains": len(arm.get("natalieBraids", {}).get("chains", [])) if "natalieBraids" in arm
        else len(arm.data.get("natalieBraids", {}).get("chains", [])),
    }
    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    return {
        "reimport": reimport,
        "path": os.path.basename(path),
        "bytes": os.path.getsize(path),
        "skinJoints": skin_joints,
        "braidJointNodes": sum(1 for n in braid_nodes if not n.endswith("_tip")),
        "tipJointNodes": sum(1 for n in braid_nodes if n.endswith("_tip")),
        "extrasOnNode": carriers[0].get("name") if carriers else None,
        "extrasChains": len(extras["chains"]) if extras else 0,
        "extrasColliders": len(extras["colliders"]) if extras else 0,
        "jointFrameMaxDiffVsBlender": round(worst, 7),
        "skinnedVertices": verts,
        "weightSumMin": round(sums_min, 6),
        "weightSumMax": round(sums_max, 6),
        "maxInfluences": most,
        "braidVertices": braid_verts,
        "braidVerticesWithBodyInfluence": braid_foreign,
    }


# ------------------------------------------------------------- main ----

def main():
    args = parse_args()
    out = args["out_dir"]
    os.makedirs(out, exist_ok=True)
    started = time.time()
    bpy.ops.wm.open_mainfile(filepath=args["blend"])
    rig = bpy.data.objects["NatalieRig"]
    nat = bpy.data.objects["Natalie"]
    data = rig["natalieBraids"].to_dict()
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.resolution_x = scene.render.resolution_y = 900
    rig.hide_render = True

    braid_groups = {g.index for g in nat.vertex_groups if g.name.startswith("braid_")}
    n = len(nat.data.vertices)
    braid = np.zeros(n, bool)
    for v in nat.data.vertices:
        if any(g.group in braid_groups and g.weight > 0 for g in v.groups):
            braid[v.index] = True
    hair = braid.copy()
    if "natalie_hair" in nat.data.attributes:
        attr = nat.data.attributes["natalie_hair"]
        flags = np.zeros(n, bool)
        attr.data.foreach_get("value", flags)
        hair |= flags
    braid_vertices = np.flatnonzero(braid)
    allowed = {g.index for g in nat.vertex_groups if g.name == "head" or g.name.startswith("braid_")}
    deforming = {b.name for b in rig.data.bones if b.use_deform}
    deform_groups = {g.index for g in nat.vertex_groups if g.name in deforming}
    influences = {"maxPerVertex": 0, "maxPerBraidVertex": 0, "braidVerticesWithBodyInfluence": 0}
    for v in nat.data.vertices:
        used = [g for g in v.groups if g.group in deform_groups and g.weight > 1e-6]
        influences["maxPerVertex"] = max(influences["maxPerVertex"], len(used))
        if braid[v.index]:
            influences["maxPerBraidVertex"] = max(influences["maxPerBraidVertex"], len(used))
        if braid[v.index] and any(g.group not in allowed for g in used):
            influences["braidVerticesWithBodyInfluence"] += 1

    solver = BraidSolver(rig, data)
    counter = InsideCounter(nat, braid_vertices, hair)
    nat.hide_viewport = True

    frames = int(SECONDS * FPS)
    dt = 1.0 / FPS
    record = {"frame": [], "t": [], "penetrationMm": [], "penetrationRigidMm": [], "chainOverlapMm": [],
              "insideVertices": [], "insideVerticesRigid": []}
    solved = []
    for f in range(frames + 1):
        t = f * dt
        solver.write_pose(rest=True)
        apply_control(rig, t)
        solver.step(dt)
        rigid = solver.rigid_joints()
        record["penetrationRigidMm"].append(round(solver.penetration(rigid) * 1000, 2))
        record["penetrationMm"].append(round(solver.penetration(solver.joints) * 1000, 2))
        record["chainOverlapMm"].append(round(solver.chain_overlap(solver.joints) * 1000, 2))
        bpy.context.view_layer.update()
        record["insideVerticesRigid"].append(counter.count())
        solver.write_pose(rest=False)
        bpy.context.view_layer.update()
        record["insideVertices"].append(counter.count())
        record["frame"].append(f + 1)
        record["t"].append(round(t, 4))
        solved.append(solver.solved_local.copy())
        if f % 30 == 0:
            print(f"frame {f}: pen {record['penetrationMm'][-1]} / rigid {record['penetrationRigidMm'][-1]} mm, "
                  f"inside {record['insideVertices'][-1]} / rigid {record['insideVerticesRigid'][-1]}", flush=True)

    # Bake: control bones and solved braid bones into one action.
    action = bpy.data.actions.new("NatalieBraidsTest")
    rig.animation_data_create()
    rig.animation_data.action = action
    curves = {}

    def curve(bone, index):
        key = (bone, index)
        if key not in curves:
            path = f'pose.bones["{bone}"].rotation_quaternion'
            if hasattr(action, "fcurve_ensure_for_datablock"):
                curves[key] = action.fcurve_ensure_for_datablock(rig, path, index=index)
            else:
                curves[key] = action.fcurves.new(path, index=index, action_group=bone)
        return curves[key]

    tracks = {}
    for f in range(frames + 1):
        t = f * dt
        for name, q in control_pose(t).items():
            rest = rig.data.bones[name].matrix_local.to_quaternion()
            local = rest.inverted() @ q @ rest
            tracks.setdefault(name, []).append(tuple(local))
        for i, c in enumerate(data["chains"]):
            for k, name in enumerate(c["bones"][:-1]):
                basis = qmul(qinv(solver.rest_local[i, k][None]), solved[f][i, k][None])[0]
                tracks.setdefault(name, []).append(tuple(basis))
    for name, values in tracks.items():
        values = np.array(values)
        for index in range(4):
            fc = curve(name, index)
            fc.keyframe_points.add(len(values))
            co = np.stack([np.arange(1, len(values) + 1), values[:, index]], 1).astype(np.float32)
            fc.keyframe_points.foreach_set("co", co.reshape(-1))
            fc.keyframe_points.foreach_set("interpolation", np.full(len(values), 1, np.int32))  # LINEAR
            fc.update()
    rig.animation_data.action = None

    # Renders.
    bpy.data.objects.remove(counter.obj, do_unlink=True)
    nat.hide_viewport = False
    renders = {}

    def pose_frame(f, rest_braids):
        apply_control(rig, f * dt)
        if rest_braids:
            solver.write_pose(rest=True)
        else:
            solver.solved_local = solved[f]
            solver.write_pose(rest=False)
        bpy.context.view_layer.update()

    pose_frame(0, True)
    renders["rest_back"] = render(os.path.join(out, "natalie_braids_rest_back.png"), "back")
    swing = [int(3.25 * FPS), int(3.45 * FPS)]
    for label, f in zip("ab", swing):
        pose_frame(f, False)
        for view in ("front", "side"):
            renders[f"turn_{label}_{view}"] = render(os.path.join(out, f"natalie_braids_turn_{label}_{view}.png"), view)
    pose_frame(int(2.0 * FPS), False)
    renders["bend_side"] = render(os.path.join(out, "natalie_braids_bend_side.png"), "back")
    worst = int(np.argmax(record["insideVerticesRigid"]))
    view = "back"
    pose_frame(worst, True)
    renders["worst_rigid"] = render(os.path.join(out, "natalie_braids_worst_rigid.png"), view)
    pose_frame(worst, False)
    renders["worst_solved"] = render(os.path.join(out, "natalie_braids_worst_solved.png"), view)
    solver.write_pose(rest=True)
    apply_control(rig, 0.0)

    def summary(values):
        a = np.array(values, float)
        return {"max": float(a.max()), "mean": round(float(a.mean()), 2), "framesAboveZero": int((a > 0).sum())}

    report = {
        "blender": bpy.app.version_string,
        "motion": {"seconds": SECONDS, "fps": FPS, "keys": MOTION},
        "params": data["params"],
        "braids": len(data["chains"]),
        "braidBones": int(sum(len(c["bones"]) - 1 for c in data["chains"])),
        "tipBones": len(data["chains"]),
        "colliders": [{"bone": c["bone"], "radius": c["radius"]} for c in data["colliders"]],
        "braidVertices": int(len(braid_vertices)),
        "restFrame": {"insideVertices": record["insideVertices"][0], "insideVerticesRigid": record["insideVerticesRigid"][0]},
        "penetrationMm": summary(record["penetrationMm"]),
        "penetrationRigidMm": summary(record["penetrationRigidMm"]),
        "chainOverlapMm": summary(record["chainOverlapMm"]),
        "influences": influences,
        "insideVertices": summary(record["insideVertices"]),
        "insideVerticesRigid": summary(record["insideVerticesRigid"]),
        "worstRigidFrame": {"frame": worst + 1, "t": record["t"][worst],
                            "insideVerticesRigid": record["insideVerticesRigid"][worst],
                            "insideVertices": record["insideVertices"][worst]},
        "renders": renders,
        "perFrame": record,
    }
    if args.get("glb"):
        report["glb"] = check_glb(args["glb"], rig)
    if args.get("save_blend"):
        bpy.ops.wm.save_as_mainfile(filepath=args["save_blend"])
    report["seconds"] = round(time.time() - started, 1)
    with open(os.path.join(out, "braids_report.json"), "w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=1)
    print(json.dumps({k: v for k, v in report.items() if k != "perFrame"}, indent=1))


main()
