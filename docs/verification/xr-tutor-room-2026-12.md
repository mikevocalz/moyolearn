# Tutor XR room: what was checked

Branch `feat/xr-tutor-room-redesign`, 2026-12-21.

## What changed

- Lesson, board and chat are three `SpatialPanel`s from `@viro-external/ui`. Each moves, turns back to the child when dropped, and resizes from its corners. Expand gives the board the front and shrinks the other two.
- The room opens behind the Rive loader in `moyo_learning_question.riv`. Its contents suspend on a promise in `xr-room.store.ts` that resolves when Natalie's model has loaded. One failed load is retried; after a second the room opens with voice and captions.
- The chat shows Natalie's reply as it streams, with Stop, Show me and Say again.
- The board has its own paper and tools. Its old Rive chrome is no longer used by this screen.

Placement lives in `packages/ui/xr/room-layout.ts`; its tests assert that nothing overlaps and every board key clears the 4° floor for every age band.

## Run in Viro's web renderer (`@reactvision/viro-web-renderer` 1.5.1, headless Chrome)

The real room components, with stand-ins for the lesson art, the WebView page and the tutor store:

- Strokes land where they are aimed (u,v to three decimals) at rest, after a move, and expanded.
- Tool, palette, clear and keep, dock, grab bar and Expand all respond.
- The gate stays shut until Natalie's GLB reports loaded.

This run found a fault typechecking could not: Viro gives a ray to whatever is drawn on top, so the clear input sheet lost to the card behind it and no ink arrived. It is now drawn last. The same rule is in the headset renderer (`VROInputControllerBase::hitTest`).

## Not checked here

- No headset run. Frame rate, text size at distance, the Rive textures in Viro, the live board texture and hand input all need one.
- Natalie still holds her model's rest pose, arms out. Body driving was already off (`BODY_DRIVE_ENABLED`).
