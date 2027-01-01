// @acme/ui — pure presentational components (depends only on theme).
// Primitives: '@acme/ui/primitives' · styling wrappers: '@acme/ui/tw'.
// THE component index: check here before building any UI. `pnpm check:barrels`
// fails if a module in this package isn't reachable from an entry point.
// SOT: CONTRIBUTING.md (UI) · docs/pack/10-types-components-spec.md
// SOT-KEYWORDS: ui component index barrel kit presentational button card text

// layout
export { Container, type ContainerProps } from './layout/Container';

// core
export { Text, type TextProps } from './Text';
export { Heading, type HeadingProps } from './Heading';
export { Button, type ButtonProps } from './Button';
export { IconButton, type IconButtonProps } from './IconButton';
export { Card, type CardProps } from './Card';
export { Dial, type DialProps, type DialTemperature } from './Dial';
export { RoleScope, type RoleScopeProps } from './RoleScope';
export { TenantScope, type TenantScopeProps } from './TenantScope';
export { Badge, type BadgeProps } from './Badge';
export { MasteryBar, type MasteryBarProps } from './MasteryBar';
export { ProgressBar, type ProgressBarProps } from './ProgressBar';
export { ScheduleCard, type ScheduleCardProps } from './ScheduleCard';
export { InspectorSection, type InspectorSectionProps } from './InspectorSection';
export { StatCard, type StatCardProps } from './StatCard';
export { Avatar, type AvatarProps } from './Avatar';
export { Image, type ImageProps } from './Image';
export { BrandLockup, type BrandLockupProps } from './BrandLockup';
export { default as MoyoLearnLogo, type MoyoLearnLogoProps } from './MoyoLearnLogo';
export { default as MoyoMark, type MoyoMarkProps } from './MoyoMark';
export { TutorStage, type TutorStageProps, type TutorStageState } from './TutorStage';
export { TutorPresence, type TutorPresenceProps } from './TutorPresence';
export { isTutorRevealed, hasWorkPane } from './tutor-view';
export type { TutorPresencePreference, ResolvedTutorPresence } from './tutor-view';
export { LearningCanvas, type LearningCanvasProps } from './LearningCanvas';
export { Whiteboard, type WhiteboardProps } from './Whiteboard';
/*
  THE BOARD WITHOUT THE TRAY, for the one caller that has its own: the spatial
  route draws the controls as a rail in the scene, and its engine is the surface
  a texture is taken from — so a tray inside that surface would be drawn ON the
  child's paper, and the pointer would land a tray's height away from the ray.
  `Whiteboard` remains what every 2D surface mounts.
*/
export { WhiteboardBoard } from './whiteboard-board';
export type { WhiteboardBoardProps } from './whiteboard.types';
export { WhiteboardSheet, type WhiteboardSheetProps } from './WhiteboardSheet';
export type {
  WhiteboardCalibration,
  WhiteboardCalibrationFailure,
  WhiteboardDiff,
  WhiteboardDiffSource,
  WhiteboardHandle,
  WhiteboardHistory,
  WhiteboardInk,
  WhiteboardPointerSample,
  WhiteboardSnapshot,
  WhiteboardTool,
} from './whiteboard.types.ts';
export { SessionToolbar, type SessionToolbarProps } from './SessionToolbar';
export { MessageBubble, type MessageBubbleProps } from './MessageBubble';
export { StreamedText, type StreamedTextProps } from './StreamedText';
export { Composer, type ComposerProps } from './Composer';

// forms
export { TextField, type TextFieldProps, type PasteEventPayload } from './TextField';
export { Textarea, type TextareaProps } from './Textarea';
export { Select, type SelectProps } from './Select';
export { Checkbox, type CheckboxProps } from './Checkbox';
export { Switch, type SwitchProps } from './Switch';
export { FormField, type FormFieldProps } from './FormField';
export { ErrorMessage, type ErrorMessageProps } from './ErrorMessage';
export { SearchBar, type SearchBarProps } from './SearchBar';
export { DropZone, type DropZoneProps, type DropAsset } from './DropZone';
export { FileTrigger, type FileTriggerProps, type FileTriggerFile } from './file-trigger';
export { PasteWrapper } from './paste-wrapper';

// feedback
export { EmptyState, type EmptyStateProps } from './EmptyState';
// The other half of EmptyState: an answered zero is calm, an unanswered read is
// not, and the two must not share a component.
export { ReadFailure, type ReadFailureProps } from './ReadFailure';
export { LoadingSkeleton, type LoadingSkeletonProps } from './LoadingSkeleton';
export { Toast, type ToastProps } from './Toast';
export { ToastCard, type ToastCardProps } from './ToastCard';
export { notify, Toaster } from './notify';
export type { NotifyOptions, NotifyVariant } from './notify.shared';

// The contextual one-time tip (doc 37 §4). Filed with feedback rather than with
// the overlays below on purpose: it is deliberately NOT an overlay.
export { CoachMark, type CoachMarkProps } from './CoachMark';
export { useCoachMarkStore } from './coach-mark.store';
export type { CoachMarkId } from './coach-mark.store.shared';

// overlays + nav
export { Dialog, DialogCard, type DialogProps } from './Dialog';
export { Lightbox, type LightboxProps } from './Lightbox';
export { BottomSheet, SheetSurface, type BottomSheetProps } from './BottomSheet';
export { TabBar, type TabBarProps } from './TabBar';
export { Toolbar, type ToolbarProps } from './Toolbar';
export { TabBarAccessory, type TabBarAccessoryProps } from './TabBarAccessory';

// data
export { VirtualList, type VirtualListProps } from './VirtualList';
export { TrendLine, type TrendLineProps, type TrendPoint } from './TrendLine';
export {
  DataTable, SuppressibleValue, isSuppressed,
  type DataTableProps, type DataTableDensity, type ColumnDef, type Row, type Table, type Suppressible,
} from './DataTable';
export {
  DashboardShell,
  type DashboardShellProps,
  type NavGroup,
  type NavItem,
  type SidebarMode,
} from './DashboardShell';
export { NavDrawerButton, type NavDrawerButtonProps } from './NavDrawerButton';
export { useAppForm, withForm, useFieldContext, useFormContext, useFormStore } from './form';

export { SafeArea, type SafeAreaProps } from './SafeArea';
export * from './adaptive-navigation';
export {
  useReservedRegions,
  type FoldOcclusionType,
  type FoldOrientation,
  type FoldState,
  type ReservedRegion,
} from './reserved-regions';
export { KeyboardAwareScroll, type KeyboardAwareScrollProps } from './keyboard-aware';
export { KeyboardSticky, type KeyboardStickyProps } from './keyboard-aware';
export { SegmentedControl, type SegmentedControlProps, type SegmentedOption } from './SegmentedControl';
export { FieldGroup, type FieldGroupProps, type FieldSectionProps } from './FieldGroup';
export { Slider, type SliderProps } from './Slider';
export { Collapsible, type CollapsibleProps } from './Collapsible';
export { List, ListItem, type ListProps, type ListItemProps } from './List';
export { NativeSlot, type NativeSlotProps } from './NativeSlot';
export { Menu, type MenuProps, type MenuAction } from './Menu';
export { useSizeClass, type SizeClass } from './use-size-class';
export {
  Motion, AnimatePresence, createMotionComponent, createMotionAnimatedComponent,
  motion, MotionView, MotionText, FadeIn, ScaleIn, SlideUp, SlideIn, useHydrated, useReducedMotion,
  type MotionViewProps, type MotionTextProps, type MotionPresetProps, type SlideInProps,
} from './motion';
export { PressScale, type PressScaleProps } from './press-scale';
export { XrBoardButton, type XrBoardButtonProps } from './XrBoardButton';
export { useInstanceStore, useStore } from './use-instance-store';
export * from './audio';
export type { TutorAttachment, TutorAttachmentKind } from './tutor-attachment.ts';
export { ATTACHMENT_CHOICES, MAX_TUTOR_IMAGES, countImages } from './tutor-attachment.ts';
export { TutorThread, type TutorThreadProps } from './TutorThread';
export type { TutorMessage } from './tutor-message.ts';
export { ImageViewer, type ImageViewerProps } from './ImageViewer';

// adaptive panes — the list-detail navigator (doc 37 §3.2) and its chrome.
// The sub-barrel owns the full surface; everything reachable there is public.
export * from './adaptive-panes';

// The auth/marketing split (doc 37 §3.1). Layout, not navigation — it shares no
// machinery with adaptive-panes above, and deliberately so.
export {
  TwoPaneShell,
  type TwoPaneShellProps,
  type TwoPaneBrand,
  type TwoPaneBrandOrg,
  type TwoPaneBrandImage,
} from './TwoPaneShell';

// front-door field set (doc 38 §8, J-component-plan §2) — signup/login/handoff inputs.
export { OtpField, type OtpFieldProps, type OtpMode } from './OtpField';
export { LearnerCodeEntry, type LearnerCodeEntryProps } from './LearnerCodeEntry';
export { PasswordField, PasswordRules, type PasswordFieldProps, type PasswordRulesProps } from './PasswordField';
export { RoleChoiceCard, type RoleChoiceCardProps } from './RoleChoiceCard';
export {
  PlanCard,
  type PlanCardContext,
  type PlanCardData,
  type PlanCardProps,
  type PlanCardScope,
  type PlanTier,
} from './PlanCard';
export { planCardDecision, type PlanCardRender } from './plan-card-guard';

// cool-shell toolbelt (J-component-plan) — presentational; state stays with the owning screen.
export { FilterBar, type FilterBarProps } from './FilterBar';
export { Banner, type BannerProps } from './Banner';

// account sheet chrome (ADR-106, J §3) — content mounts app-side (features/profile).
export {
  AvatarSheet,
  AvatarSheetSurface,
  type AvatarSheetProps,
  type AvatarSheetSurfaceProps,
  type AvatarSheetRow,
  type AvatarSheetSection,
} from './AvatarSheet';

// stage board — the CRM kanban (J-component-plan §4). Sub-barrel owns the surface.
export * from './stage-board';

export { CalendarDatePicker, type CalendarDatePickerProps } from './CalendarDatePicker';
export { dayKey as calendarDayKey, pickerDate as calendarPickerDate } from './CalendarDatePicker.types';
