# Tutor XR room: what was checked

Branch `feat/xr-tutor-room-redesign`, 2026-12-21, redesigned 2026-12-23.

## What changed

- Lesson, board and chat are three `SpatialPanel`s from `@viro-external/ui`. Each moves, turns back to the child when dropped, and resizes from its corners. Expand gives the board the front and shrinks the other two.
- The room opens behind the Rive loader in `moyo_learning_question.riv`. Its contents suspend on a promise in `xr-room.store.ts` that resolves when Natalie's model has loaded. One failed load is retried; after a second the room opens with voice and captions.
- The chat shows Natalie's reply as it streams, with Stop, Show me and Say again.
- The board has its own paper and tools in the same shell as the lesson and the chat.

## The design

One shell for every surface (`PANEL` in `room-layout.ts`): the same corner and margin, a title line, a body and a row of keys. There is one key, one icon set, and one way each of being next, on and unavailable. An earlier pass gave paper square corners and tools round ones; that read as two products and is gone.

| Guidance | What the room does | Source |
| --- | --- | --- |
| Inner corner + padding = outer corner | 3 cm + 3 cm = 6 cm, on every key and on the paper | https://developer.apple.com/videos/play/wwdc2023/10076/ |
| No pure black or white; light grounds at #DADADA or darker | `PAPER_SHADE` over the engine's near-white page brings it to about #D8D6D2; asserted in `room-palette.test.ts` | https://developers.meta.com/horizon/documentation/android-apps/design-requirements |
| Dark grounds show hover and selection best | One soft grey, `spatialGraphite` in the theme tokens | https://developers.meta.com/horizon/design/eyes-best-practices/ |
| Refocusing between depths is tiring | Lesson, board and chat share a distance and a height | https://developer.apple.com/design/human-interface-guidelines/spatial-layout |
| Panel centre about 5° below the eye, content within 41° | 4° below; the board spans 35° | https://developer.android.com/design/ui/xr/guides/spatial-ui |

- On whether light or dark text grounds read better the evidence is split: a mixed-reality study found dark on light faster (https://www.haw-landshut.de/forschung/publikationen/publikation/1387-the-polarity-effect-in-virtual-and-video-see-through-mixed-reality-better-proofreading-performance-and-faster-optotype-identification-with-positive-display-polarity), an earlier VR one found light on dark less tiring (https://sreal.ucf.edu/wp-content/uploads/2020/02/VR2020_DarkMode2_0.pdf). Only the board is light.
- Yellow means on right now: the tool in use, the ink in the pen, the sentence Natalie is saying, the open microphone.
- The question is set as large as fits (`room-lesson.ts`), and a sum never breaks across lines.
- Type is the headset's own Roboto. ViroText on Android draws system fonts only, so Archivo Black and Space Grotesk need native ViroCore work.
- `moyo_learning_question.riv` supplies the room's loader and, while Natalie is thinking, its rings in the lesson panel. Its lesson frame is no longer shown: in a tutor conversation it has no choices to draw, only labels round an empty window.

## Nothing covers Natalie

- Her arms are down. The GLB's nodes already held that stance; Viro drew the bind pose instead, 1.23 m across. `packages/avatar/tools/bake-xr-stance.mjs` skins the vertices into it, and she is 0.45 m across.
- She stands level with the panel edges beside her, with clear air either side, also when the child leans 12 cm.
- A panel put down over her, or stretched until it reaches her, comes to rest beside her (`clearOfNatalie`). A stretched panel moves its neighbours along (`stepAside`). While a panel is in the hand it can still pass in front of her.
- A child can carry her too. She stands where she is put, or in the nearest clear place if a panel or the dock is in front of it (`placeNatalie`), and the panels keep clear of her there. Recenter takes her back.

Placement lives in `packages/ui/xr/room-layout.ts`; its tests assert all of this, and that every board key clears the 4° floor for every age band.

## Run in Viro's web renderer (`@reactvision/viro-web-renderer` 1.5.1, headless Chrome)

The real room components, with stand-ins for the Rive loader, the WebView page and the tutor store:

- Strokes land where they are aimed (u,v to three decimals) at rest, after a move, and expanded.
- Tool, palette, clear and keep, hint, check, grab bar, corner resize and Bigger all respond.
- The chat dropped on Natalie rests beside her; the board stretched over her moves clear and the lesson makes way.
- The app's own `XrNatalie`, carried onto the board, stands in the gap beside it; carried behind the chat, she stands past its far edge.
- The gate stays shut until Natalie's GLB reports loaded.

This run found a fault typechecking could not: Viro gives a ray to whatever is drawn on top, so the clear input sheet lost to the card behind it and no ink arrived. It is now drawn last. The same rule is in the headset renderer (`VROInputControllerBase::hitTest`).

## Not checked here

- No headset run. Frame rate, text size at distance, the Rive textures in Viro, the paper's shade over the live board, the live board texture and hand input all need one.
- Natalie stands still from the neck down: body driving was already off (`BODY_DRIVE_ENABLED`).
