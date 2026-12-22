/**
 * `@acme/avatar/body` — the three.js-dependent half.
 *
 * Split from the package barrel on a hard line: everything behind `@acme/avatar`
 * imports no renderer at all and runs in Node; everything here needs three.js.
 * Keeping that line visible in the import path means a surface that only wants
 * the idle engine or the viseme sampler cannot accidentally pull a renderer in
 * behind a barrel (doc 20 — Metro does not tree-shake).
 *
 * SOT: docs/pack/22-embodied-tutor-avatar-spec.md §5
 * SOT-KEYWORDS: avatar body entrypoint three skinned rig conform neck-align public-api
 */

export { loadBody, type Body, type BodyManifest } from './body.ts';
export {
  createBodyRig,
  type BodyRig,
  type GNMNeckDrive,
  type GesturePose,
} from './body-frame.ts';
export {
  NECK_ALIGN_FROM,
  NECK_ALIGN_TO,
  assertNeckAlign,
  loadNeckAlign,
  type NeckAlign,
} from './neck-align.ts';
export { parseSkirtConform, validateSkirtConformRig } from './skirt-conform.ts';
// Braid chains on the GNM body GLB. No loader calls this yet; see the header
// of braids.ts for where it plugs in.
export {
  BRAID_FIXED_STEP_S,
  BRAID_MAX_FRAME_S,
  NATALIE_BRAIDS_KEY,
  NATALIE_BRAIDS_VERSION,
  createBraidRig,
  findNatalieBraids,
  parseNatalieBraids,
  type BraidChain,
  type BraidCollider,
  type BraidParams,
  type BraidRig,
  type NatalieBraids,
  type Vec3Tuple,
} from './braids.ts';

// The Humano presence driver — the per-frame writer for the shipped marketing
// body. Three-dependent (it poses bones), so it lives on this side of the line.
export {
  GAZE_RANGE_DEG,
  HUMANO_BONES,
  LIP_ZERO,
  createHumanoPresence,
  gazeMorphs,
  lipFromOpenness,
  sanitizeNodeName,
  type ConversationPhase,
  type HumanoBoneKey,
  type HumanoInput,
  type HumanoPresence,
  type LipShape,
} from './presence/humano.ts';
export type { SkirtConformData, SkirtConformMeta } from './conform/types.ts';
// The shot. Pure bounds maths, but it takes a camera, so it is on this side of
// the line with everything else that touches three.
export { TARGET_FILL, frameBody } from './presence/framing.ts';

export {
  createSkirtConformDriver,
  type SkirtConformDriver,
} from './conform/driver.ts';
export { sha256, sha256Float32, sha256Hex } from './crypto/sha256.ts';

// The stage: rig, IBL, shadows, tone mapping, post chain.
export {
  DEFAULT_TONE_MAPPING,
  OUTPUT_COLOR_SPACE,
  RIG,
  TONE_MAPPING_CHOICES,
  applyToneMapping,
  chooseToneMapping,
  createStage,
  initRectAreaLights,
  type Stage,
  type StageOptions,
  type StageStats,
  type ToneMappingName,
} from './stage.ts';

// Materials — three.js node materials, so they live here rather than on the
// three-free barrel.
export {
  SKIN_CURVATURE_ATTRIBUTE,
  SKIN_DEFAULTS,
  SKIN_THICKNESS_ATTRIBUTE,
  SkinLightingModel,
  SkinNodeMaterial,
  createSkinUniforms,
  skinEmissiveNode,
  type SkinMaterialOptions,
  type SkinParams,
  type SkinUniforms,
} from './materials/skin.ts';
export {
  CURVATURE_REFERENCE,
  THICKNESS_REFERENCE,
  bakeSkinAux,
  type Geometry as SkinAuxGeometry,
  type SkinAux,
  type VectorAttribute,
} from './materials/skin-aux.ts';
export {
  bakeHairAux,
  bakeHairTangents,
  type HairAux,
  type HairGeometry,
  type HairTangents,
} from './materials/hair-aux.ts';
export { buildMeshGrid, type MeshGrid } from './materials/mesh-grid.ts';
export { dropInertVertexColors } from './materials/inert-vertex-colors.ts';
export {
  bakeMouthCavity,
  type MouthCavityBake,
  type MouthGeometry,
} from './materials/mouth-cavity.ts';
export { bakeEyeAux, type EyeAux, type EyeFit } from './materials/eye-aux.ts';
export {
  EYE_AUX_ATTRIBUTE,
  EYE_SURFACES,
  createEyeUniforms,
  makeEyeMaterials,
  type EyeAuxMeta,
  type EyeMaterials,
  type EyeSurface,
  type EyeUniforms,
} from './materials/eyes.ts';
export {
  HAIR_PHASE_ATTRIBUTE,
  HAIR_T_ATTRIBUTE,
  createHairMaterial,
  createHairUniforms,
  hairSwayNode,
  type HairDebugMode,
  type HairMaterial,
  type HairMaterialOptions,
  type HairUniforms,
} from './materials/hair.ts';
export {
  DENIM_PHASE_CHANNEL,
  GARMENT_REST_ATTRIBUTE,
  createDenimMaterial,
  createDenimUniforms,
  denimColorNode,
  denimRoughnessNode,
  seedPhase,
  type DenimMaterial,
  type DenimMaterialOptions,
  type DenimRegion,
  type DenimUniforms,
} from './materials/denim.ts';
export {
  CAVITY_ATTRIBUTE,
  CAVITY_FLOOR,
  buildCavityAttribute,
  cavityColorNode,
  makeMouthMaterials,
  type MouthCavity,
  type MouthMaterials,
} from './materials/mouth.ts';
export {
  BROW_FADE_AMOUNT,
  BROW_FADE_START,
  BROW_TIP_ATTRIBUTE,
  browOpacityNode,
  createBrowMaterial,
  type BrowMaterial,
  type BrowMaterialOptions,
} from './materials/brow.ts';

// Lashes — geometry plus the material for the offline-baked strand texture.
export {
  LOWER_LENGTH,
  ROWS,
  TILE_METRES,
  UPPER_LENGTH,
  assertMarginBounds,
  configureLashTexture,
  createLashMaterial,
  createLashes,
  type LashLines,
  type Lashes,
} from './lashes.ts';

// The GPU head path (doc 22 §4 row 14). Gated — `canUseComputeHead` decides,
// and a `false` verdict means the CPU path in `@acme/avatar/gnm` stays in use.
export {
  POSITION_STORAGE_ATTRIBUTE,
  WEBGPU_DEFAULT_LIMITS,
  canUseComputeHead,
  createHeadCompute,
  dispatchHead,
  evaluateOnCpu,
  headComputeRequirement,
  packExpressionBasis,
  type AdapterLimits,
  type ComputeGate,
  type HeadCompute,
  type HeadComputeRequirement,
  type HeadComputeSource,
} from './compute/head.ts';

// The CDN capability manager. Not three-dependent, but it is the thing that
// hands the loaders their file URIs, so it belongs beside them.
export {
  REQUIRED_RN_GLOBALS,
  assertLoadableInReactNative,
  assetsForTier,
  downloadBytesForTier,
  resolveAssets,
  tierMeets,
  validateManifest,
  type AssetEntry,
  type AssetHost,
  type AssetKind,
  type AssetManifest,
  type AssetTier,
  type ResolveOptions,
  type ResolvedAsset,
} from './assets.ts';

// Dev/QA only — the product camera is authored (doc 23), never orbited.
export {
  DEFAULT_ORBIT_LIMITS,
  createOrbitControls,
  type OrbitControls,
  type OrbitControlsOptions,
  type OrbitLimits,
} from './controls.ts';

// The golden gate. `golden.ts` is the DEVICE half and imports nothing Hermes
// lacks; `png.ts`/`pixel-diff.ts` are the HOST half (node:zlib) and are reached
// through `tools/golden-compare.ts`, not through this barrel.
export {
  GOLDEN_BUDGET,
  GOLDEN_CAMERAS,
  GOLDEN_FRAME_MS,
  GOLDEN_SEED,
  GOLDEN_STOP_AT,
  WARMUP_FRAMES,
  assertCaptureInvariants,
  captureGoldens,
  formatReport,
  summarise,
  type CameraVerdict,
  type CaptureInvariants,
  type CaptureOptions,
  type GoldenCamera,
  type GoldenFrame,
  type GoldenReport,
  type GoldenTarget,
} from './testing/golden.ts';
export {
  GOLDEN_HEIGHT,
  GOLDEN_WIDTH,
  createOffscreenTarget,
  degToRad,
  describeCapture,
  type OffscreenTarget,
  type OffscreenTargetOptions,
} from './testing/offscreen-target.ts';

// GNM Body v4's verified interchange contract; no GNM runtime weights are bundled.
export {
  GNM_BODY_V4,
  assertGNMBodyV4Meta,
  assertGNMBodyV4Pose,
  copyGNMBodyV4Expression,
  copyGNMBodyV4Identity,
  createGNMBodyV4NeutralPose,
  gnmBodyV4RegionDimensions,
  type GNMBodyV4Pose,
  type GNMBodyV4RuntimeMeta,
} from './gnm/body-v4-contract.ts';
