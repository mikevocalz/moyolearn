'use client';
/**
 * THE NYC-TRON WEB HOST — what `react-native` means to @nyc-tron/ui on web.
 *
 * NYC-Tron UI (https://github.com/mikevocalz/NYC-Tron-UI, release/v2-stable)
 * is written against React Native: every control is a `View`, `Text`,
 * `Pressable` or `TextInput` carrying Tailwind classes in `className`. On
 * native, Uniwind reads that prop. On web, react-native-web 0.21 builds the DOM
 * `class` attribute from `style` only and silently DROPS `className`, so the
 * kit rendered unstyled under Next and Vite, and every press control came out
 * as a `<div role="button">`.
 *
 * The web bundlers (tooling/tron-host — Vite resolveId, the Turbopack loader,
 * the Metro web resolver) send `react-native` to THIS module, and only when the
 * importing file lives inside `node_modules/@nyc-tron/**`. Everything else in
 * the app keeps plain react-native-web. This module is react-native-web with
 * the host components replaced:
 *
 *   View, Text, TextInput, ScrollView, FlatList, Image, ActivityIndicator,
 *   Switch, Modal, Animated.*  react-native-web's own component, with
 *                              `className` (and `contentContainerClassName`)
 *                              turned into a styleq `$$css` entry so it reaches
 *                              the DOM. RNW already maps `role` /
 *                              `accessibilityRole` to the semantic element
 *                              (header → <h2 aria-level>, list → <ul>,
 *                              listitem → <li>, navigation → <nav>,
 *                              article → <article>, form → <form> …),
 *                              `nativeID` → `id`, and `accessibility*` →
 *                              `aria-*`.
 *   Text                       a <span> (not RNW's top-level <div>), so a
 *                              label inside a <button> stays phrasing content.
 *   Pressable                  a real <button type="button"> — or <a href>
 *                              when Tron passes `href` — honouring the
 *                              Pressable contract: `style` and `children` as
 *                              functions of {pressed, hovered, focused},
 *                              onPress → click (so Enter/Space work natively),
 *                              onPressIn/Out, onLongPress, onHoverIn/Out,
 *                              focus/blur, `disabled` → the native attribute.
 *                              A Pressable nested inside another one renders a
 *                              focusable <div> with its role instead, because
 *                              a <button> inside a <button> is re-parented by
 *                              the HTML parser and breaks hydration.
 *
 * Native never sees this file: Metro (iOS/Android) resolves real react-native,
 * where Uniwind handles `className`.
 *
 * SOT: docs/ui/nyc-tron.md · tooling/tron-host/
 * SOT-KEYWORDS: nyc-tron tron host web react-native-web className semantic
 *               button pressable resolver alias
 */
import * as React from 'react';
import {
  ActivityIndicator as RNActivityIndicator,
  Animated as RNAnimated,
  FlatList as RNFlatList,
  Image as RNImage,
  Modal as RNModal,
  ScrollView as RNScrollView,
  StyleSheet,
  Switch as RNSwitch,
  TextInput as RNTextInput,
  View as RNView,
  unstable_createElement as createElement,
} from 'react-native-web';
import propsToAccessibilityComponent from 'react-native-web/dist/modules/AccessibilityUtil/propsToAccessibilityComponent';
import createDOMProps from 'react-native-web/dist/modules/createDOMProps';
import * as forwardedProps from 'react-native-web/dist/modules/forwardedProps';
import pick from 'react-native-web/dist/modules/pick';
import useElementLayout from 'react-native-web/dist/modules/useElementLayout';
import useHover from 'react-native-web/dist/modules/useHover';
import useMergeRefs from 'react-native-web/dist/modules/useMergeRefs';
import usePlatformMethods from 'react-native-web/dist/modules/usePlatformMethods';
import usePressEvents from 'react-native-web/dist/modules/usePressEvents';
import useResponderEvents from 'react-native-web/dist/modules/useResponderEvents';
import TextAncestorContext from 'react-native-web/dist/exports/Text/TextAncestorContext';
import { LocaleProvider } from 'react-native-web/dist/modules/useLocale';

export * from 'react-native-web';

type AnyProps = Record<string, unknown> & {
  className?: string;
  style?: unknown;
  children?: React.ReactNode;
};

/**
 * `className` as a styleq compiled entry: `{ $$css: true, <key>: classes }`.
 * styleq copies the value into the DOM class list and never inlines it, which
 * is the same contract Uniwind's own web components and react-native-css use.
 * The key is not a CSS property, so it never de-duplicates a real style.
 */
const asClass = (className: unknown) =>
  typeof className === 'string' && className.trim() !== ''
    ? ({ $$css: true, tron: className } as unknown as object)
    : undefined;

const withClass = (style: unknown, className: unknown) => {
  const cls = asClass(className);
  return cls ? [style, cls] : style;
};

/** Wrap an RNW component so `className` (and named class props) reach the DOM. */
function classed<P extends AnyProps>(
  Component: React.ComponentType<P>,
  displayName: string,
  extra: Record<string, string> = {},
) {
  const Wrapped = React.forwardRef<unknown, P>(function Classed(props, ref) {
    const next: AnyProps = { ...props };
    next.style = withClass(props.style, props.className);
    delete next.className;
    for (const [classProp, styleProp] of Object.entries(extra)) {
      if (classProp in next) {
        next[styleProp] = withClass(next[styleProp], next[classProp]);
        delete next[classProp];
      }
    }
    return React.createElement(Component as React.ComponentType<AnyProps>, { ...next, ref });
  });
  Wrapped.displayName = displayName;
  return Wrapped as unknown as React.ComponentType<P & { className?: string }>;
}

export const View = classed(RNView as never, 'TronHost(View)');
export const ScrollView = classed(RNScrollView as never, 'TronHost(ScrollView)', {
  contentContainerClassName: 'contentContainerStyle',
});
export const FlatList = classed(RNFlatList as never, 'TronHost(FlatList)', {
  contentContainerClassName: 'contentContainerStyle',
  columnWrapperClassName: 'columnWrapperStyle',
  ListHeaderComponentClassName: 'ListHeaderComponentStyle',
  ListFooterComponentClassName: 'ListFooterComponentStyle',
});
export const Image = classed(RNImage as never, 'TronHost(Image)');
export const Modal = RNModal;
export const TextInput = classed(RNTextInput as never, 'TronHost(TextInput)');
export const Switch = classed(RNSwitch as never, 'TronHost(Switch)');

/**
 * Spinner: follows the text colour of its context unless Tron passes a colour,
 * instead of react-native-web's fixed blue.
 */
const ClassedActivityIndicator = classed(RNActivityIndicator as never, 'TronHost(ActivityIndicator)');
export function ActivityIndicator(props: AnyProps & { color?: string; colorClassName?: string }) {
  const { colorClassName, ...rest } = props;
  return <ClassedActivityIndicator color="currentColor" {...rest} className={[rest.className, colorClassName].filter(Boolean).join(' ') || undefined} />;
}

// ---- Text: a <span> ---------------------------------------------------------

const textForwardList = Object.assign(
  {},
  forwardedProps.defaultProps,
  forwardedProps.accessibilityProps,
  forwardedProps.clickProps,
  forwardedProps.focusProps,
  forwardedProps.keyboardProps,
  forwardedProps.mouseProps,
  forwardedProps.touchProps,
  forwardedProps.styleProps,
  { href: true, lang: true, pointerEvents: true },
);

const baseText = {
  backgroundColor: 'transparent',
  border: '0 solid black',
  boxSizing: 'border-box',
  display: 'inline',
  listStyle: 'none',
  margin: 0,
  padding: 0,
  position: 'relative',
  textDecoration: 'none',
  whiteSpace: 'pre-wrap',
  wordWrap: 'break-word',
};

/**
 * The resets are compiled as RNW "$raw" rules (one low-precedence class, like
 * RNW's own `css-view-*` / `css-text-*`) so Tron's utility classes override
 * them. They are referenced by the OBJECT, never by `StyleSheet.create`'s
 * return keys: RNW resolves a style through an identity map from the object it
 * compiled, and the key shape it hands back (`root$raw`, not `root`) is an
 * implementation detail that silently dropped the reset once already.
 */
// Root text keeps RNW's reset (colour and font stated, not inherited) so a
// Tron label looks the same as before; nested text inherits.
const textRootReset = { ...baseText, color: 'inherit', font: 'inherit', textAlign: 'start' };
const textNestedReset = {
  ...baseText,
  color: 'inherit',
  font: 'inherit',
  textAlign: 'inherit',
  whiteSpace: 'inherit',
};

const textStyles = StyleSheet.create({
  root$raw: textRootReset,
  nested$raw: textNestedReset,
  oneLine: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    wordWrap: 'normal',
  },
  multiLine: {
    display: '-webkit-box',
    maxWidth: '100%',
    overflow: 'clip',
    textOverflow: 'ellipsis',
    WebkitBoxOrient: 'vertical',
  },
  selectable: { userSelect: 'text' },
  notSelectable: { userSelect: 'none' },
  pressable: { cursor: 'pointer' },
} as never) as Record<string, object>;

type TextProps = AnyProps & {
  numberOfLines?: number;
  onPress?: (event: unknown) => void;
  onClick?: (event: unknown) => void;
  onLayout?: (event: unknown) => void;
  selectable?: boolean;
  href?: string;
};

export const Text = React.forwardRef<unknown, TextProps>(function TronText(props, forwardedRef) {
  'use no memo';
  const {
    className, numberOfLines, onClick, onLayout, onPress, selectable, style, ellipsizeMode: _e,
    adjustsFontSizeToFit: _a, minimumFontScale: _m, allowFontScaling: _f, maxFontSizeMultiplier: _x,
    ...rest
  } = props as TextProps & Record<string, unknown>;
  const hasTextAncestor = React.useContext(TextAncestorContext) as boolean;
  const hostRef = React.useRef(null);
  useElementLayout(hostRef, onLayout);
  const handleClick = React.useCallback(
    (e: { stopPropagation(): void }) => {
      if (onClick != null) onClick(e);
      else if (onPress != null) {
        e.stopPropagation();
        onPress(e);
      }
    },
    [onClick, onPress],
  );
  const supported = pick(rest, textForwardList) as Record<string, unknown>;
  if (!hasTextAncestor) supported.dir = (rest.dir as string | undefined) ?? 'auto';
  if (onClick || onPress) supported.onClick = handleClick;
  supported.style = [
    numberOfLines != null && numberOfLines > 1 && { WebkitLineClamp: numberOfLines },
    hasTextAncestor ? textNestedReset : textRootReset,
    numberOfLines === 1 && textStyles.oneLine,
    numberOfLines != null && numberOfLines > 1 && textStyles.multiLine,
    style,
    selectable === true && textStyles.selectable,
    selectable === false && textStyles.notSelectable,
    onPress && textStyles.pressable,
    asClass(className),
  ];
  const platformMethodsRef = usePlatformMethods({ pointerEvents: supported.pointerEvents, style: supported.style });
  const ref = useMergeRefs(hostRef, platformMethodsRef, forwardedRef);
  const element = createElement(rest.href != null ? 'a' : 'span', { ...supported, ref });
  return hasTextAncestor ? element : (
    <TextAncestorContext.Provider value={true}>{element}</TextAncestorContext.Provider>
  );
});
(Text as { displayName?: string }).displayName = 'TronHost(Text)';

// ---- Pressable: a real <button> ---------------------------------------------

/** True inside a host Pressable — a nested press target must not be a <button>. */
const InsidePressable = React.createContext(false);

const pressForwardList = Object.assign(
  {},
  forwardedProps.defaultProps,
  forwardedProps.accessibilityProps,
  forwardedProps.clickProps,
  forwardedProps.focusProps,
  forwardedProps.keyboardProps,
  forwardedProps.mouseProps,
  forwardedProps.touchProps,
  forwardedProps.styleProps,
  { href: true, lang: true, onScroll: true, onWheel: true, pointerEvents: true, hrefAttrs: true },
);

// A <button> carries user-agent chrome (font, colour, centring, padding,
// appearance). Reset it to the RN View box model so Tron's classes describe
// the whole look, as they do on native. Referenced by object (see textRootReset).
const pressBoxReset = {
  alignContent: 'flex-start',
  alignItems: 'stretch',
  appearance: 'none',
  backgroundColor: 'transparent',
  border: '0 solid black',
  boxSizing: 'border-box',
  color: 'inherit',
  display: 'flex',
  flexBasis: 'auto',
  flexDirection: 'column',
  flexShrink: 0,
  font: 'inherit',
  listStyle: 'none',
  margin: 0,
  minHeight: 0,
  minWidth: 0,
  padding: 0,
  position: 'relative',
  textAlign: 'inherit',
  textDecoration: 'none',
  zIndex: 0,
};

const pressStyles = StyleSheet.create({
  box$raw: pressBoxReset,
  active: { cursor: 'pointer', touchAction: 'manipulation' },
  disabled: { pointerEvents: 'box-none' },
} as never) as Record<string, object>;

type PressState = { pressed: boolean; hovered: boolean; focused: boolean };
type PressableProps = AnyProps & {
  children?: React.ReactNode | ((state: PressState) => React.ReactNode);
  style?: unknown | ((state: PressState) => unknown);
  disabled?: boolean | null;
  href?: string;
  hrefAttrs?: { download?: unknown; rel?: string; target?: string };
  onLayout?: (event: unknown) => void;
  onPress?: (event: unknown) => void;
  onPressIn?: (event: unknown) => void;
  onPressOut?: (event: unknown) => void;
  onPressMove?: (event: unknown) => void;
  onLongPress?: (event: unknown) => void;
  onHoverIn?: (event: unknown) => void;
  onHoverOut?: (event: unknown) => void;
  onFocus?: (event: unknown) => void;
  onBlur?: (event: unknown) => void;
  onKeyDown?: (event: unknown) => void;
  onContextMenu?: (event: unknown) => void;
  delayLongPress?: number;
  delayPressIn?: number;
  delayPressOut?: number;
  tabIndex?: number;
  testOnly_pressed?: boolean;
  testOnly_hovered?: boolean;
};

export const Pressable = React.memo(
  React.forwardRef<unknown, PressableProps>(function TronPressable(props, forwardedRef) {
    // Ported from react-native-web's Pressable: keep its update semantics.
    'use no memo';
    const {
      children, className, delayLongPress, delayPressIn, delayPressOut, disabled, onBlur,
      onContextMenu, onFocus, onHoverIn, onHoverOut, onKeyDown, onLayout, onLongPress, onPress,
      onPressIn, onPressMove, onPressOut, style, tabIndex, testOnly_hovered, testOnly_pressed,
      hrefAttrs, android_ripple: _r, android_disableSound: _s, unstable_pressDelay: _u,
      hitSlop: _h, pressRetentionOffset: _p, cancelable: _c,
      ...rest
    } = props as PressableProps & Record<string, unknown>;
    const nested = React.useContext(InsidePressable);
    const [hovered, setHovered] = React.useState(false);
    const [focused, setFocused] = React.useState(false);
    const [pressed, setPressed] = React.useState(false);
    const hostRef = React.useRef<HTMLElement | null>(null);
    useElementLayout(hostRef, onLayout);
    const off = disabled === true;
    const pressConfig = React.useMemo(
      () => ({
        delayLongPress,
        delayPressStart: delayPressIn,
        delayPressEnd: delayPressOut,
        disabled: off,
        onLongPress,
        onPress,
        onPressChange: setPressed,
        onPressStart: onPressIn,
        onPressMove,
        onPressEnd: onPressOut,
      }),
      [delayLongPress, delayPressIn, delayPressOut, off, onLongPress, onPress, onPressIn, onPressMove, onPressOut],
    );
    const pressHandlers = usePressEvents(hostRef, pressConfig) as Record<string, (e: unknown) => void>;
    // The press start/end (pressed state, onPressIn/Out, long press) runs on
    // RNW's responder system, which a host <View> wires itself. A raw element
    // does not, so wire it here exactly as View does; the DOM handlers
    // (click, keydown, contextmenu) go on the element below.
    const {
      onStartShouldSetResponder, onResponderGrant, onResponderMove, onResponderRelease,
      onResponderTerminate, onResponderTerminationRequest, ...domPressHandlers
    } = pressHandlers;
    useResponderEvents(hostRef, {
      onStartShouldSetResponder,
      onResponderGrant,
      onResponderMove,
      onResponderRelease,
      onResponderTerminate,
      onResponderTerminationRequest,
    });
    useHover(hostRef, {
      contain: true,
      disabled: off,
      onHoverChange: setHovered,
      onHoverStart: onHoverIn,
      onHoverEnd: onHoverOut,
    });
    const state: PressState = {
      hovered: hovered || testOnly_hovered === true,
      focused,
      pressed: pressed || testOnly_pressed === true,
    };
    const isSelf = (e: { nativeEvent?: { target?: unknown }; target?: unknown }) =>
      (e.nativeEvent?.target ?? e.target) === hostRef.current;

    const href = typeof rest.href === 'string' ? rest.href : undefined;
    const supported = pick(rest, pressForwardList) as Record<string, unknown>;
    // The element is chosen HERE and kept: `href` → <a>, a landmark role RNW
    // maps (listitem → <li>, article → <article> …) → that element, otherwise
    // <button> — or a focusable <div> when nested inside another Pressable,
    // because the HTML parser re-parents a <button> inside a <button>.
    // RNW's `createElement` would re-derive the tag from the role and turn
    // Tron's accessibilityRole="button" back into <button> (nested) or drop
    // the <a> for an href, so the DOM props are built with `createDOMProps`.
    const landmark = propsToAccessibilityComponent(supported) as string | undefined;
    const component: string =
      href != null ? 'a' : landmark != null && landmark !== 'button' ? landmark : nested ? 'div' : 'button';
    Object.assign(supported, domPressHandlers);
    supported['aria-disabled'] = off || (rest['aria-disabled'] as boolean | undefined) || undefined;
    // A press target with no role is a button; <button>/<a> say so themselves,
    // a nested <div> has to say it.
    if (component === 'div' && supported.role == null && supported.accessibilityRole == null) {
      supported.role = 'button';
    }
    // A disabled link must not navigate: `pointer-events` alone leaves its
    // children clickable and a scripted/keyboard click still follows the href.
    supported.onClick = (e: { preventDefault(): void }) => {
      if (off && component === 'a') e.preventDefault();
      domPressHandlers.onClick?.(e);
    };
    supported.onFocus = (e: never) => {
      if (isSelf(e)) {
        setFocused(true);
        onFocus?.(e);
      }
    };
    supported.onBlur = (e: never) => {
      if (isSelf(e)) {
        setFocused(false);
        onBlur?.(e);
      }
    };
    supported.onKeyDown = (e: never) => {
      domPressHandlers.onKeyDown?.(e);
      onKeyDown?.(e);
    };
    supported.onContextMenu = (e: never) => {
      domPressHandlers.onContextMenu?.(e);
      onContextMenu?.(e);
    };
    supported.tabIndex =
      tabIndex !== undefined ? tabIndex : off || rest.focusable === false ? -1 : 0;
    if (component === 'a' && hrefAttrs != null) {
      if (hrefAttrs.download != null) supported.download = hrefAttrs.download;
      if (hrefAttrs.rel != null) supported.rel = hrefAttrs.rel;
      if (typeof hrefAttrs.target === 'string') {
        supported.target = hrefAttrs.target.charAt(0) !== '_' ? `_${hrefAttrs.target}` : hrefAttrs.target;
      }
    }
    supported.style = [
      pressBoxReset,
      off ? pressStyles.disabled : pressStyles.active,
      typeof style === 'function' ? (style as (s: PressState) => unknown)(state) : style,
      asClass(className),
    ];
    const platformMethodsRef = usePlatformMethods({ pointerEvents: supported.pointerEvents, style: supported.style });
    const ref = useMergeRefs(hostRef, platformMethodsRef, forwardedRef);
    // The handlers in `supported` read hostRef in events only (RNW's own
    // Pressable does the same); the compiler cannot see that through a call.
    // eslint-disable-next-line react-hooks/refs
    const domProps = createDOMProps(component, supported) as Record<string, unknown>;
    let element: React.ReactElement = React.createElement(
      component,
      { ...domProps, ref },
      typeof children === 'function' ? children(state) : children,
    );
    // As RNW's createElement does: a writing direction re-scopes the locale.
    if (domProps.dir) {
      element = <LocaleProvider direction={domProps.dir} locale={domProps.lang}>{element}</LocaleProvider>;
    }
    return <InsidePressable.Provider value={true}>{element}</InsidePressable.Provider>;
  }),
);
(Pressable as { displayName?: string }).displayName = 'TronHost(Pressable)';

/** Tron does not use these, but a host must not hand back a className-blind one. */
export const TouchableOpacity = Pressable;
export const TouchableHighlight = Pressable;
export const TouchableWithoutFeedback = Pressable;

// ---- Animated: the animated forms of the classed hosts ------------------------

export const Animated = {
  ...RNAnimated,
  View: RNAnimated.createAnimatedComponent(View as never),
  Text: RNAnimated.createAnimatedComponent(Text as never),
  ScrollView: RNAnimated.createAnimatedComponent(ScrollView as never),
  FlatList: RNAnimated.createAnimatedComponent(FlatList as never),
  Image: RNAnimated.createAnimatedComponent(Image as never),
} as unknown as typeof RNAnimated;
