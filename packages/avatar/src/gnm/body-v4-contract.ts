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
