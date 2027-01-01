// Client render under jsdom (../dom-check.mjs --jsdom): NYC-Tron overlays
// portal into document.body after mount, which server rendering never shows.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Button } from '@nyc-tron/ui/components/Button';
import { DialogWithMoyoActions } from '../../../packages/app/components/tron-looks.stories';

export async function mount(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() => root.render((DialogWithMoyoActions as { render: () => React.ReactElement }).render()));
  // Let the modal's effects and portal settle.
  await new Promise((resolve) => setTimeout(resolve, 100));
  // A real click on the real <button> reaches onPress exactly once; a
  // disabled one does not fire.
  let presses = 0;
  const probe = document.createElement('div');
  document.body.appendChild(probe);
  const probeRoot = createRoot(probe);
  flushSync(() =>
    probeRoot.render(
      <>
        <Button title="Probe" onPress={() => { presses += 1; }} />
        <Button title="Off" disabled onPress={() => { presses += 100; }} />
      </>,
    ),
  );
  const [on, off] = Array.from(probe.querySelectorAll('button'));
  on?.click();
  off?.click();
  probeRoot.unmount();
  probe.remove();
  return `${document.body.innerHTML}\n<!-- presses=${presses} -->`;
}
