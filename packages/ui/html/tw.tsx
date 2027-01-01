'use client';
/**
 * Uniwind element wrappers (docs.uniwind.dev/api/with-uniwind). The ONLY place
 * the styling boundary is crossed for the generic elements — components and
 * screens reach them through the `@acme/ui/html` barrel.
 *
 * Every generic wrapper is backed by @expo/html-elements — real semantic HTML
 * on web, native views with correct accessibility roles on native. Interactive
 * controls (Pressable, TextInput) come from the primitives dom fork: real
 * <button>/<input> elements on web, the platform's Pressable/TextInput on
 * native. The ONLY react-native value import left is ScrollView (behavioral,
 * no HTML counterpart — renders an overflow <div> on web).
 *
 * Wrappers go through the forked css() shim rather than calling the styling
 * library directly: on native that is Uniwind's withUniwind HOC, on web it is
 * still react-native-css (Uniwind does not support Next.js). Keeping the call
 * shape identical is what lets one file serve both.
 */
import './rn-globals-shim';
import React from 'react';
import type { Role } from 'react-native';
import { ScrollView as RNScrollView } from 'react-native';
import { css, type CN } from './css';
import { ButtonBase, InputBase } from './dom';
import {
  Div as EDiv,
  Span as ESpan,
  H1 as EH1,
  H2 as EH2,
  H3 as EH3,
  P as EP,
} from '@expo/html-elements';

/**
 * RNW's text defaults to black regardless of theme — the token default makes
 * every text node adapt; explicit text-* classes still override (they come
 * later in the class list).
 */
function withBodyText<P extends object>(Component: React.FC<P & CN>, displayName: string) {
  const Wrapped = ({ className, ...props }: P & CN) => (
    <Component className={`text-body-default ${className ?? ''}`} {...(props as P)} />
  );
  Wrapped.displayName = displayName;
  return Wrapped;
}

// ---- generic containers (html-elements backed) ------------------------------

// <div> on web, View on native.
export const View = css(EDiv, 'View');

// <span> on web, Text on native, defaulting to the body text colour.
// Exported as `Span` — the bare name `Text` belongs to the token-styled type
// layer (./Text.tsx); the unstyled span is `HtmlText` (./semantic.tsx).
export const Span = withBodyText(css(ESpan, 'Text'), 'CSS(Text)');

// Real <button> on web; the platform's Pressable (role="button") on native.
export const Pressable = css(ButtonBase, 'Pressable');

// Real <input> on web; the platform's TextInput on native.
export const TextInput = css(InputBase, 'TextInput');

// Behavioral, not semantic — RNW renders an overflow <div>.
// Indicators default OFF: Android's bar draws over content and the kit's
// scrollers all carry `showsVerticalScrollIndicator={false}` already (the
// capture column and report panes were painting stray tracks). A call site
// that wants one can still pass `={true}` — props spread after the default.
const ScrollViewBase = (
  props: React.ComponentProps<typeof RNScrollView> & { ref?: React.Ref<RNScrollView> },
) => (
  <RNScrollView
    showsVerticalScrollIndicator={false}
    showsHorizontalScrollIndicator={false}
    {...props}
  />
);
export const ScrollView = css(ScrollViewBase, 'ScrollView', {
  contentContainerClassName: 'contentContainerStyle',
}) as React.FC<
  React.ComponentProps<typeof RNScrollView> & CN & { contentContainerClassName?: string }
>;

// ---- headings + paragraph with the body text default --------------------------
// The landmarks (Main, Section, Article, Nav, Header, Footer) live in
// ./semantic.tsx — this file used to carry identical copies of them.

export const H1 = withBodyText(css(EH1, 'H1'), 'CSS(H1)');
export const H2 = withBodyText(css(EH2, 'H2'), 'CSS(H2)');
export const H3 = withBodyText(css(EH3, 'H3'), 'CSS(H3)');

// RNW maps role="paragraph" to a real <p>; RN's Role type lags behind, hence the cast.
const PWithRole = (props: React.ComponentProps<typeof EP>) => (
  <EP role={'paragraph' as Role} {...props} />
);
export const P = withBodyText(css(PWithRole, 'P'), 'CSS(P)');
