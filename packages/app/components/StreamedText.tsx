'use client';
// StreamedText — renders a string as if tokens are arriving one at a time.
// Mobbin: https://mobbin.com/screens/9c13ada9-0c95-45c8-9932-d20010b96e14 (ChatGPT — assistant text
// arrives in place and the block grows downward) · https://mobbin.com/screens/5def00a9-6228-4ccc-81a3-25cdb2fe20bd
// (Pi — a turn reads as one settled paragraph, never a re-typing line). Structure only: the reveal
// continues from where it is instead of restarting when more text arrives.
// SOT: docs/pack/15-native-ai-client-spec.md §1
// SOT-KEYWORDS: streamed text chat tutor stream message ui

import { useEffect, useState } from 'react';
import { HtmlText } from '@acme/ui/html';

export interface StreamedTextProps {
  children: string;
  /**
   * Render whole, with no reveal.
   *
   * For text that is being restored rather than arriving — a resumed session's
   * last tutor turn. Animating it retypes a reply the child has already read.
   */
  instant?: boolean;
  intervalMs?: number;
  className?: string;
  onComplete?: () => void;
}

export function StreamedText({ children, instant = false, intervalMs = 18, className, onComplete }: StreamedTextProps) {
  const [visible, setVisible] = useState(instant ? children.length : 0);
  const [source, setSource] = useState(children);

  // Adjusting state during render, which is React's documented alternative to
  // a prop-syncing effect and the reason this is not one.
  //
  // Text that grew is a stream still arriving, so the reveal continues from
  // where it is; only a genuinely different string restarts it. Restarting on
  // every prop change — which is what this did when the only streaming was
  // simulated — would make each arriving sentence retype the whole turn from
  // the first character.
  if (source !== children) {
    setSource(children);
    if (!children.startsWith(source)) setVisible(instant ? children.length : 0);
  }

  useEffect(() => {
    if (instant || visible >= children.length) {
      onComplete?.();
      return;
    }

    const timer = setInterval(() => {
      setVisible((v) => (v >= children.length ? v : v + 1));
    }, intervalMs);

    return () => clearInterval(timer);
  }, [children, instant, intervalMs, visible, onComplete]);

  return <HtmlText className={className}>{children.slice(0, visible)}</HtmlText>;
}
