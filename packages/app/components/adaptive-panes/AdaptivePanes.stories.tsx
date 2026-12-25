// AdaptivePanes — the host with a supplied detail pane, plus the pane
// compositions its chrome arranges.
// SOT-KEYWORDS: adaptive panes splitview split view pane detail close dismiss collapsible stories
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Span, View } from '@acme/ui/html';
import { AdaptivePanes, useAdaptivePaneSelection } from './index';
import { CollapsiblePane } from './CollapsiblePane';
import { DetailNavbar } from './DetailNavbar';
import { PANE_WIDTH_DP } from './pane-widths';
import { useWindowSizeClass } from './use-window-size-class';

/*
  The HOST is storyable now: the `detail` escape hatch renders supplied content
  instead of requiring expo-router's <Slot/>, so no router context is needed —
  the same seam that lets apps/web mount it. The pane-composition stories below
  it exercise the chrome the host arranges.
*/
const meta = { title: 'Interaction/AdaptivePanes' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

// The shipped pane width, not a story guess.
const PRIMARY_WIDTH = PANE_WIDTH_DP.primary;

const ROWS = [
  { id: '1', title: 'Amina O.', subtitle: 'Fractions · 09:00', body: 'Confident on eighths. Asked to try tenths next.' },
  { id: '2', title: 'Daniel K.', subtitle: 'Long division · 10:00', body: 'Close on the estimate step; remainders still slip.' },
  { id: '3', title: 'Priya R.', subtitle: 'Place value · 11:15', body: 'Finished the set early. Ready to move on.' },
];

function ListRow({
  row,
  selected,
  onPress,
}: {
  row: (typeof ROWS)[number];
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`min-h-target-adult gap-element border-b border-border/30 p-inset ${
        selected ? 'bg-highlighter/20' : ''
      }`}
    >
      <Span className="text-label text-text">{row.title}</Span>
      <Span className="text-caption text-text-muted">{row.subtitle}</Span>
    </Pressable>
  );
}

/**
 * The list pane of the host story: rows write to the host's own scoped store
 * via `useAdaptivePaneSelection` — no story-local state, the same wiring the
 * app's mounts use.
 */
function HostList() {
  const { selectedId, select } = useAdaptivePaneSelection();
  return (
    <View className="h-full bg-surface-raised">
      {ROWS.map((row) => (
        <ListRow
          key={row.id}
          row={row}
          selected={row.id === selectedId}
          onPress={() => select?.(row.id)}
        />
      ))}
    </View>
  );
}

/** The detail pane: reads the same scoped selection the list writes. */
function HostDetail() {
  const { selectedId, select } = useAdaptivePaneSelection();
  const selected = ROWS.find((r) => r.id === selectedId) ?? null;
  if (!selected) {
    return (
      <View className="flex-1 items-center justify-center p-inset">
        <Span className="text-caption text-text-muted">Select a session note</Span>
      </View>
    );
  }
  return (
    <View className="flex-1">
      <DetailNavbar title={selected.title} onDismiss={() => select?.(null)} />
      <View className="gap-stack p-inset">
        <Span className="text-title text-text">{selected.subtitle}</Span>
        <Span className="text-body text-text">{selected.body}</Span>
      </View>
    </View>
  );
}

/**
 * THE HOST — `AdaptivePanes` itself, storyable through the `detail` escape
 * hatch: the primary column is the queue list, the supplied `detail` content
 * renders where the router's Slot would on device. Selection lives in the
 * host's per-instance store, so it survives the viewport crossing a width
 * class (resize the window: compact collapses to the list, expanded tiles
 * list beside detail — the selection is still there).
 */
export const HostTwoPaneWithSelection: Story = {
  render: function Host() {
    return (
      <View className="min-h-96 w-full flex-1 overflow-hidden border-2 border-border">
        <AdaptivePanes detail={<HostDetail />}>
          <AdaptivePanes.Column>
            <HostList />
          </AdaptivePanes.Column>
        </AdaptivePanes>
      </View>
    );
  },
};

/**
 * Selecting a row fills the detail column; closing it collapses the detail and
 * gives the width back to the list. The leading pane animates its WIDTH rather
 * than translating, so neighbours reflow continuously instead of leaving a
 * blank strip — the reason CollapsiblePane exists.
 */
export const ListAndClosableDetail: Story = {
  render: function SplitDemo() {
    // Story-local demo state; the app uses the split-view store.
    const [selectedId, setSelectedId] = useState<string | null>('2');
    const selected = ROWS.find((r) => r.id === selectedId) ?? null;

    return (
      <View className="w-full flex-1 gap-stack bg-surface p-inset">
        <Span className="text-caption text-text-muted">
          Pick a row to open the detail pane; Close details gives the width back.
        </Span>
        <View className="min-h-80 w-full flex-1 flex-row overflow-hidden border-2 border-border">
          <CollapsiblePane width={PRIMARY_WIDTH} open>
            <View className="h-full bg-surface-raised">
              {ROWS.map((row) => (
                <ListRow
                  key={row.id}
                  row={row}
                  selected={row.id === selectedId}
                  onPress={() => setSelectedId(row.id)}
                />
              ))}
            </View>
          </CollapsiblePane>

          <View className="flex-1 border-l-2 border-border bg-surface">
            {selected ? (
              <View className="flex-1">
                <DetailNavbar title={selected.title} onDismiss={() => setSelectedId(null)} />
                <View className="gap-stack p-inset">
                  <Span className="text-title text-text">{selected.subtitle}</Span>
                  <Span className="text-body text-text">{selected.body}</Span>
                </View>
              </View>
            ) : (
              <View className="flex-1 items-center justify-center p-inset">
                <Span className="text-caption text-text-muted">No row selected</Span>
              </View>
            )}
          </View>
        </View>
      </View>
    );
  },
};

/**
 * The three-pane adaptive shape — the Android work, which the iOS host gets
 * from UIKit for free.
 *
 * Primary and supplementary are `SplitViewColumn`s; the detail pane is the
 * router's, and the inspector is a fourth region that slides in over it. The
 * widths here are the real `PANE_WIDTH_DP` values (rem 14, matching the app's
 * metro polyfill), not story numbers, so the proportions are the shipped ones.
 *
 * Which panes are allowed to be on screen is a function of the window size
 * class, so the control below drives the same `windowSizeClassForWidth` the
 * layout uses rather than a story-local toggle.
 */
const SESSIONS: Record<string, { id: string; time: string; learner: string; topic: string; note: string }[]> = {
  r1: [
    { id: 's1', time: '09:00', learner: 'Amina O.', topic: 'Fractions', note: 'Confident on eighths; asked to try tenths.' },
    { id: 's2', time: '10:00', learner: 'Daniel K.', topic: 'Long division', note: 'Close on the estimate step; remainders slip.' },
  ],
  r2: [
    { id: 's3', time: '11:15', learner: 'Priya R.', topic: 'Place value', note: 'Finished the set early. Ready to move on.' },
  ],
  r3: [
    { id: 's4', time: '13:30', learner: 'Tomás L.', topic: 'Word problems', note: 'Needs the question read aloud once.' },
  ],
};

const RESOURCES = [
  { id: 'r1', name: 'Room B', detail: '2 sessions' },
  { id: 'r2', name: 'Room C', detail: '1 session' },
  { id: 'r3', name: 'Online', detail: '1 session' },
];

/**
 * The three-pane adaptive shape — the Android work the iOS host gets from UIKit.
 *
 * The real flow, not a set of toggles: pick a resource in PRIMARY, which fills
 * SUPPLEMENTARY with that resource's sessions; pick a session, which fills
 * DETAIL; press a row inside detail and a closeable INSPECTOR slides in on the
 * right. Selection is what moves between panes, which is the whole point of the
 * shape — each column narrows the one after it.
 *
 * Widths are the shipped `PANE_WIDTH_DP` values, and which columns may be on
 * screen comes from the real `useWindowSizeClass`, so this answers to the
 * viewport toolbar rather than to a control in the story.
 */
export const ThreePaneAdaptive: Story = {
  render: function ThreePane() {
    const sizeClass = useWindowSizeClass();
    const [resourceId, setResourceId] = useState('r1');
    const [sessionId, setSessionId] = useState<string | null>('s2');
    const [inspecting, setInspecting] = useState<string | null>(null);

    const sessions = SESSIONS[resourceId] ?? [];
    const session = sessions.find((x) => x.id === sessionId) ?? null;

    const showSupplementary = sizeClass === 'large';
    const showPrimary = sizeClass === 'large' || sizeClass === 'expanded';

    const pickResource = (id: string) => {
      setResourceId(id);
      // The next column's selection cannot survive its parent changing.
      setSessionId(SESSIONS[id]?.[0]?.id ?? null);
      setInspecting(null);
    };

    return (
      <View className="w-full flex-1 gap-stack bg-surface p-inset">
        <Span className="font-mono text-caption text-text-muted">
          {sizeClass} · primary {PANE_WIDTH_DP.primary} · supplementary{' '}
          {PANE_WIDTH_DP.supplementary} · inspector {PANE_WIDTH_DP.inspector}
        </Span>
        <Span className="text-caption text-text-muted">
          Resize the window to change the columns. Press a row in the detail pane to open the
          inspector.
        </Span>

        <View className="min-h-80 w-full flex-1 flex-row overflow-hidden border-2 border-border">
          <CollapsiblePane width={PANE_WIDTH_DP.primary} open={showPrimary}>
            <View className="h-full border-r-2 border-border bg-surface-raised">
              <View className="border-b border-border/30 p-inset">
                <Span className="text-label text-text">Resources</Span>
              </View>
              {RESOURCES.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => pickResource(r.id)}
                  className={`min-h-target-adult gap-element border-b border-border/30 p-inset ${
                    r.id === resourceId ? 'bg-highlighter/20' : ''
                  }`}
                >
                  <Span className="text-label text-text">{r.name}</Span>
                  <Span className="text-caption text-text-muted">{r.detail}</Span>
                </Pressable>
              ))}
            </View>
          </CollapsiblePane>

          <CollapsiblePane width={PANE_WIDTH_DP.supplementary} open={showSupplementary}>
            <View className="h-full border-r-2 border-border bg-surface-raised">
              <View className="border-b border-border/30 p-inset">
                <Span className="text-label text-text">Sessions</Span>
              </View>
              {sessions.map((x) => (
                <Pressable
                  key={x.id}
                  onPress={() => {
                    setSessionId(x.id);
                    setInspecting(null);
                  }}
                  className={`min-h-target-adult gap-element border-b border-border/30 p-inset ${
                    x.id === sessionId ? 'bg-highlighter/20' : ''
                  }`}
                >
                  <Span className="font-mono text-data text-text">{x.time}</Span>
                  <Span className="text-caption text-text-muted">{x.learner}</Span>
                </Pressable>
              ))}
            </View>
          </CollapsiblePane>

          {/* Third pane — the router's on device. Its rows drive the inspector. */}
          <View className="min-w-0 flex-1 bg-surface">
            {session ? (
              <View className="flex-1">
                <DetailNavbar title={session.learner} onDismiss={() => setSessionId(null)} />
                <View className="gap-stack p-inset">
                  <Span className="text-title text-text">
                    {session.topic} · {session.time}
                  </Span>
                  {['Session note', 'Mastery', 'Attendance'].map((row) => (
                    <Pressable
                      key={row}
                      onPress={() => setInspecting(row)}
                      className={`min-h-target-adult justify-center rounded-card border-2 border-border p-inset ${
                        inspecting === row ? 'bg-highlighter/20' : 'bg-surface-raised'
                      }`}
                    >
                      <Span className="text-label text-text">{row}</Span>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : (
              <View className="flex-1 items-center justify-center p-inset">
                <Span className="text-caption text-text-muted">No session selected</Span>
              </View>
            )}
          </View>

          {/* Inspector: opened by a press in the third pane, closed from its own bar. */}
          <CollapsiblePane width={PANE_WIDTH_DP.inspector} open={inspecting !== null}>
            <View className="h-full border-l-2 border-border bg-surface-raised">
              <DetailNavbar title={inspecting ?? ''} onDismiss={() => setInspecting(null)} />
              <View className="gap-stack p-inset">
                <Span className="text-body text-text">
                  {inspecting} for {session?.learner ?? '—'}.
                </Span>
                <Span className="text-caption text-text-muted">
                  Slides over the detail pane rather than displacing it, and closes from its
                  own bar.
                </Span>
              </View>
            </View>
          </CollapsiblePane>
        </View>
      </View>
    );
  },
};

/**
 * The leading pane collapsed — what a compact width does when the detail is the
 * only thing on screen. Closing is still the affordance, never a back arrow:
 * the list never went anywhere, so "back" would be a lie.
 */
export const LeadingPaneCollapsed: Story = {
  render: function Collapsed() {
    const [paneOpen, setPaneOpen] = useState(false);
    return (
      <View className="w-full flex-1 gap-stack bg-surface p-inset">
        <Pressable
          onPress={() => setPaneOpen((v) => !v)}
          className="min-h-target-adult self-start justify-center rounded-md border-2 border-border-strong bg-primary px-5 shadow-card"
        >
          <Span className="text-label text-on-primary">{paneOpen ? 'Collapse list' : 'Expand list'}</Span>
        </Pressable>
        <View className="min-h-64 w-full flex-1 flex-row overflow-hidden border-2 border-border">
          <CollapsiblePane width={PRIMARY_WIDTH} open={paneOpen}>
            <View className="h-full bg-surface-raised">
              {ROWS.map((row) => (
                <ListRow key={row.id} row={row} selected={false} onPress={() => {}} />
              ))}
            </View>
          </CollapsiblePane>
          <View className="flex-1 border-l-2 border-border bg-surface">
            <DetailNavbar title="Daniel K." onDismiss={() => {}} />
            <View className="p-inset">
              <Span className="text-body text-text">
                Detail keeps its scroll position and selection when the pane collapses — the
                subtree is never swapped per size class.
              </Span>
            </View>
          </View>
        </View>
      </View>
    );
  },
};

/*
  MOUNT AUDIT — instrumentation, and now the regression check for it.

  `AdaptivePanes` used to render two different trees: collapsed put a pane at
  `SafeArea > MotionView > Aside`, expanded put the same pane at
  `SafeArea > View > CollapsiblePane > Aside > PaneContent`. React keeps state by
  tree position and type, so crossing 600 dp was a new position for every pane —
  which rebuilt it and took its local state with it. Three drafts of 3, 4 and 5
  came back from one resize as 0, 0 and 0.

  There is one tree now. Each pane still counts its own mounts and holds a local
  draft, so the property is checkable: resize the window across 600 dp and the
  drafts must not move. `window.__paneAudit` holds the ordered mount log.

  Evidence and method: docs/verification/adaptive-panes/.
*/
const paneAudit: string[] = [];

function recordPaneEvent(entry: string) {
  paneAudit.push(entry);
  if (typeof window !== 'undefined') {
    (window as unknown as { __paneAudit: string[] }).__paneAudit = paneAudit;
  }
}

function AuditPane({ name }: { name: string }) {
  const mounts = useRef(0);
  const [draft, setDraft] = useState(0);
  const sizeClass = useWindowSizeClass();

  useEffect(() => {
    mounts.current += 1;
    recordPaneEvent(`${name}:mount`);
    return () => {
      recordPaneEvent(`${name}:unmount`);
    };
  }, [name]);

  return (
    <View className="flex-1 gap-stack bg-surface p-inset" data-pane-audit={name}>
      <Span className="text-label text-text">{name}</Span>
      <Span className="text-caption text-text-muted">size class: {sizeClass}</Span>
      {/*
        The draft is the point. A mount counter alone shows churn; a value the
        learner typed shows what the churn costs.
      */}
      <Span className="text-body text-text" data-pane-draft={name}>
        draft: {draft}
      </Span>
      <Pressable
        onPress={() => setDraft((v) => v + 1)}
        className="min-h-target-adult self-start justify-center rounded-md border-2 border-border-strong bg-primary px-5"
      >
        <Span className="text-label text-on-primary">Type into {name}</Span>
      </Pressable>
    </View>
  );
}

export const MountAudit: Story = {
  render: function Audit() {
    return (
      <View className="h-full w-full">
        <AdaptivePanes detail={<AuditPane name="tutor" />}>
          <AdaptivePanes.Column>
            <AuditPane name="source" />
          </AdaptivePanes.Column>
          <AdaptivePanes.Column>
            <AuditPane name="review" />
          </AdaptivePanes.Column>
        </AdaptivePanes>
      </View>
    );
  },
};
