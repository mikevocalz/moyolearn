// Real Moyo surfaces through the Tron web host, rendered to HTML by
// ../dom-check.mjs: the look-pattern stories and the forgot-password form.
import { renderToString } from 'react-dom/server';
import * as looks from '../../../packages/app/components/tron-looks.stories';
import { ForgotPasswordContent } from '../../../packages/app/features/onboarding/forgot-password-content';

type Story = { render: () => React.ReactElement };
const story = (s: unknown) => (s as Story).render();

export function render() {
  const sections: Record<string, React.ReactElement> = {
    buttons: story(looks.Buttons),
    cardsAndBadges: story(looks.CardsAndBadges),
    fieldsAndEmptyState: story(looks.FieldsAndStates),
    dialog: story(looks.DialogWithMoyoActions),
    forgotPassword: <ForgotPasswordContent />,
  };
  return Object.entries(sections)
    .map(([name, node]) => `<!-- ${name} -->\n${renderToString(node)}`)
    .join('\n');
}

