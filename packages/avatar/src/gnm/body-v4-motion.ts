/**
 * GNM Body v4's one-writer motion runtime.
 *
 * Samples retargeted motion on the caller's audio/render clock, adds the
 * deterministic listening layer, and drives 64 control joints plus 24
 * swing/twist helpers. Facial morphs remain exclusively owned by the face bus.
 */
import * as THREE from 'three';
import { IdleEngine, type IdleFrame, type IdleInputs } from '../idle/engine.ts';
import { claimNeckFrame, claimNeckWriter, releaseNeckWriter } from '../neck-writer.ts';
import { assertGNMBodyV4MotionManifest, type GNMBodyV4MotionManifest } from './body-v4-contract.ts';
import type { PreparedMotionSequence } from '../conversation-motion/contracts.ts';

export interface GNMBodyV4MotionDriver {
  applyFrame(rotations: ArrayLike<number>, translation: ArrayLike<number>, frameId: number): void;
  release(): void;
}
export interface GNMBodyV4MotionPlayer {
  readonly durationS: number;
  apply(timeS: number, frameId: number, dt: number, inputs: IdleInputs, reducedMotion?: boolean): void;
  release(): void;
}

function resolveBone(scene: THREE.Object3D, name: string): THREE.Bone {
  const found = scene.getObjectByName(name);
  if (!found || !(found as THREE.Bone).isBone) {
    throw new Error('GNM Body v4 GLB is missing required bone "' + name + '"');
  }
  return found as THREE.Bone;
}
function finite(values: ArrayLike<number>, length: number, label: string): void {
  if (values.length !== length) throw new Error(label + ' length ' + values.length + ' !== ' + length);
  for (let i = 0; i < length; i += 1) {
    if (!Number.isFinite(values[i])) throw new Error(label + ' contains non-finite value at ' + i);
  }
}

/** GNM bone-aligned (x,y,z) becomes Blender/glTF bone-local (x,z,-y). */
export function createGNMBodyV4MotionDriver(
  scene: THREE.Object3D,
  manifest: GNMBodyV4MotionManifest,
): GNMBodyV4MotionDriver {
  assertGNMBodyV4MotionManifest(manifest);
  const controlBones = manifest.controlJointNames.map((name) => resolveBone(scene, name));
  const controlRest = controlBones.map((bone) => bone.quaternion.clone());
  const deformBones = manifest.deformationBoneNames.map((name) => resolveBone(scene, name));
  const deformRest = deformBones.map((bone) => bone.quaternion.clone());
  const rootIndex = manifest.controlJointNames.indexOf(manifest.rootJointName);
  const rootBone = controlBones[rootIndex];
  if (!rootBone) throw new Error('GNM Body v4 hips root bone is missing');
  const rootRest = rootBone.position.clone();
  const controlPose = Array.from({ length: controlBones.length }, () => new THREE.Quaternion());
  const localAxis = new THREE.Vector3();
  const helperAxis = new THREE.Vector3(0, 1, 0);
  const helperRotation = new THREE.Quaternion();
  const token = claimNeckWriter();
  let released = false;

  return {
    applyFrame(rotations, translation, frameId) {
      if (released) throw new Error('GNM Body v4 motion driver has been released');
      finite(rotations, 64 * 3, 'GNM Body v4 rotations');
      finite(translation, 3, 'GNM Body v4 translation');
      claimNeckFrame(frameId, token);
      for (let index = 0; index < controlBones.length; index += 1) {
        const offset = index * 3;
        const x = rotations[offset] as number;
        const y = rotations[offset + 1] as number;
        const z = rotations[offset + 2] as number;
        const angle = Math.hypot(x, y, z);
        const pose = controlPose[index] as THREE.Quaternion;
        if (angle < 1e-8) pose.identity();
        else {
          localAxis.set(x, z, -y).normalize();
          pose.setFromAxisAngle(localAxis, angle);
        }
        const rest = controlRest[index];
        const bone = controlBones[index];
        if (rest && bone) bone.quaternion.copy(rest).multiply(pose);
      }
      for (let row = 0; row < deformBones.length; row += 1) {
        const driverIndex = manifest.deformationTwistDriverIndices[row] as number;
        if (driverIndex < 0) continue;
        const helper = deformBones[row];
        const helperRest = deformRest[row];
        const sourcePose = controlPose[driverIndex];
        const axis = manifest.deformationTwistDriverAxes[row];
        const scale = manifest.deformationTwistAngleScales[row] as number;
        if (!helper || !helperRest || !sourcePose || !axis) {
          throw new Error('GNM Body v4 twist helper row ' + row + ' is incomplete');
        }
        const projected = axis[0] * sourcePose.x + axis[1] * sourcePose.y + axis[2] * sourcePose.z;
        const angle = scale * Math.atan2(projected, sourcePose.w);
        helperRotation.setFromAxisAngle(helperAxis, angle);
        helper.quaternion.copy(helperRest).multiply(helperRotation);
      }
      rootBone.position.set(
        rootRest.x + (translation[0] as number),
        rootRest.y + (translation[1] as number),
        rootRest.z + (translation[2] as number),
      );
    },
    release() {
      if (released) return;
      for (const [index, bone] of controlBones.entries()) {
        const rest = controlRest[index];
        if (rest) bone.quaternion.copy(rest);
      }
      for (const [index, bone] of deformBones.entries()) {
        const rest = deformRest[index];
        if (rest) bone.quaternion.copy(rest);
      }
      rootBone.position.copy(rootRest);
      releaseNeckWriter(token);
      released = true;
    },
  };
}

function addEuler(values: Float32Array, jointIndex: number, pitch: number, yaw: number, roll = 0): void {
  if (jointIndex < 0) return;
  const offset = jointIndex * 3;
  values[offset] = (values[offset] ?? 0) + pitch;
  values[offset + 1] = (values[offset + 1] ?? 0) + yaw;
  values[offset + 2] = (values[offset + 2] ?? 0) + roll;
}

/** Adds restrained listening/presence motion; never writes facial expressions. */
function composeIdle(
  rotations: Float32Array,
  translation: Float32Array,
  joints: ReadonlyMap<string, number>,
  frame: IdleFrame,
): void {
  const index = (name: string) => joints.get(name) ?? -1;
  const torsoYaw = frame.torsoYaw + frame.turnYaw;
  addEuler(rotations, index('spine_1'), 0, torsoYaw * 0.18);
  addEuler(rotations, index('spine_2'), frame.breathPitch, torsoYaw * 0.32);
  addEuler(rotations, index('spine_3'), 0, torsoYaw * 0.30);
  addEuler(rotations, index('neck'), frame.nodPitch * 0.4 + frame.driftPitch * 0.45 + frame.headFollowPitch, frame.driftYaw * 0.45 + frame.headFollowYaw);
  addEuler(rotations, index('head'), frame.nodPitch * 0.6 + frame.driftPitch * 0.55, frame.driftYaw * 0.55);
  addEuler(rotations, index('left_eye'), frame.eyePitch + frame.gazeAwayPitch, frame.eyeYaw + frame.gazeAwayYaw);
  addEuler(rotations, index('right_eye'), frame.eyePitch + frame.gazeAwayPitch, frame.eyeYaw + frame.gazeAwayYaw);
  addEuler(rotations, index('left_shoulder'), frame.shoulderL, 0);
  addEuler(rotations, index('right_shoulder'), frame.shoulderR, 0);
  addEuler(rotations, index('left_hand'), frame.wristL, 0, frame.wristDevL);
  addEuler(rotations, index('right_hand'), frame.wristR, 0, frame.wristDevR);

  const fingers = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
  const curlWeights = [0.45, 0.8, 0.95, 1.1, 1.25] as const;
  for (const [side, relax] of [['left', frame.handRelaxL], ['right', frame.handRelaxR]] as const) {
    for (let finger = 0; finger < fingers.length; finger += 1) {
      const name = fingers[finger] as (typeof fingers)[number];
      for (let segment = 1; segment <= 4; segment += 1) {
        const curl = relax * 0.025 * (curlWeights[finger] as number) * (segment === 4 ? 0.35 : 1);
        const ripple = frame.handRipple * 0.012 * (segment === 1 ? 1 : 0.55);
        addEuler(rotations, index(side + '_hand_' + name + '_' + segment), curl + ripple, 0);
      }
    }
  }
  translation[0] = (translation[0] ?? 0) + frame.weightShift + frame.swayX;
  translation[2] = (translation[2] ?? 0) + frame.swayY;
}

function quaternionToAxisAngle(q: THREE.Quaternion, target: Float32Array, offset: number): void {
  const w = Math.max(-1, Math.min(1, q.w));
  const angle = 2 * Math.acos(w);
  const s = Math.sqrt(Math.max(1 - w * w, 0));
  if (angle < 1e-7 || s < 1e-7) {
    target[offset] = 0;
    target[offset + 1] = 0;
    target[offset + 2] = 0;
    return;
  }
  target[offset] = (q.x / s) * angle;
  target[offset + 1] = (q.y / s) * angle;
  target[offset + 2] = (q.z / s) * angle;
}

/**
 * The render loop supplies timeS, frameId, dt, and sampled tutor cues. No
 * internal timer, hook, React state, or second audio clock is created here.
 */
export function createGNMBodyV4MotionPlayer(
  driver: GNMBodyV4MotionDriver,
  manifest: GNMBodyV4MotionManifest,
  sequence: PreparedMotionSequence,
  seed = 17,
): GNMBodyV4MotionPlayer {
  if (sequence.targetRig !== 'gnm-body-v4') throw new Error('motion sequence target is not GNM Body v4');
  if (sequence.targetGlbSha256 !== manifest.glbSha256) {
    throw new Error('motion sequence calibration hash does not match the loaded GNM GLB');
  }
  assertGNMBodyV4MotionManifest(manifest);
  const joints = sequence.track.joints;
  if (joints.length !== 64 || joints.some((name, index) => name !== manifest.controlJointNames[index])) {
    throw new Error('retargeted GNM Body v4 joint order must exactly match the runtime manifest');
  }
  const fps = sequence.track.fps;
  const frameCount = sequence.track.frames.length;
  if (!Number.isFinite(fps) || fps <= 0 || frameCount < 1) {
    throw new Error('motion sequence requires positive fps and at least one frame');
  }
  const jointIndex = new Map(joints.map((name, index) => [name, index]));
  const quaternionFrames = new Float32Array(frameCount * 64 * 4);
  const axis = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (let frame = 0; frame < frameCount; frame += 1) {
    const values = sequence.track.frames[frame];
    if (!values || values.length !== 64 * 3) throw new Error('motion frame ' + frame + ' must contain 192 values');
    for (let joint = 0; joint < 64; joint += 1) {
      const offset = joint * 3;
      const x = values[offset] as number;
      const y = values[offset + 1] as number;
      const z = values[offset + 2] as number;
      if (![x, y, z].every(Number.isFinite)) throw new Error('motion frame has non-finite joint ' + joint);
      const angle = Math.hypot(x, y, z);
      if (angle < 1e-8) q.identity();
      else {
        axis.set(x / angle, y / angle, z / angle);
        q.setFromAxisAngle(axis, angle);
      }
      const target = (frame * 64 + joint) * 4;
      quaternionFrames[target] = q.x;
      quaternionFrames[target + 1] = q.y;
      quaternionFrames[target + 2] = q.z;
      quaternionFrames[target + 3] = q.w;
    }
  }
  const translations = sequence.rootTranslations;
  if (translations && (translations.length !== frameCount || translations.some((row) => row.length !== 3 || row.some((value) => !Number.isFinite(value))))) {
    throw new Error('root translations must be finite (frames,3) values');
  }
  const idle = new IdleEngine(seed);
  const qA = new THREE.Quaternion();
  const qB = new THREE.Quaternion();
  const qIdle = new THREE.Quaternion();
  const axisScratch = new THREE.Vector3();
  const euler = new THREE.Euler();
  const sampled = new Float32Array(64 * 3);
  const base = new Float32Array(64 * 3);
  const root = new Float32Array(3);
  const additive = new Float32Array(64 * 3);
  const zeroPose = new Float32Array(64 * 3);
  const zeroRoot = new Float32Array(3);

  return {
    durationS: frameCount / fps,
    apply(timeS, frameId, dt, inputs, reducedMotion = false) {
      if (!Number.isFinite(timeS) || !Number.isFinite(dt) || dt < 0) {
        throw new Error('motion player requires finite time and nonnegative dt');
      }
      if (reducedMotion) {
        driver.applyFrame(zeroPose, zeroRoot, frameId);
        return;
      }
      const framePosition = Math.min(Math.max(timeS * fps, 0), frameCount - 1);
      const i0 = Math.floor(framePosition);
      const i1 = Math.min(i0 + 1, frameCount - 1);
      const t = framePosition - i0;
      for (let joint = 0; joint < 64; joint += 1) {
        const offset = (i0 * 64 + joint) * 4;
        const next = (i1 * 64 + joint) * 4;
        qA.set(
          quaternionFrames[offset] as number,
          quaternionFrames[offset + 1] as number,
          quaternionFrames[offset + 2] as number,
          quaternionFrames[offset + 3] as number,
        );
        qB.set(
          quaternionFrames[next] as number,
          quaternionFrames[next + 1] as number,
          quaternionFrames[next + 2] as number,
          quaternionFrames[next + 3] as number,
        );
        qA.slerp(qB, t);
        quaternionToAxisAngle(qA, base, joint * 3);
      }
      additive.fill(0);
      const idleFrame = idle.step(dt, inputs);
      composeIdle(additive, root, jointIndex, idleFrame);
      for (let joint = 0; joint < 64; joint += 1) {
        const offset = joint * 3;
        const bx = base[offset] as number;
        const by = base[offset + 1] as number;
        const bz = base[offset + 2] as number;
        const bAngle = Math.hypot(bx, by, bz);
        if (bAngle < 1e-8) qA.identity();
        else {
          axisScratch.set(bx / bAngle, by / bAngle, bz / bAngle);
          qA.setFromAxisAngle(axisScratch, bAngle);
        }
        const ix = additive[offset] as number;
        const iy = additive[offset + 1] as number;
        const iz = additive[offset + 2] as number;
        if (Math.hypot(ix, iy, iz) > 1e-8) {
          qIdle.setFromEuler(euler.set(ix, iy, iz, 'XYZ'));
          qA.multiply(qIdle);
        }
        quaternionToAxisAngle(qA, sampled, offset);
      }
      const sourceRoot = translations?.[i0] ?? [0, 0, 0];
      const nextRoot = translations?.[i1] ?? sourceRoot;
      root[0] = (root[0] as number) + (sourceRoot[0] as number) + ((nextRoot[0] as number) - (sourceRoot[0] as number)) * t;
      root[1] = (root[1] as number) + (sourceRoot[1] as number) + ((nextRoot[1] as number) - (sourceRoot[1] as number)) * t;
      root[2] = (root[2] as number) + (sourceRoot[2] as number) + ((nextRoot[2] as number) - (sourceRoot[2] as number)) * t;
      driver.applyFrame(sampled, root, frameId);
      root.fill(0);
    },
    release() {
      driver.release();
    },
  };
}
