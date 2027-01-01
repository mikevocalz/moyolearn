// Behaviour probes for the Tron web host (packages/ui/html/tron-host.web.tsx),
// run by tooling/tron-host.test.mjs through `../dom-check.mjs --jsdom`.
// `mount` returns one line of JSON facts; the test asserts on them.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Button } from '@nyc-tron/ui/components/Button';
import { Pressable, Text } from '@acme/ui/html/tron-host';

type Facts = Record<string, unknown>;

const click = (el: Element | null) =>
  el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) ?? null;

export async function mount(container: HTMLElement) {
  const facts: Facts = {};

  // ---- Server render: what the HTML parser sees on first load. ------------
  const ssr = renderToString(
    <div>
      <Pressable onPress={() => {}}>
        <Text>Row</Text>
        <Button title="Inner" onPress={() => {}} />
      </Pressable>
      <Pressable href="/next" accessibilityRole="button" onPress={() => {}}>
        <Text>Link</Text>
      </Pressable>
    </div>,
  );
  const parsed = new DOMParser().parseFromString(`<body>${ssr}</body>`, 'text/html');
  facts.ssrNestedButtons = parsed.querySelectorAll('button button').length;
  facts.ssrInnerTag = parsed.querySelector('[aria-label="Inner"]')?.tagName ?? null;
  facts.ssrHrefTag = parsed.querySelector('[href="/next"]')?.tagName ?? null;
  facts.ssrHrefRole = parsed.querySelector('[href="/next"]')?.getAttribute('role') ?? null;

  // ---- Client render. -------------------------------------------------------
  const presses: Record<string, number> = { outer: 0, inner: 0, link: 0, off: 0 };
  const root = createRoot(container);
  flushSync(() =>
    root.render(
      <div>
        <Button testID="tron-button" title="Go" onPress={() => {}} />
        <Text testID="root-text">
          Hello <Text testID="nested-text">there</Text>
        </Text>
        <Pressable testID="outer" onPress={() => { presses.outer += 1; }}>
          <Text>Row</Text>
          <Button testID="inner" title="Inner" onPress={() => { presses.inner += 1; }} />
        </Pressable>
        <Pressable testID="link" href="#moved" accessibilityRole="button" onPress={() => { presses.link += 1; }}>
          <Text>Go there</Text>
        </Pressable>
        <Pressable testID="off-link" href="#blocked" disabled onPress={() => { presses.off += 1; }}>
          <Text testID="off-label">Not here</Text>
        </Pressable>
        <Pressable testID="item" accessibilityRole="listitem" onPress={() => {}}>
          <Text>Item</Text>
        </Pressable>
      </div>,
    ),
  );
  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`);

  // 1. The resets reach the DOM.
  const button = q('tron-button');
  const buttonStyle = button ? getComputedStyle(button) : null;
  facts.buttonTag = button?.tagName ?? null;
  facts.buttonDisplay = buttonStyle?.display ?? null;
  facts.buttonAppearance = buttonStyle?.getPropertyValue('appearance') ?? null;
  facts.buttonPadding = buttonStyle?.getPropertyValue('padding-top') ?? null;
  const rootText = q('root-text');
  const nestedText = q('nested-text');
  facts.rootTextTag = rootText?.tagName ?? null;
  facts.rootTextWhiteSpace = rootText ? getComputedStyle(rootText).whiteSpace : null;
  facts.rootTextMargin = rootText ? getComputedStyle(rootText).getPropertyValue('margin-top') : null;
  facts.nestedTextWhiteSpace = nestedText ? getComputedStyle(nestedText).getPropertyValue('white-space') : null;
  facts.nestedTextHasClass = (nestedText?.className ?? '') !== (rootText?.className ?? '');

  // 2. A Tron Button inside a host Pressable is not a <button> in a <button>.
  facts.nestedButtons = container.querySelectorAll('button button').length;
  facts.innerTag = q('inner')?.tagName ?? null;
  facts.innerRole = q('inner')?.getAttribute('role') ?? null;
  click(q('inner'));
  facts.pressesAfterInner = { ...presses };

  // 3. href → <a href> that navigates, with the role kept.
  const link = q('link');
  facts.linkTag = link?.tagName ?? null;
  facts.linkHref = link?.getAttribute('href') ?? null;
  facts.linkRole = link?.getAttribute('role') ?? null;
  facts.linkNotPrevented = click(link);
  // Fragment navigation lands on a later task.
  await new Promise((resolve) => setTimeout(resolve, 20));
  facts.hashAfterLink = window.location.hash;

  // 4. A disabled link does not navigate, from itself or from its label.
  const offLink = q('off-link');
  facts.offLinkTag = offLink?.tagName ?? null;
  facts.offLinkNotPrevented = click(offLink);
  facts.offLabelNotPrevented = click(q('off-label'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  facts.hashAfterOffLink = window.location.hash;
  facts.presses = { ...presses };

  // 5. A landmark role still picks its element.
  facts.itemTag = q('item')?.tagName ?? null;

  root.unmount();
  return JSON.stringify(facts);
}
