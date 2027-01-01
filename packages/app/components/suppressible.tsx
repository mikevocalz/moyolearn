'use client';
/**
 * A value that k-anonymity suppression may have removed (doc 27 §4), and the
 * only correct way to render one. Rendering a suppressed aggregate as blank or
 * zero is the failure mode this type exists to make unrepresentable: a zero
 * where a small group was hidden is a lie with an equity consequence, and a
 * school board cannot tell the two apart.
 *
 * Moved out of the old kit DataTable when tables moved to NYC-Tron's
 * `@nyc-tron/ui/components/data/DataTable`; it is product logic, not a control.
 */
// Mobbin: https://mobbin.com/screens/35f5c474-ed6a-4c77-a6cb-f2e1d6b12398 (Twenty —
//   hairline rows, values read in place, no zero standing in for a missing value;
//   carried from the table cells this was split out of)
import { HtmlText } from '@acme/ui/html';

export type Suppressible<T> = { value: T } | { suppressed: true };

export const isSuppressed = <T,>(cell: Suppressible<T>): cell is { suppressed: true } =>
  'suppressed' in cell;

/** "Not shown" is a state a reader can act on; blank is a rendering bug and zero is wrong. */
export function SuppressibleValue<T>({
  cell,
  format,
}: {
  cell: Suppressible<T>;
  format?: (value: T) => string;
}) {
  if (isSuppressed(cell)) {
    return (
      <HtmlText className="font-mono text-data text-text-muted" aria-label="Not shown — small group">
        Not shown
      </HtmlText>
    );
  }
  return <>{format ? format(cell.value) : String(cell.value)}</>;
}
