/**
 * Natalie's braid dynamics. `nat-two.glb` carries one bone chain per braid
 * (`braid_{ii}_{j}`, root parented to the head bone) and a `natalieBraids`
 * block in the armature node's glTF extras: the chains, capsule colliders
 * fitted to her sweater, and the solver parameters. Without this module the
 * braids ride the head rigidly and cut through the sweater when she turns.
 *
 * The solver is the one in BRAID-CONTRACT.md, and the Blender verification
 * bake runs the same steps, so change both or neither. Per fixed substep, in
 * world space, one depth at a time from root to tip across every chain:
 *   1. the root joint follows the head bone;
 *   2. verlet with damping and gravity, then a blend by `stiffness` toward the
 *      rest direction in the parent segment's current frame;
 *   3a. joints at the same depth in two braids are pushed apart, half each,
 *      to at least min(bind distance, r_i + r_j), all pairs from the same
 *      positions (Jacobi);
 *   3. push out of every capsule to collider radius + chain radius;
 *   4. restore the segment length from the parent joint, then run 3a, 3 and
 *      4 once more, so a joint the length restore pulled back under a
 *      capsule or into another braid is pushed out again;
 *   5. the bone's local rotation is the one that takes its rest direction to
 *      the solved direction, in the parent's space.
 *
 * glTF stores bone heads only, so the last segment's tip comes from one of
 * two places: a non-deforming leaf bone `braid_{ii}_tip` listed last in
 * `bones`, or a `tip` point in the last bone's local space. A chain with
 * neither is rejected; a chain with both must have them agree.
 *
 * Where it plugs in: there is no GNM body runtime loader yet (doc 38 §6). When
 * one lands, it calls `findNatalieBraids(gltf.scene)` after the GLB loads and,
 * if that returns data, `createBraidRig(gltf.scene, data)`. Each frame, after
 * the pose writer has set the head and collider bones and before
 * `stage.render()`, it calls
 * `braids.step(dt, motionPolicy(mode).hairSwayScale)`, and `braids.reset()`
 * whenever the avatar is placed somewhere new.
 *
 * SOT: docs/pack/38-natalie-gnm-body-v4-migration.md §10
 * SOT-KEYWORDS: braids hair chains verlet capsule colliders secondary motion natalieBraids extras reduced motion
 */
import * as THREE from 'three';
export declare const NATALIE_BRAIDS_KEY = "natalieBraids";
export declare const NATALIE_BRAIDS_VERSION = 1;
/** The solver's fixed frame. Substeps divide it. */
export declare const BRAID_FIXED_STEP_S: number;
/**
 * The longest frame the solver integrates. A tab that comes back from the
 * background reports a dt of seconds, and verlet fed that throws the braids
 * across the room; four fixed frames is as much catch-up as it gets.
 */
export declare const BRAID_MAX_FRAME_S: number;
export type Vec3Tuple = readonly [number, number, number];
export interface BraidChain {
    readonly name: string;
    /**
     * Root first. `bones[j]` is `${name}_${j}`, optionally followed by the
     * non-deforming `${name}_tip` leaf.
     */
    readonly bones: readonly string[];
    /** The braid tip in the last deforming bone's local space. */
    readonly tip: Vec3Tuple | null;
    /** Half-thickness of the braid, metres. */
    readonly radius: number;
}
/** A capsule in `bone`'s local space; a sphere when `a` equals `b`. */
export interface BraidCollider {
    readonly bone: string;
    readonly radius: number;
    readonly a: Vec3Tuple;
    readonly b: Vec3Tuple;
}
export interface BraidParams {
    readonly stiffness: number;
    readonly damping: number;
    readonly gravity: Vec3Tuple;
    readonly substeps: number;
}
export interface NatalieBraids {
    readonly version: typeof NATALIE_BRAIDS_VERSION;
    readonly chains: readonly BraidChain[];
    readonly colliders: readonly BraidCollider[];
    readonly params: BraidParams;
}
/**
 * Validates a `natalieBraids` extras block and returns a frozen copy. With
 * `knownBones`, every chain bone and collider bone must be in it.
 */
export declare function parseNatalieBraids(extras: unknown, knownBones?: ReadonlySet<string>): NatalieBraids;
/**
 * Finds the `natalieBraids` block GLTFLoader copied into `userData` and
 * validates it against the names in `root`. Returns null for an asset with no
 * braid rig; throws if two nodes carry one.
 */
export declare function findNatalieBraids(root: THREE.Object3D): NatalieBraids | null;
export interface BraidRig {
    readonly chainCount: number;
    readonly jointCount: number;
    /**
     * Solver state in world space, xyz per joint, chain by chain from root to
     * tip (bones + 1 joints per chain). Live; read it, don't write it.
     */
    readonly joints: Float32Array;
    /**
     * Advances the braids by `dt` seconds and writes the bone rotations. Call
     * after the head and collider bones are posed for the frame.
     * `motionScale` is the policy's `hairSwayScale`: 0 holds every braid at its
     * rest pose on the head, with no simulation.
     */
    step(dt: number, motionScale?: number): void;
    /** Drops all velocity. The next `step` starts from the rest pose. */
    reset(): void;
}
/** Builds the braid rig from a loaded scene and its validated metadata. */
export declare function createBraidRig(root: THREE.Object3D, braids: NatalieBraids): BraidRig;
