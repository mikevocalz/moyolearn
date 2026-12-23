// Natalie's arms, down, in the headset too.
//
// The file has two poses. Its nodes hold the relaxed stance every glTF renderer
// draws; its inverse binds hold the rigger's, arms out and 1.23 m across. Viro
// draws the second until something drives a bone, and nothing does yet, so the
// headset showed the rigger's. This skins the vertices into the first pose and
// re-derives the inverse binds from it. Every renderer then agrees.
//
// Edits in place: positions, normals and inverse binds. Topology, morphs,
// textures and nodes are untouched. It refuses to run twice.
//
//   node packages/avatar/tools/bake-xr-stance.mjs packages/avatar/assets/natalie-viro.glb
//
// SOT: packages/avatar/assets/natalie-viro.glb · packages/ui/xr/room-layout.ts
// SOT-KEYWORDS: natalie glb stance rest pose arms down bake skin inverse bind xr

import { Buffer } from 'node:buffer';
import { readFileSync, writeFileSync } from 'node:fs';

const MARK = 'moyo-xr-stance-1';

const file = process.argv[2];
if (!file) throw new Error('usage: bake-xr-stance.mjs <model.glb>');
const bytes = readFileSync(file);
const jsonLength = bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
if (gltf.asset.extras?.stance) throw new Error(`already baked: ${gltf.asset.extras.stance}`);
const bin = 20 + jsonLength + 8;

// ---- 4×4, column-major -------------------------------------------------------
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
};
const fromTRS = ({ translation: t = [0, 0, 0], rotation: q = [0, 0, 0, 1], scale: s = [1, 1, 1], matrix }) => {
  if (matrix) return matrix.slice();
  const [x, y, z, w] = q;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
};
/** Affine inverse. */
const invert = (m) => {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const r = [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
  const [tx, ty, tz] = [m[12], m[13], m[14]];
  return [
    r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0,
    -(r[0] * tx + r[3] * ty + r[6] * tz), -(r[1] * tx + r[4] * ty + r[7] * tz), -(r[2] * tx + r[5] * ty + r[8] * tz), 1,
  ];
};

// ---- the skeleton, as the nodes pose it --------------------------------------
const parent = new Map(gltf.nodes.flatMap((node, i) => (node.children ?? []).map((child) => [child, i])));
const worldOf = (index) => {
  const up = parent.get(index);
  const local = fromTRS(gltf.nodes[index]);
  return up === undefined ? local : mul(worldOf(up), local);
};
const skin = gltf.skins[0];
const posed = skin.joints.map(worldOf);

// ---- the vertices ------------------------------------------------------------
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function view(index) {
  const accessor = gltf.accessors[index];
  const buffer = gltf.bufferViews[accessor.bufferView];
  const size = { 5121: 1, 5123: 2, 5126: 4 }[accessor.componentType];
  const stride = buffer.byteStride ?? size * WIDTH[accessor.type];
  const start = bin + (buffer.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const at = (i, c) => start + i * stride + c * size;
  return {
    accessor,
    get: (i, c) => (size === 4 ? bytes.readFloatLE(at(i, c)) : size === 2 ? bytes.readUInt16LE(at(i, c)) : bytes[at(i, c)]),
    set: (i, c, v) => bytes.writeFloatLE(v, at(i, c)),
  };
}
const inverse = view(skin.inverseBindMatrices);
const delta = posed.map((m, i) => mul(m, Array.from({ length: 16 }, (_, c) => inverse.get(i, c))));

const done = new Set();
for (const primitive of gltf.meshes[0].primitives) {
  const { POSITION, NORMAL, JOINTS_0, WEIGHTS_0 } = primitive.attributes;
  if (done.has(POSITION)) continue;
  done.add(POSITION);
  const [position, normal, joints, weights] = [POSITION, NORMAL, JOINTS_0, WEIGHTS_0].map(view);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.accessor.count; i++) {
    const m = new Array(16).fill(0);
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const w = weights.get(i, k);
      total += w;
      if (w > 0) { const d = delta[joints.get(i, k)]; for (let e = 0; e < 16; e++) m[e] += d[e] * w; }
    }
    const p = [0, 1, 2].map((c) => position.get(i, c));
    const n = [0, 1, 2].map((c) => normal.get(i, c));
    const q = total > 0 ? [0, 1, 2].map((r) => (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) / total) : p;
    const u = total > 0 ? [0, 1, 2].map((r) => m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2]) : n;
    const length = Math.hypot(...u) || 1;
    for (let c = 0; c < 3; c++) {
      position.set(i, c, q[c]);
      normal.set(i, c, u[c] / length);
      const stored = Math.fround(q[c]);
      lo[c] = Math.min(lo[c], stored);
      hi[c] = Math.max(hi[c], stored);
    }
  }
  position.accessor.min = lo;
  position.accessor.max = hi;
  console.log(`${position.accessor.count} vertices, x ${lo[0].toFixed(3)}..${hi[0].toFixed(3)}`);
}
posed.forEach((m, i) => invert(m).forEach((v, c) => inverse.set(i, c, v)));

gltf.asset.extras = { ...gltf.asset.extras, stance: MARK };
const json = Buffer.from(JSON.stringify(gltf), 'utf8');
const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const head = Buffer.from(bytes.subarray(0, 20));
head.writeUInt32LE(padded.length, 12);
const out = Buffer.concat([head, padded, bytes.subarray(20 + jsonLength)]);
out.writeUInt32LE(out.length, 8);
writeFileSync(file, out);
console.log(`baked ${MARK}`);
