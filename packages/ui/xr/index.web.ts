// The same entry point on web, which renders no XR and loads no renderer.
//
// THERE IS NO XR ON WEB, and this file is how that is enforced rather than
// hoped for. `@reactvision/react-viro` publishes `dist/index.js` as its only
// entry and ships no web build of `ViroXRSceneNavigator`, so a web bundle that
// reaches it pulls native-only modules into `app.moyolearn.com` — and a headset
// whiteboard behind a browser tab would not be the feature anyway.
//
// What web DOES get is the pure things: the 16:10 layout function and the spatial
// tokens, which are arithmetic and constants. They are exported here because
// the same numbers describe the 2D board's geometry in tests, and because a
// shared entry point that answers "nothing" for half its names is an entry
// point every caller has to branch on.
// SOT: packages/ui/xr/index.native.ts
// SOT-KEYWORDS: xr index web entry point no viro unsupported platform fork stub

export {
  XrPanel,
  XrRail,
  XrBoardInk,
  XrBoardRaster,
  XrBoardLive,
  XrIcon,
  XrBoardSurface,
  probePremiumImports,
  BoardTextureHost,
  XrChatPanel,
  XrQuestionLine,
  XrPlacementControls,
} from './unsupported.web.tsx';
/* The prop types come from `.types.ts` files, never from the `.native` files
   that implement them. A type-only re-export is erased at build, but the
   specifier is still RESOLVED by a bundler — naming `XrRail.native.tsx` here
   would put Viro on the web resolver's path. See `web-condition.test.ts`. */
/* Names, not renderers — see `material-names.ts`. */
export { XR_MATERIAL, inkMaterial } from './material-names.ts';
/* Shared placement math has no renderer dependency. */
export { worldSlot, xrRotateY } from './world-slot.ts';
export { dragStep, movePlacement, workspaceHeadOf, WORKSPACE_DRAG_MAX_STEP_M } from './workspace-drag.ts';
export { addOffset, carrierPosition, ZERO_OFFSET } from './carrier-drag.ts';
export { useCarrierDrag, type CarrierDrag, type CarrierDragOptions, type CarrierNode } from './use-carrier-drag.ts';
export { panelMediaArea } from './premium/panel-media-area.ts';
/* Pen arbitration and plane geometry are pure — no renderer in any of them. */
export { BoardPointer } from './board-pointer.ts';
export { xrDragPlane, xrSurfaceLocal, type XrDragPlane } from './surface-drag.ts';
export {
  SpatialStylusBoardInput,
  SPATIAL_STYLUS_SOURCE,
  type SpatialBoardGeometry,
  type SpatialStylusFrame,
} from './spatial-stylus-board-input.ts';

export type { XrRailProps } from './XrRail.types.ts';
export type { XrBoardTrayProps } from './XrBoardTray.types.ts';
export type { XrBoardInkProps } from './XrBoardInk.types.ts';
export type { XrBoardRasterProps } from './XrBoardRaster.types.ts';
export type { XrBoardLiveProps } from './XrBoardLive.types.ts';
export type { XrIconProps } from './XrIcon.types.ts';
export type { XrBoardSurfaceProps } from './XrBoardSurface.types.ts';
export type {
  BoardTextureBinding,
  BoardTextureHostProps,
} from './BoardTextureHost.types.ts';
export type {
  XrChatPanelProps,
  XrChatRow,
  XrChatAction,
} from './XrChatPanel.types.ts';
export type {
  XrQuestionLineProps,
  XrPlacementControlsProps,
} from './XrOrnaments.types.ts';
/* Colour constants are plain strings off the token file — no renderer in them,
   so the web fork answers with the same values rather than with nothing. */
export { XR_COLOR, XR_SURFACE } from './xr-colors.ts';
export {
  boardComposition,
  boardLayer,
  boardSurfacePixels,
  boardTrayGrid,
  boardTrayHeight,
  minHitSize,
  railContentHeight,
  railGrid,
  railWidthFor,
  spatialDistance,
  spatialFontSize,
  spatialLabelFontSize,
  spatialLabelScale,
  spatialLayer,
  spatialSpacing,
  spatialTarget,
  spatialTextHeight,
  spatialType,
  type SpatialBand,
  type SpatialTypeStep,
} from './spatial-tokens.ts';
export {
  BOARD_ASPECT,
  layoutBoard,
  type BoardLayout,
  type BoardLayoutMiss,
} from './board-layout.ts';
export { placeInFrontOf, type XrHeadPose, type XrPlaceInput } from './board-placement.ts';
/* Pure geometry + command vocabulary for the Rive-framed board — no renderer. */
export {
  CHROME_ARTBOARD,
  CONTENT_BAND,
  CONTENT_RECT_PANEL,
  INK_ROW,
  PANEL_HEIGHT_M,
  PANEL_WIDTH_M,
  TITLE_BAND,
  TOOLBAR_BAND,
  TOOL_ROW,
  artboardCenter,
  artboardToPanel,
  contentAnchorWorld,
  type ArtboardRect,
  type PanelRect,
} from './board-chrome-layout.ts';
export {
  BOARD_COMMAND,
  decodeBoardCommand,
  inkToRive,
  toolToRive,
  type BoardChromeIntent,
} from './board-chrome-commands.ts';
/* Pure — no renderer in it; the web build may name the shapes. */
export { natalieMorphs, MORPH_FLOOR } from './natalie-morphs.ts';
export type { NatalieMorph, NatalieShape } from './natalie-morphs.ts';
/* Pure, so web gets it too — it is a parser, not a renderer. */
export { strokeOf, type StrokeGeometry } from './stroke-of.ts';
/* Likewise a set difference, not a renderer. */
export { uncoveredRecords } from './raster-coverage.ts';
export type {
  XrCompanion,
  XrOrnament,
  XrPanelProps,
  XrPanelState,
  XrPlacement,
  XrSurfaceInput,
  XrVector3,
} from './XrPanel.types.ts';
/* The dynamic question panel's pure surface — contracts, layout resolver,
   command vocabulary and shared geometry carry no renderer, so web tests
   and tooling get the same names. */
export {
  QUESTION_COMMAND,
  decodeQuestionCommand,
  phaseToRive,
  type QuestionChromeIntent,
} from './question-commands.ts';
export {
  QUESTION_ARTBOARD,
  QUESTION_CHOICE_RAIL,
  QUESTION_CONTENT_BAND,
  QUESTION_CONTENT_RECT_PANEL,
  QUESTION_FOOTER_BAND,
  QUESTION_HEADER_BAND,
  QUESTION_PANEL_HEIGHT_M,
  QUESTION_PANEL_WIDTH_M,
  QUESTION_SCALE,
  questionArtboardCenter,
  questionArtboardToPanel,
  questionSurfacePixels,
  type QuestionArtboardRect,
  type QuestionPanelRect,
} from './question-chrome-layout.ts';
export {
  resolveQuestionLayout,
  type QuestionLayout,
  type QuestionLayoutKind,
  type QuestionLayoutViewport,
} from './question-layout.ts';
export {
  MAX_RIVE_CHOICES,
  type LearningSubject,
  type QuestionChoice,
  type QuestionEvaluation,
  type QuestionInteraction,
  type XrAnswerDraft,
  type XrLearningQuestion,
  type XrQuestionFeedback,
  type XrQuestionOutcome,
  type XrQuestionPhase,
} from './question-contract.ts';
export {
  normalizeXrQuestion,
  type NormalizedQuestion,
} from './question-normalize.ts';
export {
  SUBJECT_CAPABILITIES,
  interactionSupported,
  type SubjectCapabilities,
} from './question-capabilities.ts';
export { criticalMediaOf, secondaryMediaOf } from './question-ready.ts';
export {
  XR_FIXTURE_SEQUENCE,
  XR_QUESTION_FIXTURES,
  fixtureById,
} from './question-fixtures.ts';
export {
  type DiagramLabel,
  type MapMarker,
  type QuestionContentBlock,
  type QuestionContentBlockType,
  type QuestionMediaSource,
  type StructuredChart,
  type TableCell,
  type TableColumn,
  type TableRow,
  type TimelineEvent,
} from './question-content.ts';

export type { BoardChromeHandlers, BoardChromePresentation } from './board-chrome.types.ts';
export { questionPages } from './question-pages.ts';
export { boardCommandEnabled } from './board-chrome-commands.ts';
export { bindBoardChrome, type BoardChromeBinding } from './board-chrome-bind.ts';
export { bindQuestionChrome, type QuestionChromeHandlers, type QuestionChromePresentation, type QuestionChromeBinding } from './question-chrome-bind.ts';
/* The tutor room: placement, caption wrapping and colours — no renderer in any of them. */
export {
  boardFace, clearOfNatalie, DOCK, keyRow, PANEL, panelFrame, PRELOADER, ROOM, roomPose, stepAside, yawToward,
  type BoardKey, type PanelFrame, type RoomArrangement, type RoomPanelId, type RoomPose, type RoomStation,
} from './room-layout.ts';
export { chatTurns, chatWindow, sentences, textEms, wrapLines, type ChatSlice, type ChatTurn, type ChatWindow } from './room-chat.ts';
export { LEAD_GAP, lessonSheet, type LessonSheet } from './room-lesson.ts';
export { PAPER_SHADE, ROOM_INK, ROOM_PALETTE, roomMaterial, type RoomInk } from './room-palette.ts';
export { BOARD_INKS, inkLabel } from './board-controls.ts';
