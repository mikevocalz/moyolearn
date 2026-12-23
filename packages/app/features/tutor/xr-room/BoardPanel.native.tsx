'use client';
// The board: a sheet of paper with nothing on it but the child's work, and one
// tray under it with the tools standing in it.
//
// Pen, marker and eraser are drawn as what they are. The one in use stands
// higher and its word is marked in the room's yellow, so the choice is told by
// place and by shape as well as by colour.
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
  BOARD_INKS, boardFace, boardSurfacePixels, inkLabel, inkMaterial, keyRow, ROOM, roomMaterial, textEms, TOOL_RISE_M, XR_MATERIAL, xrDragPlane,
  type BoardKey, type SpatialBand, type SpatialBoardGeometry, type XrSurfaceInput, type XrVector3,
} from '@acme/ui/xr';
import { RoomButton, rowFont, type RoomButtonProps } from './RoomButton.native.tsx';
import { RoomPanel } from './RoomPanel.native.tsx';
import { InkDisc, ToolArt } from './RoomTools.native.tsx';
import { EM_M, LINE_M, PaperEdge, RoomText, Shape, Sheet } from './RoomType.native.tsx';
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

type Key = Omit<RoomButtonProps, 'width' | 'height' | 'x' | 'y'> & { id: string; divide?: boolean };

/** How much higher the tool in the hand stands. */
const LIFT = 0.03;
/** A label's size on the smallest tray; it grows with the key. */
const WORDS = 30;
const SMALLEST_TRAY = 0.14;

function boardKeys(p: BoardPanelProps, ids: readonly BoardKey[], trayH: number, expanded: boolean): Key[] {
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
      id: ink.id, label: ink.label, marked: ink.id === p.ink, disabled: off,
      art: <InkDisc size={trayH * 0.5} ink={inkMaterial(ink.id)} y={trayH * 0.14} chosen={ink.id === p.ink} />,
      onPress: () => { p.onInk(ink.id); p.onPalette(false); },
    }));
  }
  const toolKey = (tool: WhiteboardTool, label: string): Key => ({
    id: tool, label, marked: p.tool === tool, disabled: off, onPress: () => p.onTool(tool),
    art: (
      <ViroNode position={[0, -trayH * 0.13, 0]}>
        <ToolArt tool={tool} height={trayH * 0.63 + TOOL_RISE_M - LIFT - 0.008} lift={p.tool === tool ? LIFT : 0} ink={inkMaterial(p.ink)} />
      </ViroNode>
    ),
  });
  const all: Record<BoardKey, Key> = {
    draw: toolKey('draw', 'Pen'),
    highlight: toolKey('highlight', 'Marker'),
    eraser: toolKey('eraser', 'Eraser'),
    ink: {
      id: 'ink', label: inkLabel(p.ink), disabled: off, divide: true, onPress: () => p.onPalette(true),
      art: <InkDisc size={trayH * 0.46} ink={inkMaterial(p.ink)} y={trayH * 0.14} />,
    },
    undo: { id: 'undo', label: 'Undo', icon: 'undo-2', disabled: off || !p.history.canUndo, divide: true, onPress: p.onUndo },
    redo: { id: 'redo', label: 'Redo', icon: 'redo-2', disabled: off || !p.history.canRedo, onPress: p.onRedo },
    clear: { id: 'clear', label: 'Clear', icon: 'trash-2', disabled: off || !p.history.hasMarks, onPress: p.onClear },
    size: {
      id: 'size', label: expanded ? 'Smaller' : 'Bigger', icon: expanded ? 'minimize-2' : 'maximize-2', divide: true,
      onPress: () => useXrRoom.getState().setExpanded(!expanded),
    },
  };
  return ids.map((id) => all[id]);
}

/** Something to know about the board, pinned over the sheet's top corner. */
function BoardNote({ text, width, top }: { text: string; width: number; top: number }) {
  const size = 36;
  const w = Math.min(width, textEms(text) * size * EM_M + 0.06);
  const h = size * LINE_M + 0.03;
  return (
    <ViroNode position={[-width / 2 + w / 2, top + 0.02 + h / 2, 0]}>
      <Sheet width={w} height={h} radius={h / 2} />
      <RoomText text={text} width={w} size={size} weight="500" align="center" />
    </ViroNode>
  );
}

export function BoardPanel(props: BoardPanelProps) {
  const { eye, yawDeg, band, status, canEdit, onSample } = props;
  const expanded = useXrRoom((s) => s.expanded);
  const moving = useXrRoom((s) => s.moving === 'board');
  const { distanceM } = ROOM[expanded ? 'expanded' : 'calm'].board;
  return (
    <RoomPanel id="board" eye={eye} yawDeg={yawDeg} minWidth={0.9}>
      {({ width, height }) => {
        const { paper: sheet, tray } = boardFace(width, height, distanceM, band);
        const keys = boardKeys(props, tray.ids, tray.height, expanded);
        const inner = width - 0.05;
        const row = keyRow(inner, inner / Math.max(keys.length, 1) - 0.02, keys.length, 0.012);
        const font = rowFont(keys.map((key) => key.label), row.keyWidth, props.clearArmed ? 44 : Math.min(42, (WORDS * tray.height) / SMALLEST_TRAY));
        const inset = props.clearArmed ? 0.02 : 0;
        return (
          <>
            <PaperEdge width={sheet.width} height={sheet.height} y={sheet.y} />
            <ViroNode position={[0, sheet.y, PAPER_Z]}>
              <ViroQuad width={sheet.width} height={sheet.height} materials={[XR_MATERIAL.paper]} ignoreEventHandling />
              {props.paper({ width: sheet.width, height: sheet.height })}
            </ViroNode>
            {status ? <BoardNote text={status} width={sheet.width} top={sheet.y + sheet.height / 2} /> : null}
            <PaperInput width={sheet.width} height={sheet.height} y={sheet.y} enabled={canEdit && !moving} onSample={onSample} />
            <Sheet width={tray.width} height={tray.height} y={tray.y} />
            {keys.map(({ id, divide, ...key }, i) => (
              <ViroNode key={id}>
                {divide ? (
                  <Shape points={ViroUI.roundedRect(0.003, tray.height * 0.5, 0.0014)} material={roomMaterial('printLit')}
                    position={[row.x(i) - row.keyWidth / 2 - 0.006, tray.y, 0.001]} />
                ) : null}
                <RoomButton {...key} fontSize={font} width={row.keyWidth} height={tray.height - inset} x={row.x(i)} y={tray.y} />
              </ViroNode>
            ))}
          </>
        );
      }}
    </RoomPanel>
  );
}
