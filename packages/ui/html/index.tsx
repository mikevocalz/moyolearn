// @acme/ui/html — the semantic HTML layer, and the ONLY entry point of @acme/ui.
//
// Real semantic HTML on web (@expo/html-elements + the dom fork), native views
// with the correct accessibility roles on native, all behind one styling
// boundary (`css()`). Product components — the kit, brand marks, icons, xr,
// shells — live in `@acme/app/components`; this package depends only on
// @acme/theme (lint-enforced).
//
// NAMES — three things used to be called `Text`, two `Heading`:
//   Text / Heading   the token-styled type layer (ramp, tone, size) — the
//                    meaning most call sites want, so it keeps the bare name.
//   Span             <span> with the body text colour by default (was
//                    `Text` from the old `@acme/ui/tw` entry).
//   HtmlText         the unstyled <span> (was `Text` from `@acme/ui/primitives`).
//   HtmlHeading      the unstyled <h1>…<h6> chosen by `level` (was `Heading`
//                    from `@acme/ui/primitives`).
//   Button           the real semantic <button> element — NOT a styled
//                    control; the styled button comes from the UI library.
//
// SOT: packages/ui/html/semantic.tsx · packages/ui/html/tw.tsx
// SOT-KEYWORDS: ui html semantic elements barrel primitives tw typography entry point

// ---- styling boundary ------------------------------------------------------
export { css, type CN } from './css';
export { tv, RAMP_FONT_SIZES, type VariantProps } from './tv';

// ---- generic elements (Uniwind wrappers over html-elements) -----------------
export { View, Span, Pressable, TextInput, ScrollView, H1, H2, H3, P } from './tw';

// ---- semantic elements -------------------------------------------------------
export {
  // layout
  Page, Main, Header, Footer, Nav, Section, Article, Aside,
  Figure, Figcaption, Address, Details, Summary,
  // content
  HtmlHeading, type HtmlHeadingProps, Paragraph, HtmlText, Time,
  // lists
  List, ListItem,
  // interactive / forms
  Button, Link, Form, Fieldset, Legend, Label, Input, Textarea, Select, FileInput,
  // table
  Table, TableHeader, TableBody, TableRow, TableCell, TableHeaderCell,
} from './semantic';

// ---- the token-styled text layer over the elements --------------------------
// Cheap on purpose (tv + one element each): a prerendered marketing page gets
// the type ramp without pulling the product kit's Skia/Reanimated closure.
export { Text, type TextProps } from './Text';
export { Heading, type HeadingProps } from './Heading';
export { Container, type ContainerProps } from './Container';

// ---- SSR plumbing --------------------------------------------------------------
export { useHydrated } from './use-hydrated';

// ---- web-only document primitive (isolated email preview + download) -------
export {
  IsolatedEmailDocument,
  downloadEmailDocument,
  readEmailRows,
  watchEmailInteraction,
  type EmailDocumentRowRect,
} from './email-document.web';
export { emailPreviewDocument } from './email-document-policy';
