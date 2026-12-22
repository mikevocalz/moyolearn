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

export interface GNMBodyV4MotionManifest {
  schemaVersion: 1;
  version: '4.0';
  variant: 'BODY';
  rotationFrame: 'BONE_ALIGNED';
  coordinateFrame: 'gltf-y-up';
  rootTranslationUnits: 'meters';
  rootJointName: 'hips';
  /** SHA-256 of the exact GLB from which this runtime manifest was emitted. */
  glbSha256: string;
  identityDim: 352;
  expressionDim: 383;
  boneAlignedTemplateJointOrientations: readonly (readonly (readonly [number, number, number])[])[];
  controlJointNames: readonly string[];
  deformationBoneNames: readonly string[];
  deformationControlJointIndices: readonly number[];
  deformationTwistDriverIndices: readonly number[];
  /** Axes are expressed in the Blender/glTF local frame used by the helper driver. */
  deformationTwistDriverAxes: readonly (readonly [number, number, number])[];
  /** Already includes the 2x factor from GNM's 2*atan2 twist definition. */
  deformationTwistAngleScales: readonly number[];
}

export function assertGNMBodyV4MotionManifest(
  manifest: GNMBodyV4MotionManifest
): void {
  if (
    manifest.schemaVersion !== 1 ||
    manifest.version !== GNM_BODY_V4.version ||
    manifest.variant !== GNM_BODY_V4.variant ||
    manifest.rotationFrame !== GNM_BODY_V4.poseFrame ||
    manifest.coordinateFrame !== 'gltf-y-up' ||
    manifest.rootTranslationUnits !== 'meters' ||
    manifest.rootJointName !== 'hips' ||
    !/^[a-f0-9]{64}$/i.test(manifest.glbSha256) ||
    manifest.identityDim !== 352 ||
    manifest.expressionDim !== 383 ||
    manifest.boneAlignedTemplateJointOrientations.length !== 64
  ) {
    throw new Error('GNM Body v4 motion manifest metadata mismatch');
  }
  const controls = manifest.controlJointNames;
  const deform = manifest.deformationBoneNames;
  if (controls.length !== GNM_BODY_V4.controlJointCount || new Set(controls).size !== controls.length) {
    throw new Error('GNM Body v4 motion manifest must contain 64 unique control joints');
  }
  if (controls[0] !== 'hips') throw new Error('GNM Body v4 root control joint must be hips at index 0');
  if (deform.length !== GNM_BODY_V4.deformationJointCount || new Set(deform).size !== deform.length) {
    throw new Error('GNM Body v4 motion manifest must contain 88 unique deformation bones');
  }
  for (let index = 0; index < 64; index += 1) {
    const matrix = manifest.boneAlignedTemplateJointOrientations[index];
    if (!matrix || matrix.length !== 3 || matrix.some((row) => !row || row.length !== 3 || row.some((value) => !Number.isFinite(value)))) {
      throw new Error(`GNM bone orientation ${index} must be a finite 3x3 matrix`);
    }
    const at = (row: number, column: number) => matrix[row]?.[column] as number;
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        const dot =
          at(0, row) * at(0, column) +
          at(1, row) * at(1, column) +
          at(2, row) * at(2, column);
        if (Math.abs(dot - (row === column ? 1 : 0)) > 1e-3) {
          throw new Error(`GNM bone orientation ${index} is not orthonormal`);
        }
      }
    }
    const determinant =
      at(0, 0) * (at(1, 1) * at(2, 2) - at(1, 2) * at(2, 1)) -
      at(0, 1) * (at(1, 0) * at(2, 2) - at(1, 2) * at(2, 0)) +
      at(0, 2) * (at(1, 0) * at(2, 1) - at(1, 1) * at(2, 0));
    if (Math.abs(determinant - 1) > 1e-3) {
      throw new Error(`GNM bone orientation ${index} is not a proper rotation`);
    }
  }

  const rows = GNM_BODY_V4.deformationJointCount;
  for (const [label, values] of [
    ['control indices', manifest.deformationControlJointIndices],
    ['twist driver indices', manifest.deformationTwistDriverIndices],
    ['twist driver axes', manifest.deformationTwistDriverAxes],
    ['twist angle scales', manifest.deformationTwistAngleScales],
  ] as const) {
    if (values.length !== rows) throw new Error(`GNM Body v4 ${label} must contain 88 rows`);
  }
  for (let row = 0; row < rows; row += 1) {
    const control = manifest.deformationControlJointIndices[row];
    const driver = manifest.deformationTwistDriverIndices[row];
    const axis = manifest.deformationTwistDriverAxes[row];
    const scale = manifest.deformationTwistAngleScales[row];
    if (!Number.isInteger(control) || control === undefined || control < 0 || control >= controls.length) {
      throw new Error(`GNM Body v4 deformation row ${row} has an invalid control index`);
    }
    if (!Number.isInteger(driver) || driver === undefined || driver < -1 || driver >= controls.length) {
      throw new Error(`GNM Body v4 deformation row ${row} has an invalid twist driver index`);
    }
    if (!axis || axis.length !== 3 || axis.some((value) => !Number.isFinite(value))) {
      throw new Error(`GNM Body v4 deformation row ${row} has an invalid twist axis`);
    }
    if (driver >= 0) {
      const magnitude = Math.hypot(axis[0], axis[1], axis[2]);
      if (Math.abs(magnitude - 1) > 1e-3) {
        throw new Error(`GNM Body v4 deformation row ${row} twist axis is not normalized`);
      }
    }
    if (!Number.isFinite(scale)) throw new Error(`GNM Body v4 deformation row ${row} has an invalid twist scale`);
  }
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
