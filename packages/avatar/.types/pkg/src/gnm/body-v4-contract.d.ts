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
    version: "4.0";
    variant: "BODY";
    rotationFrame: "BONE_ALIGNED";
    coordinateFrame: "gltf-y-up";
    rootTranslationUnits: "meters";
    rootJointName: "hips";
    glbSha256: string;
    identityDim: 352;
    expressionDim: 383;
    boneAlignedTemplateJointOrientations: readonly (readonly (readonly [number, number, number])[])[];
    controlJointNames: readonly string[];
    deformationBoneNames: readonly string[];
    deformationControlJointIndices: readonly number[];
    deformationTwistDriverIndices: readonly number[];
    deformationTwistDriverAxes: readonly (readonly [number, number, number])[];
    deformationTwistAngleScales: readonly number[];
}
export declare function assertGNMBodyV4MotionManifest(manifest: GNMBodyV4MotionManifest): void;
export interface GNMBodyV4Pose {
    rotations: Float32Array;
    translation: Float32Array;
}
export declare function assertGNMBodyV4Meta(meta: GNMBodyV4RuntimeMeta): void;
export declare function copyGNMBodyV4Identity(identity: ArrayLike<number>): Float32Array;
export declare function copyGNMBodyV4Expression(expression: ArrayLike<number>): Float32Array;
export declare function createGNMBodyV4NeutralPose(): GNMBodyV4Pose;
export declare function assertGNMBodyV4Pose(pose: GNMBodyV4Pose): void;
export declare function gnmBodyV4RegionDimensions(): {
    identity: Readonly<{
        skeletalScale: 61;
        residualBody: 100;
        face: 100;
        teethAndGums: 80;
        hands: 8;
        eyeballs: 3;
    }>;
    expression: Readonly<{
        leftEye: 100;
        rightEye: 100;
        lowerFace: 150;
        tongue: 32;
        pupil: 1;
    }>;
};
