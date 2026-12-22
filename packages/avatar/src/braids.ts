/**
 * Natalie's braid dynamics. `nat-two.glb` carries one bone chain per braid
 * (`braid_{ii}_{j}`, root parented to the head bone) and a `natalieBraids`
 * block in the armature node's glTF extras: the chains, capsule colliders
 * fitted to her sweater, and the solver parameters. Without this module the
 * braids ride the head rigidly and cut through the sweater when she turns.
 *
 * The solver is the one in BRAID-CONTRACT.md, and the Blender verification
 * bake runs the same steps, so change both or neither. Per fixed substep, in
 * world space, one depth at a time from root to tip across every chain:
 *   1. the root joint follows the head bone;
 *   2. verlet with damping and gravity, then a blend by `stiffness` toward the
 *      rest direction in the parent segment's current frame;
 *   3a. joints at the same depth in two braids are pushed apart, half each,
 *      to at least min(bind distance, r_i + r_j), all pairs from the same
 *      positions (Jacobi);
 *   3. push out of every capsule to collider radius + chain radius;
 *   4. restore the segment length from the parent joint, then run 3a, 3 and
 *      4 once more, so a joint the length restore pulled back under a
 *      capsule or into another braid is pushed out again;
 *   5. the bone's local rotation is the one that takes its rest direction to
 *      the solved direction, in the parent's space.
 *
 * glTF stores bone heads only, so the last segment's tip comes from one of
 * two places: a non-deforming leaf bone `braid_{ii}_tip` listed last in
 * `bones`, or a `tip` point in the last bone's local space. A chain with
 * neither is rejected; a chain with both must have them agree.
 *
 * Where it plugs in: there is no GNM body runtime loader yet (doc 38 §6). When
 * one lands, it calls `findNatalieBraids(gltf.scene)` after the GLB loads and,
 * if that returns data, `createBraidRig(gltf.scene, data)`. Each frame, after
 * the pose writer has set the head and collider bones and before
 * `stage.render()`, it calls
 * `braids.step(dt, motionPolicy(mode).hairSwayScale)`, and `braids.reset()`
 * whenever the avatar is placed somewhere new.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md §10
 * SOT-KEYWORDS: braids hair chains verlet capsule colliders secondary motion natalieBraids extras reduced motion
 */

import * as THREE from 'three';

export const NATALIE_BRAIDS_KEY = 'natalieBraids';
export const NATALIE_BRAIDS_VERSION = 1;
/** The solver's fixed frame. Substeps divide it. */
export const BRAID_FIXED_STEP_S = 1 / 60;
/**
 * The longest frame the solver integrates. A tab that comes back from the
 * background reports a dt of seconds, and verlet fed that throws the braids
 * across the room; four fixed frames is as much catch-up as it gets.
 */
export const BRAID_MAX_FRAME_S = 4 * BRAID_FIXED_STEP_S;
const MAX_SUBSTEPS = 8;
const CHAIN_NAME = /^braid_\d{2}$/;
const BRAID_BONE = /^braid_\d{2}_(\d+|tip)$/;
/** How far a `tip` point may sit from the tip bone's head when both are given. */
const TIP_AGREEMENT_M = 1e-4;
const EPSILON = 1e-9;

export type Vec3Tuple = readonly [number, number, number];

export interface BraidChain {
  readonly name: string;
  /**
   * Root first. `bones[j]` is `${name}_${j}`, optionally followed by the
   * non-deforming `${name}_tip` leaf.
   */
  readonly bones: readonly string[];
  /** The braid tip in the last deforming bone's local space. */
  readonly tip: Vec3Tuple | null;
  /** Half-thickness of the braid, metres. */
  readonly radius: number;
}

/** A capsule in `bone`'s local space; a sphere when `a` equals `b`. */
export interface BraidCollider {
  readonly bone: string;
  readonly radius: number;
  readonly a: Vec3Tuple;
  readonly b: Vec3Tuple;
}

export interface BraidParams {
  readonly stiffness: number;
  readonly damping: number;
  readonly gravity: Vec3Tuple;
  readonly substeps: number;
}

export interface NatalieBraids {
  readonly version: typeof NATALIE_BRAIDS_VERSION;
  readonly chains: readonly BraidChain[];
  readonly colliders: readonly BraidCollider[];
  readonly params: BraidParams;
}

/* ---------------------------------------------------------- parsing ---- */

function fail(path: string, problem: string): never {
  throw new Error(`${NATALIE_BRAIDS_KEY}: ${path} ${problem}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'is not an object');
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(path, 'is not an array');
  return value;
}

function finite(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(path, `is not a finite number (${String(value)})`);
  }
  return value;
}

function inRange(value: unknown, path: string, min: number, max: number): number {
  const number = finite(value, path);
  if (number < min || number > max) fail(path, `${number} is outside [${min}, ${max}]`);
  return number;
}

function vec3(value: unknown, path: string): Vec3Tuple {
  const items = list(value, path);
  if (items.length !== 3) fail(path, `has ${items.length} components, not 3`);
  return Object.freeze([
    finite(items[0], `${path}[0]`),
    finite(items[1], `${path}[1]`),
    finite(items[2], `${path}[2]`),
  ] as const);
}

function parseChain(value: unknown, path: string): BraidChain {
  const chain = record(value, path);
  const name = chain.name;
  if (typeof name !== 'string' || !CHAIN_NAME.test(name)) {
    fail(`${path}.name`, `"${String(name)}" does not match braid_NN`);
  }
  const bones = list(chain.bones, `${path}.bones`);
  const hasTipBone = bones[bones.length - 1] === `${name}_tip`;
  const deforming = hasTipBone ? bones.length - 1 : bones.length;
  if (deforming < 1) fail(`${path}.bones`, 'has no deforming bone');
  bones.slice(0, deforming).forEach((bone, index) => {
    if (bone !== `${name}_${index}`) {
      fail(`${path}.bones[${index}]`, `"${String(bone)}" !== "${name}_${index}"`);
    }
  });
  const tip = chain.tip === undefined ? null : vec3(chain.tip, `${path}.tip`);
  if (!hasTipBone && tip === null) {
    fail(path, `has neither a ${name}_tip bone nor a tip point`);
  }
  if (tip !== null && !(Math.hypot(...tip) > EPSILON)) fail(`${path}.tip`, 'sits on the last bone\'s head');
  const radius = finite(chain.radius, `${path}.radius`);
  if (radius < 0) fail(`${path}.radius`, `${radius} is negative`);
  return Object.freeze({ name, bones: Object.freeze(bones as string[]), tip, radius });
}

function parseCollider(value: unknown, path: string): BraidCollider {
  const collider = record(value, path);
  const bone = collider.bone;
  if (typeof bone !== 'string' || bone.length === 0) fail(`${path}.bone`, 'is not a bone name');
  if (BRAID_BONE.test(bone)) fail(`${path}.bone`, `"${bone}" is a braid bone`);
  const radius = finite(collider.radius, `${path}.radius`);
  if (radius <= 0) fail(`${path}.radius`, `${radius} is not positive`);
  return Object.freeze({
    bone,
    radius,
    a: vec3(collider.a, `${path}.a`),
    b: vec3(collider.b, `${path}.b`),
  });
}

function parseParams(value: unknown): BraidParams {
  const params = record(value, 'params');
  const substeps = finite(params.substeps, 'params.substeps');
  if (!Number.isInteger(substeps) || substeps < 1 || substeps > MAX_SUBSTEPS) {
    fail('params.substeps', `${substeps} is not an integer in [1, ${MAX_SUBSTEPS}]`);
  }
  return Object.freeze({
    stiffness: inRange(params.stiffness, 'params.stiffness', 0, 1),
    damping: inRange(params.damping, 'params.damping', 0, 1),
    gravity: vec3(params.gravity, 'params.gravity'),
    substeps,
  });
}

/**
 * Validates a `natalieBraids` extras block and returns a frozen copy. With
 * `knownBones`, every chain bone and collider bone must be in it.
 */
export function parseNatalieBraids(
  extras: unknown,
  knownBones?: ReadonlySet<string>
): NatalieBraids {
  const root = record(extras, '(root)');
  if (root.version !== NATALIE_BRAIDS_VERSION) {
    fail('version', `${String(root.version)} !== ${NATALIE_BRAIDS_VERSION}`);
  }
  const chainItems = list(root.chains, 'chains');
  if (chainItems.length === 0) fail('chains', 'is empty');
  const chains = chainItems.map((chain, index) => parseChain(chain, `chains[${index}]`));
  const names = new Set<string>();
  for (const chain of chains) {
    if (names.has(chain.name)) fail('chains', `name "${chain.name}" appears twice`);
    names.add(chain.name);
  }
  const colliders = list(root.colliders, 'colliders').map((collider, index) =>
    parseCollider(collider, `colliders[${index}]`)
  );
  const params = parseParams(root.params);

  if (knownBones) {
    chains.forEach((chain, index) => {
      for (const bone of chain.bones) {
        if (!knownBones.has(bone)) fail(`chains[${index}]`, `bone "${bone}" is not in the skeleton`);
      }
    });
    colliders.forEach((collider, index) => {
      if (!knownBones.has(collider.bone)) {
        fail(`colliders[${index}].bone`, `"${collider.bone}" is not in the skeleton`);
      }
    });
  }

  return Object.freeze({
    version: NATALIE_BRAIDS_VERSION,
    chains: Object.freeze(chains),
    colliders: Object.freeze(colliders),
    params,
  });
}

function objectNames(root: THREE.Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((object) => {
    if (object.name) names.add(object.name);
  });
  return names;
}

/**
 * Finds the `natalieBraids` block GLTFLoader copied into `userData` and
 * validates it against the names in `root`. Returns null for an asset with no
 * braid rig; throws if two nodes carry one.
 */
export function findNatalieBraids(root: THREE.Object3D): NatalieBraids | null {
  const carriers: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (object.userData[NATALIE_BRAIDS_KEY] !== undefined) carriers.push(object);
  });
  if (carriers.length === 0) return null;
  if (carriers.length > 1) {
    throw new Error(
      `${NATALIE_BRAIDS_KEY}: found on ${carriers.length} nodes (${carriers.map((o) => o.name).join(', ')})`
    );
  }
  const [carrier] = carriers as [THREE.Object3D];
  return parseNatalieBraids(carrier.userData[NATALIE_BRAIDS_KEY], objectNames(root));
}

/* ----------------------------------------------------------- the rig ---- */

export interface BraidRig {
  readonly chainCount: number;
  readonly jointCount: number;
  /**
   * Solver state in world space, xyz per joint, chain by chain from root to
   * tip (bones + 1 joints per chain). Live; read it, don't write it.
   */
  readonly joints: Float32Array;
  /**
   * Advances the braids by `dt` seconds and writes the bone rotations. Call
   * after the head and collider bones are posed for the frame.
   * `motionScale` is the policy's `hairSwayScale`: 0 holds every braid at its
   * rest pose on the head, with no simulation.
   */
  step(dt: number, motionScale?: number): void;
  /** Drops all velocity. The next `step` starts from the rest pose. */
  reset(): void;
}

interface ChainState {
  readonly bones: readonly THREE.Bone[];
  readonly parentSlot: number;
  readonly jointStart: number;
  readonly radius: number;
  /** Root joint in the head bone's space. */
  readonly rootLocal: THREE.Vector3;
  /** Segment length per bone, in the bone's local units. */
  readonly lengths: readonly number[];
  readonly restLocal: readonly THREE.Quaternion[];
  /** Rest segment direction per bone, in the PARENT's space. Unit length. */
  readonly restDirInParent: readonly THREE.Vector3[];
  readonly solvedLocal: readonly THREE.Quaternion[];
  readonly prevRoot: THREE.Vector3;
  readonly curRoot: THREE.Vector3;
}

interface ColliderState {
  readonly object: THREE.Object3D;
  readonly radius: number;
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  readonly worldA: THREE.Vector3;
  readonly worldB: THREE.Vector3;
  worldRadius: number;
}

interface ParentSlot {
  readonly object: THREE.Object3D;
  readonly quaternion: THREE.Quaternion;
  scale: number;
}

function requireBone(root: THREE.Object3D, name: string): THREE.Bone {
  const object = root.getObjectByName(name);
  if (!object || !(object as THREE.Bone).isBone) {
    throw new Error(`${NATALIE_BRAIDS_KEY}: "${name}" is not a bone in the scene`);
  }
  return object as THREE.Bone;
}

function buildChain(
  root: THREE.Object3D,
  chain: BraidChain,
  parentSlotOf: (object: THREE.Object3D) => number,
  jointStart: number
): ChainState {
  const named = chain.bones.map((name) => requireBone(root, name));
  const tipBone = chain.bones[chain.bones.length - 1] === `${chain.name}_tip` ? named.pop() ?? null : null;
  const bones = named;
  const [first] = bones as [THREE.Bone];
  const last = bones[bones.length - 1] as THREE.Bone;
  if (tipBone && tipBone.parent !== last) {
    throw new Error(`${NATALIE_BRAIDS_KEY}: ${tipBone.name} is not parented to ${last.name}`);
  }
  if (tipBone && chain.tip && tipBone.position.distanceTo(new THREE.Vector3(...chain.tip)) > TIP_AGREEMENT_M) {
    throw new Error(`${NATALIE_BRAIDS_KEY}: ${chain.name} tip point and ${tipBone.name} disagree`);
  }
  // Where each segment ends, in its own bone's space: the next bone's head,
  // and for the last segment the tip.
  const ends = bones.map((_, index) =>
    index < bones.length - 1
      ? (bones[index + 1] as THREE.Bone).position
      : tipBone
        ? tipBone.position
        : new THREE.Vector3(...(chain.tip as Vec3Tuple))
  );
  const parent = first.parent;
  if (!parent || BRAID_BONE.test(parent.name)) {
    throw new Error(`${NATALIE_BRAIDS_KEY}: ${first.name} must be parented to the head bone`);
  }
  bones.forEach((bone, index) => {
    const expected = index === 0 ? parent : bones[index - 1];
    if (bone.parent !== expected) {
      throw new Error(`${NATALIE_BRAIDS_KEY}: ${bone.name} is not parented to ${expected?.name}`);
    }
  });

  const segmentInOwnSpace: THREE.Vector3[] = [];
  const lengths: number[] = [];
  ends.forEach((end, index) => {
    const length = end.length();
    if (!(length > EPSILON)) {
      throw new Error(`${NATALIE_BRAIDS_KEY}: segment ${index} of ${chain.name} has no length`);
    }
    segmentInOwnSpace.push(end.clone().divideScalar(length));
    lengths.push(length);
  });

  const restLocal = bones.map((bone) => bone.quaternion.clone());
  const restDirInParent = bones.map((_, index) =>
    (segmentInOwnSpace[index] as THREE.Vector3).clone().applyQuaternion(restLocal[index] as THREE.Quaternion)
  );

  return {
    bones,
    parentSlot: parentSlotOf(parent),
    jointStart,
    radius: chain.radius,
    rootLocal: first.position.clone(),
    lengths,
    restLocal,
    restDirInParent,
    solvedLocal: restLocal.map((quaternion) => quaternion.clone()),
    prevRoot: new THREE.Vector3(),
    curRoot: new THREE.Vector3(),
  };
}

/** Builds the braid rig from a loaded scene and its validated metadata. */
export function createBraidRig(root: THREE.Object3D, braids: NatalieBraids): BraidRig {
  const { stiffness, damping, substeps } = braids.params;
  const gravity = new THREE.Vector3(...braids.params.gravity);
  const keep = 1 - damping;

  const parents: ParentSlot[] = [];
  const parentSlotOf = (object: THREE.Object3D): number => {
    const found = parents.findIndex((slot) => slot.object === object);
    if (found >= 0) return found;
    parents.push({ object, quaternion: new THREE.Quaternion(), scale: 1 });
    return parents.length - 1;
  };

  const chains: ChainState[] = [];
  let jointCount = 0;
  for (const chain of braids.chains) {
    const state = buildChain(root, chain, parentSlotOf, jointCount);
    chains.push(state);
    jointCount += state.bones.length + 1;
  }

  const colliders: ColliderState[] = braids.colliders.map((collider) => {
    const object = root.getObjectByName(collider.bone);
    if (!object) throw new Error(`${NATALIE_BRAIDS_KEY}: collider bone "${collider.bone}" is not in the scene`);
    return {
      object,
      radius: collider.radius,
      a: new THREE.Vector3(...collider.a),
      b: new THREE.Vector3(...collider.b),
      worldA: new THREE.Vector3(),
      worldB: new THREE.Vector3(),
      worldRadius: collider.radius,
    };
  });

  const joints = new Float32Array(jointCount * 3);
  const previous = new Float32Array(jointCount * 3);
  const chainCount = chains.length;
  const maxBones = chains.reduce((most, chain) => Math.max(most, chain.bones.length), 0);
  /**
   * 3a's minimum distance per depth and chain pair (i < j), in parent-space
   * units: min(bind distance, r_i + r_j). 0 where either chain is too short.
   */
  const separation = new Float32Array(maxBones * chainCount * chainCount);

  // Scratch, reused by every step. Nothing below allocates.
  const position = new THREE.Vector3();
  const before = new THREE.Vector3();
  const parentJoint = new THREE.Vector3();
  const target = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const decomposedPosition = new THREE.Vector3();
  const decomposedScale = new THREE.Vector3();
  const frame = new THREE.Quaternion();
  const inverseFrame = new THREE.Quaternion();
  const delta = new THREE.Quaternion();

  let needsReset = true;
  let accumulator = 0;

  function readFrame(): void {
    for (const slot of parents) {
      slot.object.updateWorldMatrix(true, false);
      slot.object.matrixWorld.decompose(decomposedPosition, slot.quaternion, decomposedScale);
      slot.scale = slot.object.matrixWorld.getMaxScaleOnAxis();
    }
    for (const collider of colliders) {
      collider.object.updateWorldMatrix(true, false);
      const matrix = collider.object.matrixWorld;
      collider.worldA.copy(collider.a).applyMatrix4(matrix);
      collider.worldB.copy(collider.b).applyMatrix4(matrix);
      collider.worldRadius = collider.radius * matrix.getMaxScaleOnAxis();
    }
    for (const chain of chains) {
      const slot = parents[chain.parentSlot] as ParentSlot;
      chain.curRoot.copy(chain.rootLocal).applyMatrix4(slot.object.matrixWorld);
    }
  }

  /** Lays every chain out in its rest pose around the current head, with no velocity. */
  function seed(): void {
    for (const chain of chains) {
      const slot = parents[chain.parentSlot] as ParentSlot;
      frame.copy(slot.quaternion);
      position.copy(chain.curRoot);
      position.toArray(joints, chain.jointStart * 3);
      chain.bones.forEach((_, index) => {
        offset
          .copy(chain.restDirInParent[index] as THREE.Vector3)
          .applyQuaternion(frame)
          .multiplyScalar((chain.lengths[index] as number) * slot.scale);
        position.add(offset).toArray(joints, (chain.jointStart + index + 1) * 3);
        frame.multiply(chain.restLocal[index] as THREE.Quaternion);
        (chain.solvedLocal[index] as THREE.Quaternion).copy(chain.restLocal[index] as THREE.Quaternion);
      });
      chain.prevRoot.copy(chain.curRoot);
    }
    previous.set(joints);
  }

  function measureBindSeparation(): void {
    readFrame();
    seed();
    for (let depth = 1; depth <= maxBones; depth += 1) {
      const plane = (depth - 1) * chainCount * chainCount;
      for (let i = 0; i < chainCount; i += 1) {
        const first = chains[i] as ChainState;
        if (first.bones.length < depth) continue;
        position.fromArray(joints, (first.jointStart + depth) * 3);
        const scale = chainScale(first);
        for (let j = i + 1; j < chainCount; j += 1) {
          const second = chains[j] as ChainState;
          if (second.bones.length < depth) continue;
          const bind = position.distanceTo(before.fromArray(joints, (second.jointStart + depth) * 3)) / scale;
          separation[plane + i * chainCount + j] = Math.min(bind, first.radius + second.radius);
        }
      }
    }
  }

  function collide(point: THREE.Vector3, chainRadius: number, fallback: THREE.Vector3): void {
    for (const collider of colliders) {
      axis.subVectors(collider.worldB, collider.worldA);
      const axisLengthSq = axis.lengthSq();
      const along =
        axisLengthSq > EPSILON
          ? THREE.MathUtils.clamp(offset.subVectors(point, collider.worldA).dot(axis) / axisLengthSq, 0, 1)
          : 0;
      closest.copy(collider.worldA).addScaledVector(axis, along);
      const minimum = collider.worldRadius + chainRadius;
      offset.subVectors(point, closest);
      const distanceSq = offset.lengthSq();
      if (distanceSq >= minimum * minimum) continue;
      const distance = Math.sqrt(distanceSq);
      if (distance > EPSILON) {
        point.copy(closest).addScaledVector(offset, minimum / distance);
      } else {
        // Dead on the axis: leave toward the parent joint, which is outside.
        offset.subVectors(fallback, closest);
        if (offset.lengthSq() < EPSILON) offset.set(0, 1, 0);
        point.copy(closest).addScaledVector(offset.normalize(), minimum);
      }
    }
  }

  /** The parent segment's world rotation per chain, carried down the depths. */
  const chainFrames = chains.map(() => new THREE.Quaternion());
  /** Where stiffness alone would put each chain's joint at the current depth. */
  const targets = new Float32Array(chainCount * 3);
  /** Jacobi push per chain for the braid-vs-braid pass at one depth. */
  const corrections = new Float32Array(chainCount * 3);

  function chainScale(chain: ChainState): number {
    return (parents[chain.parentSlot] as ParentSlot).scale;
  }

  /**
   * 3a's broad phase: per depth, the chains in order along the axis their
   * joints spread widest on. The order carries over between frames, so the
   * insertion sort below usually moves only a few entries.
   */
  const sweepOrder = new Int32Array(maxBones * chainCount);
  for (let depth = 0; depth < maxBones; depth += 1) {
    for (let c = 0; c < chainCount; c += 1) sweepOrder[depth * chainCount + c] = c;
  }
  const sweepKey = new Float32Array(chainCount);
  /** No pair needs more than this apart, in parent-space units. */
  const widestSeparation = 2 * chains.reduce((most, chain) => Math.max(most, chain.radius), 0);

  function pushApart(lo: number, hi: number, depth: number, plane: number): void {
    const first = chains[lo] as ChainState;
    const minimum = (separation[plane + lo * chainCount + hi] as number) * chainScale(first);
    if (!(minimum > 0)) return;
    const at = (first.jointStart + depth) * 3;
    const other = ((chains[hi] as ChainState).jointStart + depth) * 3;
    let dx = (joints[other] as number) - (joints[at] as number);
    let dy = (joints[other + 1] as number) - (joints[at + 1] as number);
    let dz = (joints[other + 2] as number) - (joints[at + 2] as number);
    const distanceSq = dx * dx + dy * dy + dz * dz;
    if (distanceSq >= minimum * minimum) return;
    const distance = Math.sqrt(distanceSq);
    if (distance > EPSILON) {
      dx /= distance;
      dy /= distance;
      dz /= distance;
    } else {
      dx = 1;
      dy = 0;
      dz = 0;
    }
    const half = (minimum - distance) / 2;
    corrections[lo * 3] = (corrections[lo * 3] as number) - dx * half;
    corrections[lo * 3 + 1] = (corrections[lo * 3 + 1] as number) - dy * half;
    corrections[lo * 3 + 2] = (corrections[lo * 3 + 2] as number) - dz * half;
    corrections[hi * 3] = (corrections[hi * 3] as number) + dx * half;
    corrections[hi * 3 + 1] = (corrections[hi * 3 + 1] as number) + dy * half;
    corrections[hi * 3 + 2] = (corrections[hi * 3 + 2] as number) + dz * half;
  }

  /**
   * 3a. Joints at the same depth in two chains keep at least
   * min(bind distance, r_i + r_j) apart. Every pair reads the positions from
   * before the pass and the pushes, half to each joint, land together after.
   * Sweep and prune along one axis finds the candidate pairs. In the 93-braid
   * benchmark in braids.test.ts (Node, M-series Mac) all-pairs checked 4,278
   * pairs per depth and cost about 0.41 ms a frame; the sweep checks about
   * 540 and costs about 0.24 ms.
   */
  function separate(depth: number): void {
    corrections.fill(0);
    const plane = (depth - 1) * chainCount * chainCount;
    const offset = (depth - 1) * chainCount;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let maxScale = 0;
    for (let c = 0; c < chainCount; c += 1) {
      const chain = chains[c] as ChainState;
      if (chain.bones.length < depth) continue;
      const at = (chain.jointStart + depth) * 3;
      const x = joints[at] as number;
      const y = joints[at + 1] as number;
      const z = joints[at + 2] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      maxScale = Math.max(maxScale, chainScale(chain));
    }
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const spanZ = maxZ - minZ;
    const axisIndex = spanX >= spanY && spanX >= spanZ ? 0 : spanY >= spanZ ? 1 : 2;

    for (let c = 0; c < chainCount; c += 1) {
      const chain = chains[c] as ChainState;
      sweepKey[c] =
        chain.bones.length < depth ? Infinity : (joints[(chain.jointStart + depth) * 3 + axisIndex] as number);
    }
    for (let a = offset + 1; a < offset + chainCount; a += 1) {
      const moving = sweepOrder[a] as number;
      const key = sweepKey[moving] as number;
      let b = a - 1;
      while (b >= offset && (sweepKey[sweepOrder[b] as number] as number) > key) {
        sweepOrder[b + 1] = sweepOrder[b] as number;
        b -= 1;
      }
      sweepOrder[b + 1] = moving;
    }

    const reach = widestSeparation * maxScale;
    for (let a = offset; a < offset + chainCount; a += 1) {
      const i = sweepOrder[a] as number;
      const keyI = sweepKey[i] as number;
      if (keyI === Infinity) break;
      for (let b = a + 1; b < offset + chainCount; b += 1) {
        const j = sweepOrder[b] as number;
        if ((sweepKey[j] as number) - keyI > reach) break;
        if (i < j) pushApart(i, j, depth, plane);
        else pushApart(j, i, depth, plane);
      }
    }

    for (let i = 0; i < chainCount; i += 1) {
      const chain = chains[i] as ChainState;
      if (chain.bones.length < depth) continue;
      const at = (chain.jointStart + depth) * 3;
      for (let component = 0; component < 3; component += 1) {
        joints[at + component] = (joints[at + component] as number) + (corrections[i * 3 + component] as number);
      }
    }
  }

  /**
   * One fixed substep for every chain. Depth-major, because 3a couples the
   * chains at each depth: every joint at depth k is solved, separated,
   * collided and length-restored before any joint at depth k + 1 moves.
   */
  function substep(h: number, rootAlpha: number): void {
    const h2 = h * h;
    for (let c = 0; c < chainCount; c += 1) {
      const chain = chains[c] as ChainState;
      parentJoint.lerpVectors(chain.prevRoot, chain.curRoot, rootAlpha);
      parentJoint.toArray(joints, chain.jointStart * 3);
      parentJoint.toArray(previous, chain.jointStart * 3);
      (chainFrames[c] as THREE.Quaternion).copy((parents[chain.parentSlot] as ParentSlot).quaternion);
    }

    for (let bone = 0; bone < maxBones; bone += 1) {
      const depth = bone + 1;

      // 2. Verlet, then the pull toward rest in the parent segment's frame.
      for (let c = 0; c < chainCount; c += 1) {
        const chain = chains[c] as ChainState;
        if (bone >= chain.bones.length) continue;
        const at = (chain.jointStart + depth) * 3;
        const length = (chain.lengths[bone] as number) * chainScale(chain);
        parentJoint.fromArray(joints, at - 3);
        position.fromArray(joints, at);
        before.fromArray(previous, at);
        position.toArray(previous, at);
        position
          .addScaledVector(before.subVectors(position, before), keep)
          .addScaledVector(gravity, h2);
        target
          .copy(chain.restDirInParent[bone] as THREE.Vector3)
          .applyQuaternion(chainFrames[c] as THREE.Quaternion)
          .multiplyScalar(length)
          .add(parentJoint);
        target.toArray(targets, c * 3);
        position.lerp(target, stiffness).toArray(joints, at);
      }

      // 3a, 3 and 4, twice: apart from the other braids, out of every
      // capsule, then back to the segment length.
      for (let pass = 0; pass < 2; pass += 1) {
        separate(depth);
        for (let c = 0; c < chainCount; c += 1) {
          const chain = chains[c] as ChainState;
          if (bone >= chain.bones.length) continue;
          const at = (chain.jointStart + depth) * 3;
          const scale = chainScale(chain);
          const length = (chain.lengths[bone] as number) * scale;
          parentJoint.fromArray(joints, at - 3);
          position.fromArray(joints, at);
          collide(position, chain.radius * scale, parentJoint);
          offset.subVectors(position, parentJoint);
          const distance = offset.length();
          if (distance > EPSILON) {
            position.copy(parentJoint).addScaledVector(offset, length / distance);
          } else {
            position.fromArray(targets, c * 3);
          }
          position.toArray(joints, at);
        }
      }

      // 5. Rest direction to solved direction, in the parent's space.
      for (let c = 0; c < chainCount; c += 1) {
        const chain = chains[c] as ChainState;
        if (bone >= chain.bones.length) continue;
        const at = (chain.jointStart + depth) * 3;
        const frame = chainFrames[c] as THREE.Quaternion;
        parentJoint.fromArray(joints, at - 3);
        position.fromArray(joints, at);
        inverseFrame.copy(frame).invert();
        offset.subVectors(position, parentJoint).normalize().applyQuaternion(inverseFrame);
        const restDir = chain.restDirInParent[bone] as THREE.Vector3;
        const solved = chain.solvedLocal[bone] as THREE.Quaternion;
        solved.multiplyQuaternions(delta.setFromUnitVectors(restDir, offset), chain.restLocal[bone] as THREE.Quaternion);
        frame.multiply(solved);
      }
    }
  }

  measureBindSeparation();

  function writeBones(rest: boolean): void {
    for (const chain of chains) {
      const source = rest ? chain.restLocal : chain.solvedLocal;
      for (let index = 0; index < chain.bones.length; index += 1) {
        (chain.bones[index] as THREE.Bone).quaternion.copy(source[index] as THREE.Quaternion);
      }
    }
  }

  return {
    chainCount: chains.length,
    jointCount,
    joints,

    step(dt: number, motionScale = 1): void {
      if (!(motionScale > 0)) {
        writeBones(true);
        needsReset = true;
        accumulator = 0;
        return;
      }
      const frameDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, BRAID_MAX_FRAME_S) : 0;
      readFrame();
      if (needsReset) {
        seed();
        writeBones(true);
        needsReset = false;
        accumulator = 0;
        return;
      }

      accumulator += frameDt;
      const frames = Math.floor(accumulator / BRAID_FIXED_STEP_S);
      accumulator -= frames * BRAID_FIXED_STEP_S;
      if (frames === 0) return;

      const h = BRAID_FIXED_STEP_S / substeps;
      const total = frames * substeps;
      for (let sub = 1; sub <= total; sub += 1) {
        const rootAlpha = sub / total;
        substep(h, rootAlpha);
      }
      for (const chain of chains) chain.prevRoot.copy(chain.curRoot);
      writeBones(false);
    },

    reset(): void {
      needsReset = true;
      accumulator = 0;
    },
  };
}
