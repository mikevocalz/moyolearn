/**
 * GNM Body v4 interchange-contract tests.
 *
 * These tests guard the boundary between the offline Google GNM model and
 * Moyo's runtime. They do not claim that a fitted Natalie asset exists.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md
 * SOT-KEYWORDS: gnm body v4 contract test identity expression pose metadata
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GNM_BODY_V4,
  assertGNMBodyV4Meta,
  assertGNMBodyV4Pose,
  copyGNMBodyV4Expression,
  copyGNMBodyV4Identity,
  createGNMBodyV4NeutralPose,
  gnmBodyV4RegionDimensions,
  GNM_TWIST_HELPER_COUNT,
  GNM_UNTWISTED_JOINTS,
  parseGNMTwistTable,
  solveGNMTwistHelpers,
  type GNMBodyV4RuntimeMeta,
  type Quat,
} from './body-v4-contract.ts';

const validMeta: GNMBodyV4RuntimeMeta = {
  version: '4.0',
  variant: 'BODY',
  numVertices: 37_105,
  numQuads: 37_000,
  numTriangles: 74_000,
  identityDim: 352,
  expressionDim: 383,
  numControlJoints: 64,
  numDeformationJoints: 88,
  poseDofs: 195,
  rotationFrame: 'BONE_ALIGNED',
  hasPoseCorrectives: false,
};

describe('GNM Body v4 metadata', () => {
  it('accepts the documented preview model contract', () => {
    assert.doesNotThrow(() => assertGNMBodyV4Meta(validMeta));
  });

  it('rejects a head-only or mismatched identity space', () => {
    assert.throws(
      () => assertGNMBodyV4Meta({ ...validMeta, identityDim: 253 }),
      /identityDim=253, expected 352/
    );
  });

  it('rejects a mismatched deformation rig', () => {
    assert.throws(
      () => assertGNMBodyV4Meta({ ...validMeta, numDeformationJoints: 64 }),
      /numDeformationJoints=64, expected 88/
    );
  });

  it('records the upstream pose-corrective preview state explicitly', () => {
    assert.equal(validMeta.hasPoseCorrectives, false);
    assert.equal(GNM_BODY_V4.poseDofs, 195);
  });
});

describe('GNM Body v4 parameter spaces', () => {
  it('copies a finite 352-dimensional identity vector', () => {
    const input = new Float32Array(352);
    input[161] = 0.25;
    const output = copyGNMBodyV4Identity(input);
    assert.notEqual(output, input);
    assert.equal(output.length, 352);
    assert.equal(output[161], 0.25);
  });

  it('rejects the incompatible 253-dimensional GNM Head identity', () => {
    assert.throws(
      () => copyGNMBodyV4Identity(new Float32Array(253)),
      /identity length 253 !== expected 352/
    );
  });

  it('copies the shared 383-dimensional expression vector', () => {
    const input = new Float32Array(383);
    input[382] = 0.75;
    const output = copyGNMBodyV4Expression(input);
    assert.notEqual(output, input);
    assert.equal(output[382], 0.75);
  });

  it('rejects non-finite expression values', () => {
    const input = new Float32Array(383);
    input[7] = Number.NaN;
    assert.throws(
      () => copyGNMBodyV4Expression(input),
      /non-finite value at 7/
    );
  });

  it('exposes region sizes without inventing parameter offsets', () => {
    const regions = gnmBodyV4RegionDimensions();
    assert.equal(
      Object.values(regions.identity).reduce((sum, size) => sum + size, 0),
      GNM_BODY_V4.identityDim
    );
    assert.equal(
      Object.values(regions.expression).reduce((sum, size) => sum + size, 0),
      GNM_BODY_V4.expressionDim
    );
  });

  it('creates and validates a neutral bone-aligned pose', () => {
    const pose = createGNMBodyV4NeutralPose();
    assert.equal(pose.rotations.length, 192);
    assert.equal(pose.translation.length, 3);
    assert.doesNotThrow(() => assertGNMBodyV4Pose(pose));
  });

  it('rejects incomplete joint rotations', () => {
    assert.throws(
      () => assertGNMBodyV4Pose({
        rotations: new Float32Array(64),
        translation: new Float32Array(3),
      }),
      /rotations length 64 !== expected 192/
    );
  });
});

describe('GNM twist helpers', () => {
  const helper = (bone: string, factor: number) => ({
    bone,
    driver: 'left_hand',
    axis: [0, 0, -1] as const,
    factor,
  });
  const helpers = [
    ...GNM_UNTWISTED_JOINTS.map((n) => helper(n, -2)),
    ...Array.from({ length: GNM_TWIST_HELPER_COUNT - 4 }, (_, i) => helper(`twist_${i}`, 1)),
  ];
  const extras = {
    gnm_twist_helpers: JSON.stringify({
      version: 1,
      frame: 'gltf',
      rotationAxis: [0, 0, -1],
      helpers,
    }),
  };

  it('parses the table from rig extras and requires all four untwisted joints', () => {
    const table = parseGNMTwistTable(extras);
    assert.equal(table.helpers.length, GNM_TWIST_HELPER_COUNT);
    const missing = JSON.parse(extras.gnm_twist_helpers);
    missing.helpers[0].bone = 'renamed';
    assert.throws(
      () => parseGNMTwistTable({ gnm_twist_helpers: JSON.stringify(missing) }),
      /left_arm_untwisted/
    );
    assert.throws(() => parseGNMTwistTable({}), /missing/);
  });

  it('turns a helper by factor times the driver twist about the helper axis', () => {
    const table = parseGNMTwistTable(extras);
    // Driver turned 0.6 rad about (0, 0, -1): basis (0, 0, -sin 0.3, cos 0.3).
    const driver: Quat = [0, 0, -Math.sin(0.3), Math.cos(0.3)];
    const identity: Quat = [0, 0, 0, 1];
    const result = solveGNMTwistHelpers(
      table,
      (n) => (n === 'left_hand' ? driver : identity),
      () => identity
    );
    // Driver twist is 0.6 rad. Factor 1 (twist fraction 0.5) gives
    // 1 * atan2(sin 0.3, cos 0.3) = 0.3 rad.
    const q = result.get('twist_0');
    assert.ok(q);
    assert.ok(Math.abs(q[2] + Math.sin(0.15)) < 1e-12);
    assert.ok(Math.abs(q[3] - Math.cos(0.15)) < 1e-12);
    // Untwisted rows cancel the joint's own twist: factor -2 gives -0.6 rad.
    const u = result.get('left_arm_untwisted');
    assert.ok(u);
    assert.ok(Math.abs(u[2] - Math.sin(0.3)) < 1e-12);
  });
});
