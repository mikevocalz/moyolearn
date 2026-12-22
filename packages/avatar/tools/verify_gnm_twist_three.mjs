/**
 * Poses Natalie's GNM GLB in three.js and compares the skinned vertices with
 * Blender's, so the runtime's twist-helper solve is checked against the
 * drivers it replaces.
 *
 *   node tools/verify_gnm_twist_three.mjs natalie_gnm_body_v4.glb twist_fixture.json
 *
 * twist_fixture.json comes from natalie_defect_sweep.py --twist-out: GNM's
 * `extreme` fixture (deep elbow/knee bends, 1.2 rad forearm and 0.8 rad thigh
 * twist) and Blender's posed positions for every 7th vertex. The tool loads
 * the GLB with three's GLTFLoader (images dropped: Node has no image
 * decoder), sets the 64 control joints, solves the 28 helpers with
 * solveGNMTwistHelpers, skins on the CPU and reports the error twice: with
 * the helpers and pose correctives solved, and with both left at rest as a
 * plain glTF load would.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
 * SOT-KEYWORDS: verify gnm twist helpers three.js gltf skinning parity untwisted
 */
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Quaternion, Vector3 } from 'three';
import {
  parseGNMPoseCorrectives,
  parseGNMTwistTable,
  solveGNMPoseCorrectives,
  solveGNMTwistHelpers,
} from '../src/gnm/body-v4-contract.ts';

const [glbPath, fixturePath] = process.argv.slice(2);
if (!glbPath || !fixturePath) {
  console.error('usage: verify_gnm_twist_three.mjs <glb> <twist_fixture.json>');
  process.exit(2);
}

function withoutImages(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buffer.subarray(20, 20 + jsonLength)));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const material of json.materials ?? []) {
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
    if (material.pbrMetallicRoughness) {
      delete material.pbrMetallicRoughness.baseColorTexture;
      delete material.pbrMetallicRoughness.metallicRoughnessTexture;
    }
  }
  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(encoded.length / 4) * 4;
  const rest = buffer.subarray(20 + jsonLength);
  const out = new Uint8Array(12 + 8 + padded + rest.length);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, 0x46546c67, true);
  outView.setUint32(4, 2, true);
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, padded, true);
  outView.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + padded);
  out.set(encoded, 20);
  out.set(rest, 20 + padded);
  return { arrayBuffer: out.buffer, json };
}

const { arrayBuffer, json } = withoutImages(new Uint8Array(readFileSync(glbPath)));
const gltf = await new Promise((resolve, reject) =>
  new GLTFLoader().parse(arrayBuffer, '', resolve, reject)
);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));

const rigNode = json.nodes.find((n) => n.extras && n.extras.gnm_twist_helpers);
const table = rigNode ? parseGNMTwistTable(rigNode.extras) : null;
const correctives = rigNode && rigNode.extras.gnm_pose_correctives ? parseGNMPoseCorrectives(rigNode.extras) : null;

let mesh = null;
gltf.scene.traverse((o) => {
  if (o.isSkinnedMesh && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) {
    mesh = o;
  }
});
const bones = new Map(mesh.skeleton.bones.map((b) => [b.name, b]));
const rest = new Map([...bones].map(([n, b]) => [n, b.quaternion.toArray()]));

function pose(solveHelpers) {
  for (const [n, b] of bones) b.quaternion.fromArray(rest.get(n));
  if (mesh.morphTargetInfluences) mesh.morphTargetInfluences.fill(0);
  fixture.jointNames.forEach((name, j) => {
    const [r0, r1, r2] = fixture.rotations[j];
    // GNM bone-aligned axis-angle in the Blender bone frame, which glTF
    // joints keep: (r0, r2, -r1), as gnm_rotation_to_blender.
    const axis = new Vector3(r0, r2, -r1);
    const angle = axis.length();
    const basis = angle > 1e-9 ? new Quaternion().setFromAxisAngle(axis.normalize(), angle) : new Quaternion();
    const bone = bones.get(name);
    bone.quaternion.fromArray(rest.get(name)).multiply(basis);
  });
  if (solveHelpers && table) {
    const solved = solveGNMTwistHelpers(
      table,
      (n) => bones.get(n).quaternion.toArray(),
      (n) => rest.get(n)
    );
    for (const [n, q] of solved) bones.get(n).quaternion.fromArray(q);
    if (correctives) {
      const weights = solveGNMPoseCorrectives(
        correctives,
        (n) => bones.get(n).quaternion.toArray(),
        (n) => rest.get(n)
      );
      for (const [name, value] of weights) {
        const index = mesh.morphTargetDictionary[name];
        if (index === undefined) throw new Error(`GLB has no morph ${name}`);
        mesh.morphTargetInfluences[index] = value;
      }
    }
  }
  gltf.scene.updateMatrixWorld(true);
  mesh.skeleton.update();
}

// Match fixture samples to GLB vertices by rest position (the GLB reorders and
// splits vertices; coincident copies share weights, so any copy will do).
pose(false);
for (const [n, b] of bones) b.quaternion.fromArray(rest.get(n));
gltf.scene.updateMatrixWorld(true);
mesh.skeleton.update();
const positions = mesh.geometry.attributes.position;
const lookup = new Map();
const v = new Vector3();
const key = (p) => p.map((x) => Math.round(x * 2e4)).join(',');
for (let i = 0; i < positions.count; i += 1) {
  mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
  lookup.set(key(v.toArray()), i);
}
const pairs = [];
// Blender's float32 positions and the GLB's can round to neighbouring cells,
// so look in the 27 cells around each sample and keep the closest vertex.
const cells = [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((c) => [a, b, c])));
fixture.rest.forEach((p, s) => {
  const base = p.map((x) => Math.round(x * 2e4));
  let best;
  let bestD = 2.5e-5;
  for (const off of cells) {
    const i = lookup.get(base.map((x, k) => x + off[k]).join(','));
    if (i === undefined) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    const d = v.distanceTo(new Vector3(...p));
    if (d < bestD) [best, bestD] = [i, d];
  }
  if (best !== undefined) pairs.push([s, best]);
});

function error(solveHelpers) {
  pose(solveHelpers);
  let max = 0;
  let sum = 0;
  for (const [s, i] of pairs) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    const e = v.distanceTo(new Vector3(...fixture.posed[s]));
    max = Math.max(max, e);
    sum += e;
  }
  return { maxMm: +(max * 1000).toFixed(3), meanMm: +((sum / pairs.length) * 1000).toFixed(4) };
}

const report = {
  glb: glbPath,
  twistTable: table ? table.helpers.length : 0,
  poseCorrectives: correctives ? correctives.correctives.length : 0,
  matchedSamples: pairs.length,
  samples: fixture.rest.length,
  helpersSolved: error(true),
  helpersAtRest: error(false),
};
console.log(JSON.stringify(report, null, 2));
if (!table || report.helpersSolved.maxMm > 1.0 || pairs.length < 0.9 * fixture.rest.length) {
  process.exit(1);
}
