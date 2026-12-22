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
export declare const GNM_BODY_V4: Readonly<{
    readonly version: "4.0";
    readonly variant: "BODY";
    readonly vertices: 37105;
    readonly quads: 37000;
    readonly triangles: 74000;
    readonly identityDim: 352;
    readonly expressionDim: 383;
    readonly controlJointCount: 64;
    readonly deformationJointCount: 88;
    readonly poseDofs: 195;
    readonly poseFrame: "BONE_ALIGNED";
}>;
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
export declare function assertGNMBodyV4MotionManifest(manifest: GNMBodyV4MotionManifest): void;
export interface GNMBodyV4Pose {
    rotations: Float32Array;
    translation: Float32Array;
}
declare const IDENTITY_REGIONS: Readonly<{
    skeletalScale: 61;
    residualBody: 100;
    face: 100;
    teethAndGums: 80;
    hands: 8;
    eyeballs: 3;
}>;
declare const EXPRESSION_REGIONS: Readonly<{
    leftEye: 100;
    rightEye: 100;
    lowerFace: 150;
    tongue: 32;
    pupil: 1;
}>;
/** Fails closed if a runtime asset is not the documented GNM Body v4 model. */
export declare function assertGNMBodyV4Meta(meta: GNMBodyV4RuntimeMeta): void;
/** Copies and validates a fitted GNM Body v4 identity vector. */
export declare function copyGNMBodyV4Identity(identity: ArrayLike<number>): Float32Array;
/**
 * Copies the shared GNM Head/Body expression vector. Expression is compatible;
 * identity is not. A 253-value head identity is rejected by the identity API.
 */
export declare function copyGNMBodyV4Expression(expression: ArrayLike<number>): Float32Array;
/** Creates a neutral 64-control-joint pose in GNM's bone-aligned frame. */
export declare function createGNMBodyV4NeutralPose(): GNMBodyV4Pose;
/** Validates the complete control-joint pose before forwarding it to GNM. */
export declare function assertGNMBodyV4Pose(pose: GNMBodyV4Pose): void;
/** Exposes documented region sizes without hardcoding coefficient offsets. */
export declare function gnmBodyV4RegionDimensions(): {
    identity: typeof IDENTITY_REGIONS;
    expression: typeof EXPRESSION_REGIONS;
};
export {};
