# ADR 126: The board runs on the QuickDraw fork, drawn with Skia

2026-12-23. Not yet run on a phone, a tablet or a headset.

## Decision

The board uses [mikevocalz/quickdraw](https://github.com/mikevocalz/quickdraw)
in place of the published `@quickdrawjs/*` 0.2.0. On phones and tablets it draws
with Skia instead of a WebView. `BoardDoc` (Yjs) stays the source of truth, and
saved boards open unchanged.

| Where | Engine | What draws the paper |
|---|---|---|
| Web | QuickDraw in the page | Canvas |
| Phone, tablet | `NativeEditor` | Skia |
| Quest, Android XR, with `MOYO_FORGE_BOARD=1` | `NativeEditor`, nothing on screen | Forge |
| Quest, Android XR, otherwise | `NativeEditor`, nothing on screen | A picture, with live strokes over it |
| Vision Pro | WebView page | A picture, with live strokes over it |

Vision Pro keeps the page because Skia is not linked in that build.

## Going back

`EXPO_PUBLIC_MOYO_WEBVIEW_BOARD=1` at bundle time, or
`moyo://device-validation-probe?webViewBoard=1` on a running app. Both engines
write the same records, so switching loses nothing. Remove the WebView board
once Skia has passed on a real phone, tablet and headset.

## What changed for a child

- The pen is bolder, with round ends in place of tapered ones, and the grid is
  darker with squares twice the size. The engine changed all of these.
- In a headset without Forge, an erased mark goes when the picture is retaken,
  about half a second after the last change. With the WebView it went at once.
- Undo and redo from a hardware keyboard work on the web and in the WebView
  board. The Skia board has no key input yet; its Undo and Redo buttons work.

## Fixed on the way

- The headset picture was cropped to the ink, then stretched over the paper, so
  a stroke moved and grew once it settled. It is now a picture of the page. This
  affected Vision Pro and any headset where the WebView texture did not bind.
- The engine's default ink moved from black to blue. Every board now opens with
  the black the tray shows.

## Open

- A device pass: finger, Apple Pencil, two-finger pan, the full-screen board on
  an Android phone, and drawing and erasing on Quest.
- Skia 3. QuickDraw PR #1 has moved to it and this app is on 2.14, so the app is
  pinned to the last commit that supports 2.
- Text and notes made on the web show in a system font. Skia has no copy of
  Libre Baskerville to load.

SOT-KEYWORDS: quickdraw fork skia board webview forge headset raster adr
