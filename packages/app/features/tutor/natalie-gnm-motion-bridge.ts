import * as THREE from 'three';
import type { PreparedMotionSequence, IdleInputs } from '@acme/avatar';
import {
  createGNMBodyV4MotionDriver,
  createGNMBodyV4MotionPlayer,
  type GNMBodyV4MotionManifest,
  type GNMBodyV4MotionPlayer,
} from '@acme/avatar/body';

export interface NatalieGNMMotionBridge {
  apply(
    timeS: number,
    frameId: number,
    dt: number,
    inputs: IdleInputs,
    reducedMotion?: boolean,
  ): void;
  release(): void;
}

/**
 * Connects TutorAudioQueue.sampleMotion() to the GNM Body v4 writer.
 * Call apply from the avatar's existing render callback with audioQueue.now()
 * and that callback's frameId/dt. This helper owns no clock and no React state.
 */
export function createNatalieGNMMotionBridge(
  scene: THREE.Object3D,
  manifest: GNMBodyV4MotionManifest,
  sampleMotion: () => PreparedMotionSequence | null,
): NatalieGNMMotionBridge {
  let activeSequence: PreparedMotionSequence | null = null;
  let player: GNMBodyV4MotionPlayer | null = null;
  let released = false;

  const reset = () => {
    player?.release();
    player = null;
    activeSequence = null;
  };

  return {
    apply(timeS, frameId, dt, inputs, reducedMotion = false) {
      if (released) throw new Error('Natalie GNM motion bridge has been released');
      const sequence = sampleMotion();
      if (!sequence) {
        if (player) reset();
        return;
      }
      if (sequence !== activeSequence) {
        reset();
        const driver = createGNMBodyV4MotionDriver(scene, manifest);
        try {
          player = createGNMBodyV4MotionPlayer(driver, manifest, sequence);
          activeSequence = sequence;
        } catch (error) {
          driver.release();
          throw error;
        }
      }
      player?.apply(timeS, frameId, dt, inputs, reducedMotion);
    },
    release() {
      if (released) return;
      reset();
      released = true;
    },
  };
}
