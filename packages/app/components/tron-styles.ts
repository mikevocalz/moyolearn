/**
 * MOYO'S LOOK FOR NYC-TRON CONTROLS — class strings, not components.
 *
 * The controls come from NYC-Tron UI (`@nyc-tron/ui/components/*`) and are
 * imported straight from it at every call site. Tron draws a neutral 1px look;
 * Moyo's neubrutalist one (2px ink borders, hard offset shadows, highlighter
 * and accent fills, age-band target sizes) is expressed here, once, as the
 * Tailwind recipes the old Moyo kit used — moved verbatim from its tv()
 * definitions — and applied with Tron's `unstyled` prop so no Tron default and
 * no Moyo class fight over the same property (Tron does no class merging; see
 * docs/ui/nyc-tron.md, "Styling rules").
 *
 *   <Button {...buttonLook({ variant: 'outline', size: 'sm' })} title="Edit" onPress={edit} />
 *   <Card {...cardLook()}>…</Card>
 *   <Badge {...badgeLook('attention')} label="Needs you" />
 *
 * Every helper returns plain props (strings, `unstyled`, a target size) and
 * nothing else — there is deliberately no wrapper component in this file.
 * Target sizes go through Tron's `targetSize` (an inline min-width/height),
 * which is what `bun run check:targets` verifies.
 *
 * SOT: docs/ui/nyc-tron.md · packages/theme/theme.css (the tokens)
 * SOT-KEYWORDS: nyc-tron tron styles className recipes button card badge look
 *               neubrutalist unstyled targetSize
 */
import { tv } from '@acme/ui/html';

// ---- target sizes (doc 08 §2.4) ------------------------------------------------

/** Age-band minimum press targets, in points. Tron enforces 44 as its floor. */
export const TARGET = { adult: 44, teen: 48, child: 56, young: 72 } as const;

// ---- Button ----------------------------------------------------------------------

/*
  The focus ring is the `focus` token at full alpha (≥3:1 on paper, WCAG
  1.4.11). Press feedback is the hard shadow collapsing into a 3px shift;
  reduced motion drops the transition.
*/
const button = tv({
  slots: {
    root:
      'shrink-0 flex-row items-center justify-center gap-element self-start rounded-control border-2 border-border-strong ' +
      'transition-all duration-fast active:translate-x-[3px] active:translate-y-[3px] active:shadow-none ' +
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 ' +
      'motion-reduce:transition-none',
    label: 'whitespace-nowrap font-semibold',
  },
  variants: {
    variant: {
      primary: { root: 'bg-primary shadow-card hover:bg-primary-pressed', label: 'text-on-primary' },
      accent: { root: 'bg-accent shadow-card hover:bg-accent-pressed', label: 'text-on-accent' },
      outline: { root: 'bg-surface-raised shadow-card hover:bg-surface-sunken', label: 'text-text' },
      ghost: { root: 'border-transparent bg-transparent shadow-none hover:bg-surface-sunken active:shadow-none', label: 'text-text' },
      highlighter: { root: 'bg-highlighter shadow-card hover:bg-highlighter/90 active:opacity-80', label: 'text-on-highlighter' },
      danger: { root: 'bg-danger shadow-card hover:opacity-90', label: 'text-on-danger' },
    },
    size: {
      sm: { root: 'min-h-target-adult px-4 py-2 md:px-5 md:py-2.5', label: 'text-sm md:text-base' },
      md: { root: 'min-h-target-adult px-5 py-2.5 md:px-6 md:py-3', label: 'text-sm md:text-base' },
      lg: { root: 'min-h-target-teen px-6 py-3.5 md:px-8 md:py-4', label: 'text-base md:text-lg' },
      xl: { root: 'min-h-target-child px-8 py-4 md:px-10 md:py-5', label: 'text-label' },
    },
    /*
      Unavailable has to READ as unavailable: in this language the hard shadow
      IS the press affordance, so it goes, with a muted fill and label. Colour
      is deliberately not the only cue.
    */
    disabled: {
      true: {
        root: 'border-border bg-surface-sunken shadow-none hover:bg-surface-sunken active:translate-x-0 active:translate-y-0',
        label: 'text-text-muted',
      },
    },
    fullWidth: { true: { root: 'w-full self-auto' } },
  },
  defaultVariants: { variant: 'primary', size: 'md', disabled: false },
});

export type ButtonLookVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'highlighter' | 'danger';
export type ButtonLookSize = 'sm' | 'md' | 'lg' | 'xl';

const BUTTON_TARGET: Record<ButtonLookSize, number> = {
  sm: TARGET.adult,
  md: TARGET.adult,
  lg: TARGET.teen,
  xl: TARGET.child,
};

export interface ButtonLookOptions {
  variant?: ButtonLookVariant;
  size?: ButtonLookSize;
  /** Pass the same value as the Button's `disabled || loading`. */
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
  labelClassName?: string;
  /** Override the band target (e.g. TARGET.young for K–2 primary actions). */
  targetSize?: number;
}

/** Props for Tron `Button`: `<Button {...buttonLook({ variant: 'outline' })} title=… />`. */
export function buttonLook({
  variant = 'primary', size = 'md', disabled = false, fullWidth = false, className, labelClassName, targetSize,
}: ButtonLookOptions = {}) {
  const s = button({ variant, size, disabled, fullWidth });
  return {
    unstyled: true as const,
    className: s.root({ className }),
    labelClassName: s.label({ className: labelClassName }),
    targetSize: targetSize ?? BUTTON_TARGET[size],
  };
}

// ---- IconButton --------------------------------------------------------------------

const iconButton = tv({
  base:
    'shrink-0 items-center justify-center self-start rounded-md border-2 border-border-strong transition-all duration-fast ' +
    'active:translate-x-[2px] active:translate-y-[2px] active:shadow-none ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 ' +
    'motion-reduce:transition-none',
  variants: {
    variant: {
      primary: 'bg-primary shadow-card hover:bg-primary-pressed',
      ghost: 'border-transparent bg-transparent hover:bg-surface-sunken',
      outline: 'bg-surface-raised shadow-card hover:bg-surface-sunken',
    },
    disabled: { true: 'opacity-50' },
  },
  defaultVariants: { variant: 'primary', disabled: false },
});

export interface IconButtonLookOptions {
  variant?: 'primary' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  className?: string;
}

/**
 * Props for Tron `IconButton` (pass `icon` and `aria-label` yourself). Tron
 * draws the box itself (sm 44, md 48) and never goes under the 44pt target, so
 * Moyo's old 32/40pt boxes become 44 and its 48 stays 48.
 */
export function iconButtonLook({ variant = 'primary', size = 'md', disabled = false, className }: IconButtonLookOptions = {}) {
  return {
    unstyled: true as const,
    size: size === 'lg' ? ('md' as const) : ('sm' as const),
    className: iconButton({ variant, disabled, className }),
    targetSize: size === 'lg' ? TARGET.teen : TARGET.adult,
  };
}

// ---- Card --------------------------------------------------------------------------

const card = tv({
  base: 'rounded-card bg-surface-raised',
  variants: {
    elevation: {
      flat: 'border-2 border-border',
      card: 'border-2 border-border shadow-card',
      raised: 'border-2 border-border shadow-raised',
    },
    padded: { true: 'p-5', false: 'overflow-hidden' },
  },
  defaultVariants: { elevation: 'card', padded: true },
});

export interface CardLookOptions {
  elevation?: 'flat' | 'card' | 'raised';
  padded?: boolean;
  className?: string;
}

/**
 * Props for Tron `Card`. `role: 'article'` keeps the old kit's semantics —
 * react-native-web (and the Tron web host) render it as a real <article>.
 */
export function cardLook({ elevation = 'card', padded = true, className }: CardLookOptions = {}) {
  return {
    unstyled: true as const,
    role: 'article' as const,
    className: card({ elevation, padded, className }),
  };
}

// ---- Badge ---------------------------------------------------------------------------

const badge = tv({
  slots: {
    root: 'flex-row items-center gap-1 self-start rounded-sm border-2 border-border px-2.5 py-0.5',
    label: 'text-xs font-bold',
  },
  variants: {
    tone: {
      neutral: { root: 'bg-surface-sunken', label: 'text-text-muted' },
      primary: { root: 'bg-burgundy-100 dark:bg-burgundy-900/60', label: 'text-burgundy-800 dark:text-burgundy-100' },
      accent: { root: 'bg-ember-100 dark:bg-ember-900/40', label: 'text-ember-800 dark:text-ember-100' },
      success: { root: 'bg-forest-50 dark:bg-forest-900/40', label: 'text-forest-700 dark:text-forest-200' },
      // Needs-attention (doc 08 §4.8): highlighter, never red pen — ink on
      // highlighter measures 14.4:1, which is why this is the tone that fills.
      attention: { root: 'bg-highlighter', label: 'text-on-highlighter' },
      inverse: { root: 'bg-ink-50/15', label: 'text-ink-50' },
      danger: { root: 'bg-danger', label: 'text-on-danger' },
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type BadgeLookTone = 'neutral' | 'primary' | 'accent' | 'success' | 'attention' | 'inverse' | 'danger';

/**
 * Props for Tron `Badge`. Moyo's tones FILL the chip, so Tron's tone dot is
 * switched off (`tone: 'neutral'`) and the fill comes from the recipe.
 */
export function badgeLook(tone: BadgeLookTone = 'neutral', className?: string) {
  const s = badge({ tone });
  return {
    unstyled: true as const,
    tone: 'neutral' as const,
    className: s.root({ className }),
    labelClassName: s.label(),
  };
}

// ---- Banner ------------------------------------------------------------------------

/** Banner frame: Moyo's 2px card frame in place of Tron's tone-coloured border. */
export const bannerFrame =
  'w-full flex-row items-start gap-stack rounded-card border-2 border-border bg-surface-raised p-3.5';

/** The leading status tile a Moyo banner/toast carries, per tone. */
export const statusTile = {
  base: 'h-9 w-9 shrink-0 items-center justify-center rounded-md border-2 border-border',
  info: 'bg-primary',
  warning: 'bg-highlighter',
  incident: 'bg-danger',
  offline: 'bg-surface-sunken',
} as const;

/** Glyph colour on each status tile. */
export const statusGlyph = {
  info: 'text-on-primary',
  warning: 'text-on-highlighter',
  incident: 'text-on-danger',
  offline: 'text-text-muted',
} as const;

// ---- EmptyState --------------------------------------------------------------------

/** The 64pt sunken tile Moyo draws behind an empty-state glyph (Tron draws none). */
export const emptyStateIconTile =
  'mb-2 h-16 w-16 items-center justify-center rounded-md border-2 border-border bg-surface-sunken';

// ---- Fields ----------------------------------------------------------------------------

/**
 * The input frame for TextField / Textarea / SearchBar: Moyo's 2px border and
 * the offset-shadow focus state. Pass as `className` on a Tron field rendered
 * `unstyled` (or as the frame around one), and `fieldInvalid` when it errors.
 */
export const fieldFrame =
  'min-h-target-adult rounded-control border-2 border-border bg-surface-sunken px-3 text-base text-text ' +
  'focus:border-border-strong focus:shadow-card';
export const fieldInvalid = 'border-danger focus:border-danger';
export const fieldLabel = 'text-sm font-medium text-text';

// ---- Avatar --------------------------------------------------------------------------

/** Tron draws no border: Moyo's 2px frame, with `rounded={false}` (rounded-control). */
export const avatarFrame = 'border-2 border-border bg-surface-sunken';

// ---- LoadingSkeleton -------------------------------------------------------------------

/** Tron's skeleton is static; this restores the pulse, honouring reduced motion. */
export const skeletonPulse = 'animate-pulse motion-reduce:animate-none';

// ---- StatCard ----------------------------------------------------------------------------

/** Moyo's stat tile frame on Tron `StatCard` (`unstyled` drops Tron's own). */
export const statCardFrame =
  'gap-element rounded-card border-2 border-border bg-surface-raised p-inset shadow-card';
