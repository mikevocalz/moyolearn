// What the spatial screen needs, in a file neither platform's renderer owns.
//
// The web fork of the entry must not import the native screen even for a type:
// a type-only import is erased at build, but it is still a specifier a bundler
// resolves, and resolving the native screen means resolving Viro on web. So the
// props live here and all three files — native screen, native entry, web entry
// — read them from the same place.
// SOT: packages/app/features/tutor/tutor-xr-screen.native.tsx
// SOT-KEYWORDS: tutor xr screen props types platform neutral no viro

import type { ComponentType } from 'react';
import type { AgeBand } from '../capture/age-band.ts';

export interface TutorXrScreenProps {
  ageBand: AgeBand;
  /** Leaving the headset. The route pops; the session keeps running. */
  onExit: () => void;
  /** The existing export-and-submit path, unchanged. */
  onAsk: (png: string | null, spoken?: string) => void;
  asking?: boolean;
  /** Loaded only inside XR; native assets and Rive stay out of the web entry. */
  loadLessonArt?: () => Promise<TutorXrLessonArt | null>;
}

/** Both faces of `moyo_learning_question.riv`: one download, one set of bytes. */
export interface TutorXrLessonArt {
  Lesson: ComponentType<TutorXrLessonArtProps>;
  /** Its animated loading state, alone. */
  Loader: ComponentType<TutorXrLoaderArtProps>;
}

export interface TutorXrLoaderArtProps {
  height: number;
}

/** The Rive lesson, drawn inside a panel that somebody else moves and sizes. */
export interface TutorXrLessonArtProps {
  width: number;
  height: number;
  question: string;
  skill: string;
  page: number;
  pages: readonly string[];
  onPage(page: number): void;
  enabled: boolean;
  busy: boolean;
  listening: boolean;
  status: string;
  hasMarks: boolean;
  onVoice(): void;
  onHint(): void;
  onSubmit(): void;
  onBoard(): void;
  onError(): void;
}
