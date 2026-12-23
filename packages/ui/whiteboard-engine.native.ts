// Which engine draws the board: QuickDraw on Skia, or the WebView page.
//
// SKIA IS THE DEFAULT AND THE WEBVIEW IS THE WAY BACK. Both write the same
// records into the same document, so a board made with one opens in the other
// and the switch is safe to flip between two openings.
//
//   EXPO_PUBLIC_MOYO_WEBVIEW_BOARD=1               the default a bundle starts with
//   moyo://device-validation-probe?webViewBoard=1  the running process
//
// A BUILD WITHOUT SKIA KEEPS THE WEBVIEW. visionOS is one: Skia is not linked
// there (apps/mobile/react-native.config.js), and importing it without its
// native module throws. So the module is looked up here, by name, before
// anything imports it.
// SOT: packages/ui/whiteboard-board.native.tsx · apps/mobile/app/device-validation-probe.tsx
// SOT-KEYWORDS: whiteboard engine picker skia webview switch fallback visionos native

import { TurboModuleRegistry } from 'react-native';
import { createStore } from 'zustand/vanilla';

const flag = process.env.EXPO_PUBLIC_MOYO_WEBVIEW_BOARD;

/** Set `webView` to keep the WebView page. Boards read it when they mount. */
export const whiteboardEngine = createStore<{ webView: boolean }>(() => ({
  webView: flag === '1' || flag === 'true',
}));

const skiaLinked = TurboModuleRegistry.get('RNSkiaModule') !== null;

/** True when a board mounted now draws with Skia. */
export function isSkiaWhiteboard(): boolean {
  return skiaLinked && !whiteboardEngine.getState().webView;
}
