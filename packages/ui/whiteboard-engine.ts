// Which engine draws the board. Web has one, so this fork always says no.
//
// The native fork picks between QuickDraw on Skia and the WebView page.
// SOT: packages/ui/whiteboard-engine.native.ts
// SOT-KEYWORDS: whiteboard engine picker skia webview switch fork web

import { createStore } from 'zustand/vanilla';

/** Set `webView` to keep the WebView page. Boards read it when they mount. */
export const whiteboardEngine = createStore<{ webView: boolean }>(() => ({ webView: true }));

/** True when a board mounted now draws with Skia. */
export function isSkiaWhiteboard(): boolean {
  return false;
}
