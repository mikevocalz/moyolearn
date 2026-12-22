/**
 * GNM Body v4 metadata and parameter contracts for Natalie's unified avatar.
 *
 * This module intentionally does not implement Google's forward model. The
 * authoritative geometry/rig evaluator remains the versioned GNM Python model
 * used by the offline fitting/export pipeline; this contract protects the
 * interchange boundary consumed by Moyo.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
 * SOT-KEYWORDS: gnm body v4 identity expression joints deformation rig manifest
 */

export const GNM_BODY_V4 = Object.freeze({
  version: '4.0',
  variant: 'BODY',
  vertices: 37_105,
  quads: 37_000,
  triangles: 74_000,
  identityDim: 352,
  expressionDim: 383,
  controlJointCount: 64,
  deformationJointCount: 88,
  poseDofs: 195,
  poseFrame: 'BONE_ALIGNED',
} as const);

export interface GNMBodyV4RuntimeMeta {
  version: string;
  variant: string;
  numVertices: number;
  numQuads: number;
  numTriangles: number;
  identityDim: number;
  expressionDim: number;
  numControlJoints: number;
  numDeformationJoints: number;
  poseDofs: number;
  rotationFrame: string;
  hasPoseCorrectives: boolean;
}

export interface GNMBodyV4Pose {
  rotations: Float32Array;
  translation: Float32Array;
}

const IDENTITY_REGIONS = Object.freeze({
  skeletalScale: 61,
  residualBody: 100,
  face: 100,
  teethAndGums: 80,
  hands: 8,
  eyeballs: 3,
});

const EXPRESSION_REGIONS = Object.freeze({
  leftEye: 100,
  rightEye: 100,
  lowerFace: 150,
  tongue: 32,
  pupil: 1,
});

function assertFiniteVector(
  values: ArrayLike<number>,
  expectedLength: number,
  label: string
): void {
  if (values.length !== expectedLength) {
    throw new Error(
      `${label} length ${values.length} !== expected ${expectedLength}`
    );
  }
  for (let index = 0; index < values.length; index += 1) {
    if (!Number.isFinite(values[index])) {
      throw new Error(`${label} contains a non-finite value at ${index}`);
    }
  }
}

/** Fails closed if a runtime asset is not the documented GNM Body v4 model. */
export function assertGNMBodyV4Meta(meta: GNMBodyV4RuntimeMeta): void {
  const expected: ReadonlyArray<readonly [keyof GNMBodyV4RuntimeMeta, number | string]> = [
    ['version', GNM_BODY_V4.version],
    ['variant', GNM_BODY_V4.variant],
    ['numVertices', GNM_BODY_V4.vertices],
    ['numQuads', GNM_BODY_V4.quads],
    ['numTriangles', GNM_BODY_V4.triangles],
    ['identityDim', GNM_BODY_V4.identityDim],
    ['expressionDim', GNM_BODY_V4.expressionDim],
    ['numControlJoints', GNM_BODY_V4.controlJointCount],
    ['numDeformationJoints', GNM_BODY_V4.deformationJointCount],
    ['poseDofs', GNM_BODY_V4.poseDofs],
    ['rotationFrame', GNM_BODY_V4.poseFrame],
  ];
  for (const [key, value] of expected) {
    if (meta[key] !== value) {
      throw new Error(
        `GNM Body v4 metadata mismatch: ${key}=${String(meta[key])}, expected ${String(value)}`
      );
    }
  }
  if (typeof meta.hasPoseCorrectives !== 'boolean') {
    throw new Error('GNM Body v4 metadata must declare pose-corrective availability');
  }
}

/** Copies and validates a fitted GNM Body v4 identity vector. */
export function copyGNMBodyV4Identity(identity: ArrayLike<number>): Float32Array {
  assertFiniteVector(identity, GNM_BODY_V4.identityDim, 'GNM Body v4 identity');
  return Float32Array.from(identity);
}

/**
 * Copies the shared GNM Head/Body expression vector. Expression is compatible;
 * identity is not. A 253-value head identity is rejected by the identity API.
 */
export function copyGNMBodyV4Expression(
  expression: ArrayLike<number>
): Float32Array {
  assertFiniteVector(expression, GNM_BODY_V4.expressionDim, 'GNM Body v4 expression');
  return Float32Array.from(expression);
}

/** Creates a neutral 64-control-joint pose in GNM's bone-aligned frame. */
export function createGNMBodyV4NeutralPose(): GNMBodyV4Pose {
  return {
    rotations: new Float32Array(GNM_BODY_V4.controlJointCount * 3),
    translation: new Float32Array(3),
  };
}

/** Validates the complete control-joint pose before forwarding it to GNM. */
export function assertGNMBodyV4Pose(pose: GNMBodyV4Pose): void {
  assertFiniteVector(
    pose.rotations,
    GNM_BODY_V4.controlJointCount * 3,
    'GNM Body v4 rotations'
  );
  assertFiniteVector(pose.translation, 3, 'GNM Body v4 translation');
}

/** Exposes documented region sizes without hardcoding coefficient offsets. */
export function gnmBodyV4RegionDimensions(): {
  identity: typeof IDENTITY_REGIONS;
  expression: typeof EXPRESSION_REGIONS;
} {
  return {
    identity: IDENTITY_REGIONS,
    expression: EXPRESSION_REGIONS,
  };
}

/**
 * GNM's 24 swing/twist helpers plus the four `{left,right}_{arm,leg}_untwisted`
 * rows. Blender drives them with drivers, which glTF cannot carry, so the
 * Natalie build writes the driver table into the rig's glTF extras as
 * `gnm_twist_helpers` (tools/blender_natalie_fixes.py). Without it the 28
 * helper joints keep their rest rotation in three.js: forearm, upper-arm,
 * thigh and shin twist stops at the elbow/knee and the `_untwisted` rows,
 * which carry the upper arm and thigh skin, never untwist.
 *
 * Each helper turns about `rotationAxis` (its own bone axis) by
 * `factor * atan2(axis . v, w)`, where (w, v) is the driver joint's rotation
 * relative to its rest, all in the glTF joint-local frame.
 */
export interface GNMTwistHelper {
  bone: string;
  driver: string;
  axis: readonly [number, number, number];
  factor: number;
}

export interface GNMTwistTable {
  version: 1;
  frame: 'gltf';
  rotationAxis: readonly [number, number, number];
  helpers: readonly GNMTwistHelper[];
}

export const GNM_TWIST_HELPER_COUNT = 28;
export const GNM_UNTWISTED_JOINTS = Object.freeze([
  'left_arm_untwisted',
  'left_leg_untwisted',
  'right_arm_untwisted',
  'right_leg_untwisted',
] as const);

function isVec3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

/** Parses and validates `gnm_twist_helpers` from the rig node's glTF extras. */
export function parseGNMTwistTable(extras: unknown): GNMTwistTable {
  const raw =
    extras && typeof extras === 'object'
      ? (extras as Record<string, unknown>)['gnm_twist_helpers']
      : undefined;
  if (typeof raw !== 'string') {
    throw new Error('GNM twist table missing: rig extras have no gnm_twist_helpers string');
  }
  const table = JSON.parse(raw) as Partial<GNMTwistTable>;
  if (table.version !== 1 || table.frame !== 'gltf' || !isVec3(table.rotationAxis)) {
    throw new Error('GNM twist table has an unknown version, frame or rotation axis');
  }
  const helpers = table.helpers;
  if (!Array.isArray(helpers) || helpers.length !== GNM_TWIST_HELPER_COUNT) {
    throw new Error(
      `GNM twist table has ${String(Array.isArray(helpers) ? helpers.length : 0)} helpers, expected ${GNM_TWIST_HELPER_COUNT}`
    );
  }
  for (const h of helpers) {
    if (
      typeof h.bone !== 'string' ||
      typeof h.driver !== 'string' ||
      !isVec3(h.axis) ||
      typeof h.factor !== 'number' ||
      !Number.isFinite(h.factor)
    ) {
      throw new Error('GNM twist table has a malformed helper');
    }
  }
  const names = new Set(helpers.map((h) => h.bone));
  for (const joint of GNM_UNTWISTED_JOINTS) {
    if (!names.has(joint)) {
      throw new Error(`GNM twist table is missing ${joint}`);
    }
  }
  return table as GNMTwistTable;
}

/** Quaternion as x, y, z, w (three.js order). */
export type Quat = readonly [number, number, number, number];

function multiply(a: Quat, b: Quat): [number, number, number, number] {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function conjugate(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** Twist angle of one helper from its driver's rest-relative rotation. */
export function gnmTwistAngle(helper: GNMTwistHelper, driverBasis: Quat): number {
  const [x, y, z, w] = driverBasis;
  const [ax, ay, az] = helper.axis;
  return helper.factor * Math.atan2(ax * x + ay * y + az * z, w);
}

/**
 * Local rotations for every helper joint, given each joint's current and
 * rest local quaternions. Returns helper name -> rest * twist, ready to copy
 * into `bone.quaternion`. Call after the control joints are posed and before
 * `skeleton.update()`.
 */
export function solveGNMTwistHelpers(
  table: GNMTwistTable,
  current: (joint: string) => Quat,
  rest: (joint: string) => Quat
): Map<string, Quat> {
  const out = new Map<string, Quat>();
  const [rx, ry, rz] = table.rotationAxis;
  for (const helper of table.helpers) {
    const basis = multiply(conjugate(rest(helper.driver)), current(helper.driver));
    const half = 0.5 * gnmTwistAngle(helper, basis);
    const s = Math.sin(half);
    out.set(helper.bone, multiply(rest(helper.bone), [rx * s, ry * s, rz * s, Math.cos(half)]));
  }
  return out;
}

/**
 * Pose-driven corrective morphs (tools/blender_natalie_correctives.py). Each
 * one turns on from its driver joint's swing, the joint's rest-relative
 * rotation with the twist about its bone axis (local +Y) removed:
 *
 *   swing axis (sx, sz) = (x*w + z*y, z*w - x*y), angle a = 2*atan2(|s|, w^2 + y^2)
 *   c = (sx*dx + sz*dz) / |s|
 *   weight = clamp((a*c - start) / (end - start), 0, 1) * clamp((c - coneCos) / (1 - coneCos), 0, 1)
 *
 * The rig's glTF extras carry the table as `gnm_pose_correctives`.
 */
export interface GNMSwingRamp {
  driver: string;
  direction: readonly [number, number];
  start: number;
  end: number;
}

/** A contact corrective multiplies its ramp by each `and` ramp. */
export interface GNMPoseCorrective extends GNMSwingRamp {
  morph: string;
  and?: readonly GNMSwingRamp[];
}

export interface GNMPoseCorrectiveTable {
  version: 1;
  frame: 'gltf';
  swingPlane: 'xz';
  coneCos: number;
  correctives: readonly GNMPoseCorrective[];
}

export function parseGNMPoseCorrectives(extras: unknown): GNMPoseCorrectiveTable {
  const raw =
    extras && typeof extras === 'object'
      ? (extras as Record<string, unknown>)['gnm_pose_correctives']
      : undefined;
  if (typeof raw !== 'string') {
    throw new Error('GNM pose correctives missing: rig extras have no gnm_pose_correctives string');
  }
  const table = JSON.parse(raw) as Partial<GNMPoseCorrectiveTable>;
  if (
    table.version !== 1 ||
    table.frame !== 'gltf' ||
    table.swingPlane !== 'xz' ||
    typeof table.coneCos !== 'number' ||
    !Array.isArray(table.correctives) ||
    table.correctives.length === 0
  ) {
    throw new Error('GNM pose correctives have an unknown version, frame or layout');
  }
  const badRamp = (r: GNMSwingRamp) =>
    typeof r.driver !== 'string' ||
    !Array.isArray(r.direction) ||
    r.direction.length !== 2 ||
    !(r.end > r.start);
  for (const c of table.correctives) {
    if (typeof c.morph !== 'string' || badRamp(c) || (c.and !== undefined && (!Array.isArray(c.and) || c.and.some(badRamp)))) {
      throw new Error('GNM pose correctives have a malformed row');
    }
  }
  return table as GNMPoseCorrectiveTable;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Morph name -> weight for every corrective, from rest-relative joint rotations. */
export function solveGNMPoseCorrectives(
  table: GNMPoseCorrectiveTable,
  current: (joint: string) => Quat,
  rest: (joint: string) => Quat
): Map<string, number> {
  const ramp = (r: GNMSwingRamp): number => {
    const [x, y, z, w] = multiply(conjugate(rest(r.driver)), current(r.driver));
    const sx = x * w + z * y;
    const sz = z * w - x * y;
    const len = Math.hypot(sx, sz);
    const angle = 2 * Math.atan2(len, w * w + y * y);
    const cos = (sx * r.direction[0] + sz * r.direction[1]) / Math.max(len, 1e-9);
    return (
      clamp01((angle * cos - r.start) / (r.end - r.start)) *
      clamp01((cos - table.coneCos) / (1 - table.coneCos))
    );
  };
  const out = new Map<string, number>();
  for (const c of table.correctives) {
    out.set(c.morph, (c.and ?? []).reduce((weight, r) => weight * ramp(r), ramp(c)));
  }
  return out;
}
