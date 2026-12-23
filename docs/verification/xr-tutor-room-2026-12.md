# Tutor XR room: what was checked

Branch `feat/xr-tutor-room-redesign`, 2026-12-21, redesigned 2026-12-22.

## What changed

- Lesson, board and chat are three `SpatialPanel`s from `@viro-external/ui`. Each moves, turns back to the child when dropped, and resizes from its corners. Expand gives the board the front and shrinks the other two.
- The room opens behind the Rive loader in `moyo_learning_question.riv`. Its contents suspend on a promise in `xr-room.store.ts` that resolves when Natalie's model has loaded. One failed load is retried; after a second the room opens with voice and captions.
- The chat shows Natalie's reply as it streams, with Stop, Show me and Say again.
- The board is a sheet of paper and one tray, with the pen, marker and eraser drawn standing in it.

## The design

- Paper is for work: the lesson and the board are bright sheets with square corners. Graphite is for tools, from the `ink` neutrals, with no hue of its own.
- Yellow means on right now: the tool in use, the ink in the pen, the sentence Natalie is saying, the open microphone. `ROOM_INK.live`, used nowhere else.
- The question is set as large as fits (`room-lesson.ts`), and a sum never breaks across lines.
- Type is the headset's own Roboto. ViroText on Android draws system fonts only, so Archivo Black and Space Grotesk need native ViroCore work.
- `moyo_learning_question.riv` now supplies the room's loader and, while Natalie is thinking, its rings in the lesson panel. Its lesson frame is no longer shown: in a tutor conversation it has no choices to draw, only labels round an empty window.

## Nothing covers Natalie

- Her arms are down. The GLB's nodes already held that stance; Viro drew the bind pose instead, 1.23 m across. `packages/avatar/tools/bake-xr-stance.mjs` skins the vertices into it, and she is 0.45 m across.
- She stands level with the panel edges beside her, with clear air either side, also when the child leans 12 cm.
- A panel put down over her, or stretched until it reaches her, comes to rest beside her (`clearOfNatalie`). A stretched panel moves its neighbours along (`stepAside`). While a panel is in the hand it can still pass in front of her.

Placement lives in `packages/ui/xr/room-layout.ts`; its tests assert all of this, and that every board key clears the 4° floor for every age band.

## Run in Viro's web renderer (`@reactvision/viro-web-renderer` 1.5.1, headless Chrome)

The real room components, with stand-ins for the Rive loader, the WebView page and the tutor store:

- Strokes land where they are aimed (u,v to three decimals) at rest, after a move, and expanded.
- Tool, palette, clear and keep, hint, check, grab bar, corner resize and Bigger all respond.
- The chat dropped on Natalie rests beside her; the board stretched over her moves clear and the lesson makes way.
- The gate stays shut until Natalie's GLB reports loaded.

This run found a fault typechecking could not: Viro gives a ray to whatever is drawn on top, so the clear input sheet lost to the card behind it and no ink arrived. It is now drawn last. The same rule is in the headset renderer (`VROInputControllerBase::hitTest`).

## Not checked here

- No headset run. Frame rate, text size at distance, the Rive textures in Viro, the live board texture and hand input all need one.
- Natalie stands still from the neck down: body driving was already off (`BODY_DRIVE_ENABLED`).
