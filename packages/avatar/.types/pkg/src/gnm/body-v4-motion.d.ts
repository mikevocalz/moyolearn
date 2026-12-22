/**
 * GNM Body v4's one-writer motion runtime.
 *
 * Samples retargeted motion on the caller's audio/render clock, adds the
 * deterministic listening layer, and drives 64 control joints plus 24
 * swing/twist helpers. Facial morphs remain exclusively owned by the face bus.
 */
import * as THREE from 'three';
import { type IdleInputs } from '../idle/engine.ts';
import { type GNMBodyV4MotionManifest } from './body-v4-contract.ts';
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
/** GNM bone-aligned (x,y,z) becomes Blender/glTF bone-local (x,z,-y). */
export declare function createGNMBodyV4MotionDriver(scene: THREE.Object3D, manifest: GNMBodyV4MotionManifest): GNMBodyV4MotionDriver;
/**
 * The render loop supplies timeS, frameId, dt, and sampled tutor cues. No
 * internal timer, hook, React state, or second audio clock is created here.
 */
export declare function createGNMBodyV4MotionPlayer(driver: GNMBodyV4MotionDriver, manifest: GNMBodyV4MotionManifest, sequence: PreparedMotionSequence, seed?: number): GNMBodyV4MotionPlayer;
