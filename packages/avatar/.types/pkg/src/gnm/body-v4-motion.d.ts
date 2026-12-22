import * as THREE from 'three';
import type { IdleInputs } from '../idle/engine.ts';
import type { PreparedMotionSequence } from '../conversation-motion/contracts.ts';
import type { GNMBodyV4MotionManifest } from './body-v4-contract.ts';
export interface GNMBodyV4MotionDriver {
  applyFrame(rotations: ArrayLike<number>, translation: ArrayLike<number>, frameId: number): void;
  release(): void;
}
export interface GNMBodyV4MotionPlayer {
  readonly durationS: number;
  apply(timeS: number, frameId: number, dt: number, inputs: IdleInputs, reducedMotion?: boolean): void;
  release(): void;
}
export declare function createGNMBodyV4MotionDriver(scene: THREE.Object3D, manifest: GNMBodyV4MotionManifest): GNMBodyV4MotionDriver;
export declare function createGNMBodyV4MotionPlayer(driver: GNMBodyV4MotionDriver, manifest: GNMBodyV4MotionManifest, sequence: PreparedMotionSequence, seed?: number): GNMBodyV4MotionPlayer;
