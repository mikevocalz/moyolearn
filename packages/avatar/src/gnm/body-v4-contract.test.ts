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
  type GNMBodyV4RuntimeMeta,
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
