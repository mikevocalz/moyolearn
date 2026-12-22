import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createGNMBodyV4MotionDriver,
  createGNMBodyV4MotionPlayer,
  type GNMBodyV4MotionDriver,
} from './body-v4-motion.ts';
import { resetNeckWriterForTests } from '../neck-writer.ts';
import type { GNMBodyV4MotionManifest } from './body-v4-contract.ts';
import type { PreparedMotionSequence } from '../conversation-motion/contracts.ts';
import type { IdleInputs } from '../idle/engine.ts';

function makeManifest(): GNMBodyV4MotionManifest {
  const controls = ['hips', ...Array.from({ length: 63 }, (_, index) => 'joint_' + (index + 1))];
  const identityMatrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;
  const deformation = [...controls, ...Array.from({ length: 24 }, (_, index) => 'helper_' + index)];
  return {
    schemaVersion: 1,
    version: '4.0',
    variant: 'BODY',
    rotationFrame: 'BONE_ALIGNED',
    coordinateFrame: 'gltf-y-up',
    rootTranslationUnits: 'meters',
    rootJointName: 'hips',
    glbSha256: 'a'.repeat(64),
    identityDim: 352,
    expressionDim: 383,
    boneAlignedTemplateJointOrientations: Array.from({ length: 64 }, () => identityMatrix),
    controlJointNames: controls,
    deformationBoneNames: deformation,
    deformationControlJointIndices: Array.from({ length: 88 }, (_, index) => index % 64),
    deformationTwistDriverIndices: Array.from({ length: 88 }, (_, index) => index < 64 ? -1 : index - 64),
    deformationTwistDriverAxes: Array.from({ length: 88 }, () => [1, 0, 0] as const),
    deformationTwistAngleScales: Array.from({ length: 88 }, (_, index) => index < 64 ? 0 : 0.5),
  };
}

function makeScene(manifest: GNMBodyV4MotionManifest): THREE.Group {
  const scene = new THREE.Group();
  for (const name of [...manifest.controlJointNames, ...manifest.deformationBoneNames.slice(64)]) {
    const bone = new THREE.Bone();
    bone.name = name;
    scene.add(bone);
  }
  return scene;
}

const idleInputs: IdleInputs = {
  speechActive: false,
  speechGap: false,
  processing: false,
  partnerSpeaking: false,
  partnerPauseEvent: false,
  partnerF0Falling: false,
  timeUntilOnset: Infinity,
};

test('driver applies GNM bone-aligned pose, twist helper and root translation', () => {
  resetNeckWriterForTests();
  const manifest = makeManifest();
  const scene = makeScene(manifest);
  const driver = createGNMBodyV4MotionDriver(scene, manifest);
  const rotations = new Float32Array(192);
  rotations[0] = 0.5;
  rotations[3] = 0.2;
  driver.applyFrame(rotations, [0.1, 0.2, 0.3], 0);

  const root = scene.getObjectByName('hips') as THREE.Bone;
  const helper = scene.getObjectByName('helper_0') as THREE.Bone;
  const moved = scene.getObjectByName('joint_1') as THREE.Bone;
  assert.ok(Math.abs(root.position.x - 0.1) < 1e-6);
  assert.ok(Math.abs(root.position.y - 0.2) < 1e-6);
  assert.ok(Math.abs(root.position.z - 0.3) < 1e-6);
  assert.ok(Math.abs(moved.quaternion.x - Math.sin(0.1)) < 1e-5);
  assert.ok(Math.abs(helper.quaternion.y - Math.sin(0.125 / 2)) < 1e-5);
  driver.release();
  assert.ok(Math.abs(root.position.length()) < 1e-6);
  assert.ok(Math.abs(moved.quaternion.x) < 1e-6);
  assert.ok(Math.abs(helper.quaternion.y) < 1e-6);
});

test('driver refuses writes after release', () => {
  resetNeckWriterForTests();
  const manifest = makeManifest();
  const driver = createGNMBodyV4MotionDriver(makeScene(manifest), manifest);
  driver.release();
  assert.throws(() => driver.applyFrame(new Float32Array(192), [0, 0, 0], 0), /released/);
});

test('player rejects a sequence calibrated for a different GLB hash', () => {
  const manifest = makeManifest();
  const driver: GNMBodyV4MotionDriver = { applyFrame() {}, release() {} };
  const sequence: PreparedMotionSequence = {
    sourceId: 'streamtalk',
    modelVersion: 'fixture',
    useMode: 'research',
    targetRig: 'gnm-body-v4',
    targetGlbSha256: 'b'.repeat(64),
    track: { fps: 30, joints: [...manifest.controlJointNames], frames: [Array(192).fill(0)] },
  };
  assert.throws(() => createGNMBodyV4MotionPlayer(driver, manifest, sequence), /calibration hash does not match/);
});

test('player rejects a sequence whose joint order differs from the exported manifest', () => {
  const manifest = makeManifest();
  const driver: GNMBodyV4MotionDriver = { applyFrame() {}, release() {} };
  const sequence: PreparedMotionSequence = {
    sourceId: 'streamtalk',
    modelVersion: 'fixture',
    useMode: 'research',
    targetRig: 'gnm-body-v4',
    targetGlbSha256: manifest.glbSha256,
    track: { fps: 30, joints: [...manifest.controlJointNames].reverse(), frames: [Array(192).fill(0)] },
  };
  assert.throws(() => createGNMBodyV4MotionPlayer(driver, manifest, sequence), /joint order must exactly match/);
});

test('player uses the caller clock and reduced motion sends a neutral pose', () => {
  const manifest = makeManifest();
  const captured: { value?: { rotations: number[]; translation: number[]; frameId: number } } = {};
  const driver: GNMBodyV4MotionDriver = {
    applyFrame(rotations, translation, frameId) {
      captured.value = { rotations: Array.from(rotations), translation: Array.from(translation), frameId };
    },
    release() {},
  };
  const sequence: PreparedMotionSequence = {
    sourceId: 'streamtalk',
    modelVersion: 'fixture',
    useMode: 'research',
    targetRig: 'gnm-body-v4',
    targetGlbSha256: manifest.glbSha256,
    track: {
      fps: 30,
      joints: [...manifest.controlJointNames],
      frames: [Array(192).fill(0), Array(192).fill(0)],
    },
    rootTranslations: [[1, 2, 3], [4, 5, 6]],
  };
  const player = createGNMBodyV4MotionPlayer(driver, manifest, sequence);
  player.apply(0.5 / 30, 19, 1 / 60, idleInputs, true);
  assert.ok(captured.value);
  assert.equal(captured.value.frameId, 19);
  assert.ok(captured.value.rotations.every((value) => value === 0));
  assert.ok(captured.value.translation.every((value) => value === 0));
});
