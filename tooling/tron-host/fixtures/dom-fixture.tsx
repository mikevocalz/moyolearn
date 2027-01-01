// Rendered by ../dom-check.mjs through Vite SSR with the Tron web host on.
import { renderToString } from 'react-dom/server';
import { Button } from '@nyc-tron/ui/components/Button';
import { Card } from '@nyc-tron/ui/components/Card';
import { TextField } from '@nyc-tron/ui/components/TextField';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';

export function render() {
  return renderToString(
    <Card>
      <Button title="Start session" onPress={() => {}} />
      <Button title="Saving" loading variant="secondary" />
      <TextField id="email" label="Email" helperText="We never share it" />
      <Badge label="New" tone="success" />
      <EmptyState title="Nothing yet" description="Your sessions appear here." />
    </Card>,
  );
}
