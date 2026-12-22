/**
 * The braid solver on a hand-built rig: a head bone with one five-bone braid
 * and a chest bone carrying one capsule. Bones follow Blender's export
 * convention (each bone along its local +Y). The tip comes from a
 * `braid_01_tip` leaf bone, or from a `tip` point when `tipAs` says so.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md §10
 * SOT-KEYWORDS: braids test verlet gravity capsule collision reduced motion extras validation
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import {
  BRAID_FIXED_STEP_S,
  NATALIE_BRAIDS_KEY,
  createBraidRig,
  findNatalieBraids,
  parseNatalieBraids,
  type BraidRig,
} from './braids.ts';

const SEGMENT = 0.06;
const BONES = 5;
const BRAID_RADIUS = 0.006;
const CHEST_RADIUS = 0.08;
const BONE_NAMES = Array.from({ length: BONES }, (_, index) => `braid_01_${index}`);
/** Surface contact may differ from the exact minimum by float error only. */
const FLOAT_TOLERANCE_M = 5e-5;

interface Fixture {
  root: THREE.Group;
  head: THREE.Bone;
  bones: THREE.Bone[];
}

/**
 * The braid's rest pose points along `restDirection` from a root on the back
 * of the head; the chest capsule runs along X under it.
 */
function buildFixture(
  restDirection: THREE.Vector3,
  stiffness: number,
  tipAs: 'bone' | 'point' = 'bone'
): Fixture {
  const root = new THREE.Group();
  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 1.5, 0);
  const chest = new THREE.Bone();
  chest.name = 'spine2';
  chest.position.set(0, 1.3, 0);
  root.add(head, chest);

  const bones: THREE.Bone[] = [];
  let parent: THREE.Object3D = head;
  for (const [index, name] of BONE_NAMES.entries()) {
    const bone = new THREE.Bone();
    bone.name = name;
    if (index === 0) {
      bone.position.set(0, 0, 0.02);
      bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), restDirection.clone().normalize());
    } else {
      bone.position.set(0, SEGMENT, 0);
    }
    parent.add(bone);
    bones.push(bone);
    parent = bone;
  }
  if (tipAs === 'bone') {
    const tip = new THREE.Bone();
    tip.name = 'braid_01_tip';
    tip.position.set(0, SEGMENT, 0);
    parent.add(tip);
  }

  root.userData[NATALIE_BRAIDS_KEY] = {
    version: 1,
    chains: [
      tipAs === 'bone'
        ? { name: 'braid_01', bones: [...BONE_NAMES, 'braid_01_tip'], radius: BRAID_RADIUS }
        : { name: 'braid_01', bones: BONE_NAMES, tip: [0, SEGMENT, 0], radius: BRAID_RADIUS },
    ],
    colliders: [{ bone: 'spine2', radius: CHEST_RADIUS, a: [-0.05, 0, 0], b: [0.45, 0, 0] }],
    params: { stiffness, damping: 0.12, gravity: [0, -9.81, 0], substeps: 2 },
  };
  root.updateMatrixWorld(true);
  return { root, head, bones };
}

function rigFor(fixture: Fixture): BraidRig {
  const braids = findNatalieBraids(fixture.root);
  assert.ok(braids);
  return createBraidRig(fixture.root, braids);
}

function joint(rig: BraidRig, index: number): THREE.Vector3 {
  return new THREE.Vector3().fromArray(rig.joints, index * 3);
}

function run(
  rig: BraidRig,
  seconds: number,
  beforeStep?: (t: number) => void,
  afterStep?: () => void
): void {
  const frames = Math.round(seconds / BRAID_FIXED_STEP_S);
  for (let frame = 0; frame <= frames; frame += 1) {
    beforeStep?.(frame * BRAID_FIXED_STEP_S);
    rig.step(BRAID_FIXED_STEP_S);
    afterStep?.();
  }
}

function assertSegmentLengths(rig: BraidRig): void {
  for (let index = 0; index < BONES; index += 1) {
    const length = joint(rig, index).distanceTo(joint(rig, index + 1));
    assert.ok(Math.abs(length - SEGMENT) < 1e-5, `segment ${index} is ${length} m, not ${SEGMENT}`);
  }
}

/** Distance from a point to the chest capsule's axis, in world space. */
function chestDistance(point: THREE.Vector3): number {
  const segment = new THREE.Line3(new THREE.Vector3(-0.05, 1.3, 0), new THREE.Vector3(0.45, 1.3, 0));
  return point.distanceTo(segment.closestPointToPoint(point, true, new THREE.Vector3()));
}

describe('braid solver', () => {
  for (const tipAs of ['bone', 'point'] as const) {
  it(`hangs a chain straight down under gravity and keeps its segment lengths (tip ${tipAs})`, () => {
    // Rest sideways, no stiffness and no collider in the way: gravity alone.
    const fixture = buildFixture(new THREE.Vector3(-1, 0, 0), 0, tipAs);
    fixture.root.userData[NATALIE_BRAIDS_KEY].colliders = [];
    const rig = rigFor(fixture);
    run(rig, 4);

    const root = joint(rig, 0);
    const tip = joint(rig, BONES);
    assert.ok(Math.abs(tip.x - root.x) < 0.005, `tip drifted ${tip.x - root.x} m in x`);
    assert.ok(Math.abs(tip.z - root.z) < 0.005, `tip drifted ${tip.z - root.z} m in z`);
    assert.ok(root.y - tip.y > BONES * SEGMENT * 0.99, `tip only ${root.y - tip.y} m below the root`);
    assertSegmentLengths(rig);

    // The bones carry the solve: each bone's world position is its joint.
    fixture.root.updateMatrixWorld(true);
    for (const [index, bone] of fixture.bones.entries()) {
      const world = bone.getWorldPosition(new THREE.Vector3());
      assert.ok(world.distanceTo(joint(rig, index)) < 1e-5, `bone ${index} is off its joint`);
    }
  });
  }

  it('keeps every joint outside the chest capsule on every frame of a 2 s head swing', () => {
    const fixture = buildFixture(new THREE.Vector3(1, 0, 0), 0.08);
    const rig = rigFor(fixture);
    const minimum = CHEST_RADIUS + BRAID_RADIUS;
    let deepest = Infinity;
    let touched = false;
    run(
      rig,
      2,
      (t) => {
        fixture.head.rotation.set(0.3 * Math.sin(5 * t), 0.6 * Math.sin(4 * t), 0.4 * Math.sin(7 * t));
        fixture.head.updateMatrixWorld(true);
      },
      () => {
        for (let index = 1; index <= BONES; index += 1) {
          const distance = chestDistance(joint(rig, index));
          deepest = Math.min(deepest, distance);
          if (distance < minimum + 1e-3) touched = true;
        }
      }
    );
    assert.ok(touched, 'the braid never reached the chest, so the test proves nothing');
    assert.ok(
      deepest >= minimum - FLOAT_TOLERANCE_M,
      `a joint dipped ${(minimum - deepest) * 1000} mm into the chest`
    );
    assertSegmentLengths(rig);
  });

  it('holds the exact rest pose under reduced motion', () => {
    const fixture = buildFixture(new THREE.Vector3(1, 0, 0), 0.08);
    const rest = fixture.bones.map((bone) => bone.quaternion.clone());
    const rig = rigFor(fixture);
    run(rig, 1, (t) => fixture.head.rotation.set(0, 0.8 * Math.sin(6 * t), 0));
    assert.ok(fixture.bones.some((bone, index) => !bone.quaternion.equals(rest[index] as THREE.Quaternion)));

    rig.step(BRAID_FIXED_STEP_S, 0);
    for (const [index, bone] of fixture.bones.entries()) {
      assert.deepEqual(bone.quaternion.toArray(), (rest[index] as THREE.Quaternion).toArray());
    }
  });

  it('survives dt spikes and garbage dt without producing NaN', () => {
    const fixture = buildFixture(new THREE.Vector3(1, 0, 0), 0.08);
    const rig = rigFor(fixture);
    rig.step(BRAID_FIXED_STEP_S);
    for (const dt of [30, Number.NaN, -1, Number.POSITIVE_INFINITY, 1e12, 0]) {
      fixture.head.rotation.y += 1;
      fixture.head.updateMatrixWorld(true);
      rig.step(dt);
    }
    assert.ok(rig.joints.every(Number.isFinite), 'a joint went non-finite');
    for (const bone of fixture.bones) {
      assert.ok(bone.quaternion.toArray().every(Number.isFinite), `${bone.name} went non-finite`);
    }
    assertSegmentLengths(rig);
  });
});

interface ChainSpec {
  root: THREE.Vector3;
  restDirection: THREE.Vector3;
}

/** Many braids on one head, each five 6 cm bones plus a tip bone. */
function buildBraids(
  specs: readonly ChainSpec[],
  colliders: readonly { bone: string; radius: number; a: number[]; b: number[] }[],
  stiffness: number
): Fixture & { chainRoots: THREE.Bone[] } {
  const root = new THREE.Group();
  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 1.5, 0);
  const chest = new THREE.Bone();
  chest.name = 'spine2';
  chest.position.set(0, 1.3, 0);
  root.add(head, chest);
  const chains = specs.map((spec, chainIndex) => {
    const name = `braid_${String(chainIndex + 1).padStart(2, '0')}`;
    let parent: THREE.Object3D = head;
    const names: string[] = [];
    for (let index = 0; index <= BONES; index += 1) {
      const bone = new THREE.Bone();
      bone.name = index === BONES ? `${name}_tip` : `${name}_${index}`;
      if (index === 0) {
        bone.position.copy(spec.root);
        bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), spec.restDirection.clone().normalize());
      } else {
        bone.position.set(0, SEGMENT, 0);
      }
      parent.add(bone);
      names.push(bone.name);
      parent = bone;
    }
    return { name, bones: names, radius: BRAID_RADIUS };
  });
  root.userData[NATALIE_BRAIDS_KEY] = {
    version: 1,
    chains,
    colliders,
    params: { stiffness, damping: 0.12, gravity: [0, -9.81, 0], substeps: 2 },
  };
  root.updateMatrixWorld(true);
  return { root, head, bones: [], chainRoots: [] };
}

describe('braid against braid', () => {
  it('keeps two braids swung into each other r_i + r_j apart on every frame', () => {
    // The rest pose spreads them 34 mm apart at the first joint and more below
    // it, so the bind distance never binds. With no stiffness, gravity drops
    // both straight down from roots 4 mm apart and the head roll swings them
    // through each other.
    const fixture = buildBraids(
      [
        { root: new THREE.Vector3(-0.002, 0, 0.02), restDirection: new THREE.Vector3(-0.3, -1, 0) },
        { root: new THREE.Vector3(0.002, 0, 0.02), restDirection: new THREE.Vector3(0.3, -1, 0) },
      ],
      [],
      0
    );
    const rig = rigFor(fixture);
    const minimum = 2 * BRAID_RADIUS;
    let closest = Infinity;
    run(
      rig,
      3,
      (t) => {
        fixture.head.rotation.set(0, 0, 0.6 * Math.sin(4 * t));
        fixture.head.updateMatrixWorld(true);
      },
      () => {
        for (let depth = 1; depth <= BONES; depth += 1) {
          closest = Math.min(closest, joint(rig, depth).distanceTo(joint(rig, BONES + 1 + depth)));
        }
      }
    );
    assert.ok(closest < minimum + 1e-3, `the braids never met (closest ${closest * 1000} mm)`);
    assert.ok(closest >= minimum - FLOAT_TOLERANCE_M, `the braids came within ${closest * 1000} mm`);
  });

  it('steps 93 braids within budget', (t) => {
    const specs: ChainSpec[] = [];
    for (let index = 0; index < 93; index += 1) {
      // A half ring over the back of the head, roots 5 mm apart in angle.
      const angle = Math.PI * (index / 92) - Math.PI / 2;
      const outward = new THREE.Vector3(Math.sin(angle), 0, -Math.cos(angle));
      specs.push({
        root: outward.clone().multiplyScalar(0.08).setY(0.02 * Math.cos(index)),
        restDirection: outward.clone().multiplyScalar(0.25).setY(-1),
      });
    }
    const capsule = (bone: string, radius: number, a: number[], b: number[]) => ({ bone, radius, a, b });
    const colliders = [
      capsule('spine2', 0.14, [-0.08, 0, 0], [0.08, 0, 0]),
      capsule('spine2', 0.11, [-0.18, 0.08, 0], [0.18, 0.08, 0]),
      capsule('spine2', 0.06, [-0.2, 0.1, 0], [-0.25, -0.15, 0]),
      capsule('spine2', 0.06, [0.2, 0.1, 0], [0.25, -0.15, 0]),
      capsule('spine2', 0.05, [0, 0.1, 0], [0, 0.2, 0]),
      capsule('head', 0.09, [0, 0, 0], [0, 0, 0]),
      capsule('spine2', 0.13, [-0.06, -0.15, 0], [0.06, -0.15, 0]),
      capsule('spine2', 0.12, [0, 0, -0.05], [0, -0.2, -0.05]),
    ];
    const fixture = buildBraids(specs, colliders, 0.08);
    const rig = rigFor(fixture);
    assert.equal(rig.chainCount, 93);
    const swing = (time: number) => {
      fixture.head.rotation.set(0.2 * Math.sin(3 * time), 0.6 * Math.sin(2 * time), 0.3 * Math.sin(5 * time));
      fixture.head.updateMatrixWorld(true);
    };
    run(rig, 1, swing);
    const frames = 600;
    const started = process.hrtime.bigint();
    for (let frame = 0; frame < frames; frame += 1) {
      swing(1 + frame * BRAID_FIXED_STEP_S);
      rig.step(BRAID_FIXED_STEP_S);
    }
    const msPerFrame = Number(process.hrtime.bigint() - started) / 1e6 / frames;
    t.diagnostic(`93 braids, ${rig.jointCount} joints, 8 capsules, 2 substeps: ${msPerFrame.toFixed(3)} ms per frame`);
    assert.ok(rig.joints.every(Number.isFinite));
    // Generous on purpose: this guards against an accidental O(n^2) blow-up
    // per joint, not against a slow or busy CI machine (1.96 ms in Node
    // with the whole suite running in parallel).
    assert.ok(msPerFrame < 10, `${msPerFrame} ms per frame`);
  });
});

describe('natalieBraids extras', () => {
  const valid = () => ({
    version: 1,
    chains: [{ name: 'braid_01', bones: ['braid_01_0', 'braid_01_1', 'braid_01_tip'], radius: 0.006 }],
    colliders: [{ bone: 'spine2', radius: 0.08, a: [0, 0, 0], b: [0, 0.12, 0] }],
    params: { stiffness: 0.08, damping: 0.12, gravity: [0, -9.81, 0], substeps: 2 },
  });
  const skeleton = new Set(['head', 'spine2', 'braid_01_0', 'braid_01_1', 'braid_01_tip']);

  it('accepts the contract example', () => {
    const braids = parseNatalieBraids(valid(), skeleton);
    assert.equal(braids.chains[0]?.bones.length, 3);
  });

  it('accepts a tip point in place of the tip bone', () => {
    const braids = parseNatalieBraids(
      { ...valid(), chains: [{ name: 'braid_01', bones: ['braid_01_0', 'braid_01_1'], tip: [0, 0.06, 0], radius: 0.006 }] },
      skeleton
    );
    assert.deepEqual(braids.chains[0]?.tip, [0, 0.06, 0]);
  });

  const cases: [string, (extras: ReturnType<typeof valid>) => unknown, RegExp][] = [
    ['a bad version', (e) => ({ ...e, version: 2 }), /version/],
    ['a non-finite radius', (e) => ({ ...e, chains: [{ ...e.chains[0], radius: Number.NaN }] }), /radius/],
    ['a non-finite gravity', (e) => ({ ...e, params: { ...e.params, gravity: [0, Infinity, 0] } }), /gravity/],
    ['an unknown chain bone', (e) => ({ ...e, chains: [{ ...e.chains[0], bones: ['braid_01_0', 'braid_01_1', 'braid_01_2', 'braid_01_tip'] }] }), /braid_01_2.*not in the skeleton/],
    ['an unknown collider bone', (e) => ({ ...e, colliders: [{ ...e.colliders[0], bone: 'spine9' }] }), /spine9/],
    ['bones out of order', (e) => ({ ...e, chains: [{ ...e.chains[0], bones: ['braid_01_1', 'braid_01_0'] }] }), /bones\[0\]/],
    ['zero substeps', (e) => ({ ...e, params: { ...e.params, substeps: 0 } }), /substeps/],
    ['damping above 1', (e) => ({ ...e, params: { ...e.params, damping: 1.5 } }), /damping/],
    ['no chains', (e) => ({ ...e, chains: [] }), /chains/],
    ['a chain with no tip bone and no tip point', (e) => ({ ...e, chains: [{ ...e.chains[0], bones: ['braid_01_0', 'braid_01_1'] }] }), /neither/],
    ['a non-finite tip point', (e) => ({ ...e, chains: [{ name: 'braid_01', bones: ['braid_01_0'], tip: [0, Number.NaN, 0], radius: 0.006 }] }), /tip/],
    ['a tip bone that is not last', (e) => ({ ...e, chains: [{ ...e.chains[0], bones: ['braid_01_0', 'braid_01_tip', 'braid_01_1'] }] }), /bones\[1\]/],
    ['not an object', () => 'braids', /root/],
  ];
  for (const [label, mutate, pattern] of cases) {
    it(`rejects ${label}`, () => {
      assert.throws(() => parseNatalieBraids(mutate(valid()), skeleton), pattern);
    });
  }

  it('rejects two nodes carrying the block', () => {
    const root = new THREE.Group();
    const other = new THREE.Object3D();
    root.add(other);
    root.userData[NATALIE_BRAIDS_KEY] = valid();
    other.userData[NATALIE_BRAIDS_KEY] = valid();
    assert.throws(() => findNatalieBraids(root), /2 nodes/);
  });

  it('returns null for an asset without a braid rig', () => {
    assert.equal(findNatalieBraids(new THREE.Group()), null);
  });
});
