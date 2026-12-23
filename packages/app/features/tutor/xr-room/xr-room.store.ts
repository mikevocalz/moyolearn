'use client';
// The room itself: whether it is open yet, and how the child has arranged it.
//
// THE GATE IS A PROMISE IN A STORE. Suspense needs something to wait on and the
// scene cannot be handed one, because the navigator captures it in its
// constructor. So the promise lives here, the room's contents `use` it, and it
// resolves once per entry. A later reload of Natalie never closes it again:
// taking a board away from a child mid-line is worse than an empty spot beside it.
// SOT: packages/ui/xr/room-layout.ts · ./RoomGate.native.tsx
// SOT-KEYWORDS: xr room store gate suspense preloader natalie loaded expand move zustand

import { create } from 'zustand';
import type { NataliePlace, RoomPanelId, RoomPose } from '@acme/ui/xr';

export type NatalieStatus = 'loading' | 'ready' | 'failed';

export interface PanelSize {
  width: number;
  height: number;
}

/** One quiet retry, then the room opens without her body. */
export const NATALIE_ATTEMPTS = 2;

interface XrRoomState {
  /** Resolves when the room opens. One promise per entry, never replaced. */
  gate: Promise<void>;
  open: boolean;
  natalie: NatalieStatus;
  /** Keys the model, so moving on is a fresh load. */
  attempt: number;
  /** The lesson's art answered or gave up, so nothing pops in half built. */
  lessonSettled: boolean;
  /** The wait has gone on long enough to offer a way round it. */
  slow: boolean;

  expanded: boolean;
  moved: Partial<Record<RoomPanelId, RoomPose>>;
  /** Sizes the child dragged. `turn` changes with each, so a repeat still counts. */
  sized: Partial<Record<RoomPanelId, PanelSize & { turn: number }>>;
  moving: RoomPanelId | null;
  /** Where a child carried Natalie to, or null while she is in her own place. */
  her: NataliePlace | null;
  /** Changes on every recenter, which also undoes corner resizes. */
  arrangement: number;
  chatBack: number;
  moreOpen: boolean;
  lessonPage: number;
  askFailed: boolean;
  boardLate: boolean;
  foreground: boolean;

  /** Entering the room: a closed gate and a tidy layout. */
  enter(): void;
  setNatalie(status: NatalieStatus): void;
  reloadNatalie(): void;
  settleLesson(): void;
  setSlow(): void;
  openRoom(): void;
  setExpanded(expanded: boolean): void;
  grab(id: RoomPanelId): void;
  drop(id: RoomPanelId, pose: RoomPose): void;
  /** A resized panel, and where everything stands now that it is that big. */
  settle(id: RoomPanelId, size: PanelSize, poses: Partial<Record<RoomPanelId, RoomPose>>): void;
  carry(her: NataliePlace): void;
  /** Every panel back to its place, and Natalie to hers. */
  tidy(): void;
}

function closedGate() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return { gate, release };
}

let current = closedGate();

const TIDY = { moved: {}, sized: {}, moving: null, her: null, chatBack: 0, moreOpen: false } as const;

const fresh = (gate: Promise<void>) => ({
  ...TIDY,
  gate,
  open: false,
  natalie: 'loading' as const,
  attempt: 0,
  lessonSettled: false,
  slow: false,
  expanded: false,
  lessonPage: 0,
  askFailed: false,
  boardLate: false,
});

export const useXrRoom = create<XrRoomState>((set, get) => ({
  ...fresh(current.gate),
  arrangement: 0,
  foreground: true,

  enter: () => {
    /* Whatever still waits on the last room's gate is on its way out. */
    current.release();
    current = closedGate();
    set({ ...fresh(current.gate), foreground: true });
  },
  setNatalie: (natalie) => {
    const { attempt, open } = get();
    if (natalie === 'failed' && !open && attempt + 1 < NATALIE_ATTEMPTS) {
      set({ natalie: 'loading', attempt: attempt + 1 });
      return;
    }
    set({ natalie });
  },
  reloadNatalie: () => set((s) => ({ natalie: 'loading', attempt: s.attempt + 1 })),
  settleLesson: () => set({ lessonSettled: true }),
  setSlow: () => set({ slow: true }),
  openRoom: () => {
    if (get().open) return;
    set({ open: true });
    current.release();
  },
  setExpanded: (expanded) => set((s) => ({ ...TIDY, expanded, arrangement: s.arrangement + 1 })),
  grab: (moving) => set({ moving }),
  drop: (id, pose) => set((s) => ({ moving: null, moved: { ...s.moved, [id]: pose } })),
  settle: (id, size, poses) => set((s) => ({
    moved: { ...s.moved, ...poses },
    sized: { ...s.sized, [id]: { ...size, turn: (s.sized[id]?.turn ?? 0) + 1 } },
  })),
  carry: (her) => set({ her }),
  tidy: () => set((s) => ({ ...TIDY, arrangement: s.arrangement + 1 })),
}));

/** Natalie is in the scene, or has failed for good, and the lesson is in hand. */
export const roomIsReady = (s: Pick<XrRoomState, 'natalie' | 'lessonSettled'>): boolean =>
  s.natalie !== 'loading' && s.lessonSettled;
