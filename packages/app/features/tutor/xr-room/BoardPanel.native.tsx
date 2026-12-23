'use client';
// The board: the room's shell with a sheet of paper for a body, and the tools in
// the row where every panel keeps its keys.
//
// THE PAPER IS MEASURED, NOT ASSUMED. The panel moves, turns and resizes, so
// the ray maths reads the paper's real world matrix after each change
// (`usePanelNodeWorld`) and every ray crosses one router. Input is shut while
// the panel is in the hand, which is the only time that matrix is stale.
//
// Comfort: tools swap in place and never move the paper. The pen's position is
// read on device to draw and is not stored or sent.
// SOT: packages/ui/xr/room-layout.ts · @viro-external/ui useBoardPaperInput
// SOT-KEYWORDS: xr board panel paper tray tools palette clear expand resize ink input router stylus

import { useEffect, useMemo, type ReactNode } from 'react';
import { ViroNode, ViroQuad, ViroUI } from '@reactvision/react-viro';
import { createBoardInputRouter, useBoardPaperInput, usePanelNodeWorld } from '@viro-external/ui';
import type { WhiteboardInk, WhiteboardTool } from '@acme/ui';
import {
  BOARD_INKS, boardFace, boardSurfacePixels, inkLabel, inkMaterial, keyRow, ROOM, XR_MATERIAL, xrDragPlane,
  type BoardKey, type SpatialBand, type SpatialBoardGeometry, type XrSurfaceInput, type XrVector3,
} from '@acme/ui/xr';
import { RoomButton, rowFont, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { PanelTitle, PaperFinish, Sheet } from './RoomType.native.tsx';
import { useXrRoom } from './xr-room.store.ts';

/** One room, one sheet of paper: the scene's controllers cancel through it. */
export const paperRouter = createBoardInputRouter();

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const PAPER_Z = 0.004;
const INPUT_Z = 0.012;

let paper: { world: readonly number[]; width: number; height: number } | null = null;

/** Where the paper is right now, for the pen. Null until it has been measured. */
export function paperGeometry(): SpatialBoardGeometry | null {
  if (paper === null || useXrRoom.getState().moving === 'board') return null;
  const { world: m, width, height } = paper;
  const position: [number, number, number] = [m[12]!, m[13]!, m[14]!];
  const yawDeg = (Math.atan2(m[8]!, m[10]!) * 180) / Math.PI;
  return { position, yawDeg, width, height, plane: xrDragPlane({ position, yawDeg, scale: 1, offset: 0, width, height }) };
}

const PHASE = { down: 'begin', move: 'move', up: 'end', cancel: 'cancel' } as const;

function PaperInput({ width, height, y, enabled, onSample }: {
  width: number; height: number; y: number; enabled: boolean; onSample(sample: XrSurfaceInput): void;
}) {
  const position = useMemo<[number, number, number]>(() => [0, y, INPUT_Z], [y]);
  const { node, refresh, world } = usePanelNodeWorld(true, { position });
  const geometry = useMemo(() => ({
    widthM: width, heightM: height, cornerRadiusM: 0,
    widthPx: boardSurfacePixels.width, heightPx: boardSurfacePixels.height,
    boardWidth: boardSurfacePixels.width, boardHeight: boardSurfacePixels.height,
  }), [width, height]);
  useEffect(() => {
    paper = world ? { world, width, height } : null;
    return () => { paper = null; };
  }, [world, width, height]);
  useEffect(() => {
    const listener = paperRouter.addOnPointerEventListener((event) => {
      if (event.phase === 'hover' || event.phase === 'leave') return;
      onSample({ phase: PHASE[event.phase], u: event.uv[0], v: event.uv[1], source: event.pointerId, pressure: event.pressure });
    });
    return () => listener.remove();
  }, [onSample]);
  const input = useBoardPaperInput(paperRouter, { geometry, boardWorld: world ?? IDENTITY, isEnabled: enabled && !!world });
  return (
    <ViroNode ref={node} position={position} onTransformUpdate={refresh}>
      {/*
        Clear by its material, not its opacity: Viro stops hit testing faded nodes.
        AND DRAWN LAST. Viro gives a ray to whatever is drawn on top, and this
        writes no depth, so at the default order the card behind it wins and
        nothing a child draws arrives.
      */}
      <ViroQuad width={width} height={height} materials={[XR_MATERIAL.pointer]} renderingOrder={ViroUI.ORDER.text} {...input} />
    </ViroNode>
  );
}

export interface BoardPanelProps {
  eye: XrVector3;
  yawDeg: number;
  band: SpatialBand;
  status: string;
  canEdit: boolean;
  tool: WhiteboardTool;
  ink: WhiteboardInk;
  history: { canUndo: boolean; canRedo: boolean; hasMarks: boolean };
  paletteOpen: boolean;
  clearArmed: boolean;
  onTool(tool: WhiteboardTool): void;
  onInk(ink: WhiteboardInk): void;
  onPalette(open: boolean): void;
  onUndo(): void;
  onRedo(): void;
  onClear(): void;
  onKeep(): void;
  /** Must be stable: it is a listener, not a render callback. */
  onSample(sample: XrSurfaceInput): void;
  /** Whatever draws the document, at the size of the paper. */
  paper(size: { width: number; height: number }): ReactNode;
}

type Key = Omit<RoomButtonProps, 'width' | 'height' | 'x' | 'y'> & { id: string };

/** A label's size on the smallest key; it grows with the key. */
const WORDS = 30;
const SMALLEST_KEY = 0.14;

function boardKeys(p: BoardPanelProps, ids: readonly BoardKey[], expanded: boolean): Key[] {
  const off = !p.canEdit;
  if (p.clearArmed) {
    return [
      { id: 'keep', label: 'Keep my work', tone: 'lead', onPress: p.onKeep },
      { id: 'wipe', label: 'Clear it all', tone: 'danger', disabled: off, onPress: p.onClear },
    ];
  }
  if (p.paletteOpen) {
    /* A short row drops the last inks, never the one in the pen. */
    const shown = BOARD_INKS.filter((ink, i) => i < ids.length - 1 || ink.id === p.ink || ids.length >= BOARD_INKS.length);
    return shown.slice(0, Math.max(ids.length, 1)).map((ink) => ({
      id: ink.id, label: ink.label, swatch: inkMaterial(ink.id), tone: ink.id === p.ink ? 'live' : 'key', disabled: off,
      onPress: () => { p.onInk(ink.id); p.onPalette(false); },
    }));
  }
  const tool = (id: WhiteboardTool, label: string, icon: NonNullable<Key['icon']>): Key =>
    ({ id, label, icon, tone: p.tool === id ? 'live' : 'key', disabled: off, onPress: () => p.onTool(id) });
  const all: Record<BoardKey, Key> = {
    draw: tool('draw', 'Pen', 'pencil'),
    highlight: tool('highlight', 'Marker', 'highlighter'),
    eraser: tool('eraser', 'Eraser', 'eraser'),
    ink: { id: 'ink', label: inkLabel(p.ink), swatch: inkMaterial(p.ink), disabled: off, onPress: () => p.onPalette(true) },
    undo: { id: 'undo', label: 'Undo', icon: 'undo-2', disabled: off || !p.history.canUndo, onPress: p.onUndo },
    redo: { id: 'redo', label: 'Redo', icon: 'redo-2', disabled: off || !p.history.canRedo, onPress: p.onRedo },
    clear: { id: 'clear', label: 'Clear', icon: 'trash-2', disabled: off || !p.history.hasMarks, onPress: p.onClear },
    size: {
      id: 'size', label: expanded ? 'Smaller' : 'Bigger', icon: expanded ? 'minimize-2' : 'maximize-2',
      onPress: () => useXrRoom.getState().setExpanded(!expanded),
    },
  };
  return ids.map((id) => all[id]);
}

export function BoardPanel(props: BoardPanelProps) {
  const { eye, yawDeg, band, status, canEdit, onSample } = props;
  const expanded = useXrRoom((s) => s.expanded);
  const moving = useXrRoom((s) => s.moving === 'board');
  const { distanceM } = ROOM[expanded ? 'expanded' : 'calm'].board;
  return (
    <RoomPanel id="board" eye={eye} yawDeg={yawDeg} minWidth={0.9}>
      {({ width, height }) => {
        const { frame, paper: page, keys: strip } = boardFace(width, height, distanceM, band);
        const keys = boardKeys(props, strip.ids, expanded);
        const row = keyRow(frame.inner, frame.inner / Math.max(keys.length, 1) - 0.02, keys.length);
        const font = props.clearArmed ? 40 : rowFont(keys.map((key) => key.label), row.keyWidth, Math.min(42, (WORDS * frame.key) / SMALLEST_KEY));
        return (
          <>
            <Sheet width={width} height={height} />
            <PanelTitle frame={frame} title="Your board" status={status} />
            <ViroNode position={[0, page.y, PAPER_Z]}>
              <ViroQuad width={page.width} height={page.height} materials={[XR_MATERIAL.paper]} ignoreEventHandling />
              {props.paper({ width: page.width, height: page.height })}
            </ViroNode>
            <PaperFinish width={page.width} height={page.height} y={page.y} />
            <PaperInput width={page.width} height={page.height} y={page.y} enabled={canEdit && !moving} onSample={onSample} />
            {keys.map(({ id, ...key }, i) => (
              <RoomButton key={id} {...key} fontSize={font} width={row.keyWidth} height={frame.key} x={row.x(i)} y={frame.keysY} />
            ))}
          </>
        );
      }}
    </RoomPanel>
  );
}
