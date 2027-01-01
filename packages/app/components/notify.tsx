'use client';
/**
 * notify — the imperative toast call (`notify.success('Saved')`), on NYC-Tron's
 * toast store. One module-level store backs every call; `<Toaster />` mounts
 * Tron's ToastProvider over it once, at the app root. The toasts themselves —
 * live region, dismiss control, queueing, the Android Compose Snackbar on
 * device — are Tron's (`@nyc-tron/ui/components/feedback/Toast`).
 *
 * Variants map onto Tron's tones: success → success, error → danger (announced
 * as an alert), info → info, warning and loading → neutral. A loading toast
 * stays until it is dismissed or replaced by the same `id`.
 *
 * SOT: docs/ui/nyc-tron.md
 * SOT-KEYWORDS: notify toast toaster snackbar store tron feedback
 */
import {
  ToastProvider,
  createToastStore,
  type ToastTone,
} from '@nyc-tron/ui/components/feedback/Toast';

export type NotifyVariant = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface NotifyOptions {
  description?: string;
  /** One action. Two competing actions belong in a dialog. */
  action?: { label: string; onPress: () => void };
  /** ms. `loading` ignores this — it stays until you resolve or dismiss it. */
  duration?: number;
  /** Pass to update an existing toast in place rather than stacking a new one. */
  id?: string | number;
}

/** Long enough to read a sentence, short enough not to sit in the way. */
export const DEFAULT_DURATION = 4000;
export const ERROR_DURATION = 6000;
/** "Until dismissed" for a loading toast (the store needs a finite number). */
const UNTIL_DISMISSED = 10 * 60 * 1000;

const TONE: Record<NotifyVariant, ToastTone> = {
  info: 'info',
  success: 'success',
  warning: 'neutral',
  error: 'danger',
  loading: 'neutral',
};

/** The one store every `notify` call writes to and `<Toaster />` renders. */
export const toastStore = createToastStore({ maxVisible: 3 });

function show(variant: NotifyVariant, title: string, options: NotifyOptions = {}) {
  const duration =
    variant === 'loading'
      ? UNTIL_DISMISSED
      : options.duration ?? (variant === 'error' ? ERROR_DURATION : DEFAULT_DURATION);
  return toastStore.show({
    ...(options.id === undefined ? {} : { id: String(options.id) }),
    tone: TONE[variant],
    title,
    description: options.description,
    action: options.action,
    duration,
    live: variant === 'error' ? 'alert' : 'status',
  });
}

export const notify = {
  info: (title: string, options?: NotifyOptions) => show('info', title, options),
  success: (title: string, options?: NotifyOptions) => show('success', title, options),
  warning: (title: string, options?: NotifyOptions) => show('warning', title, options),
  error: (title: string, options?: NotifyOptions) => show('error', title, options),
  loading: (title: string, options?: NotifyOptions) => show('loading', title, options),
  dismiss: (id?: string | number) => toastStore.dismiss(id === undefined ? undefined : String(id)),
};

/** Mount once, last in the root layout, so a toast paints above sheets. */
export function Toaster() {
  return <ToastProvider store={toastStore} placement="top" maxVisible={3} />;
}
