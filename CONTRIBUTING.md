# Contributing — Moyo

Rules, not architecture. Specs live in `docs/pack/`; read them when planning, not when coding.

## Finding things (do this first)
- **Grep before you read.** `grep -rl "SOT-KEYWORDS:.*<term>" packages apps` to narrow files, then open only the match. Never read a directory to "get oriented."
- Source-of-truth keywords are in the header block of every significant file. Add them when you create one.
- `packages/app/components/index.ts` (`@acme/app/components`) is the product-component index. Check it before building any UI.
- Controls are NYC-Tron's (`@nyc-tron/ui/components/*`, exact subpaths — the package root exports five things). `docs/ui/nyc-tron.md` is the source of truth for imports, styling and the web host.
- The semantic HTML elements and the styled `Text`/`Heading`/`Container` are `@acme/ui/html` (`packages/ui/html/index.tsx`) — `@acme/ui` has no other entry point.

## Patterns are law
- This codebase runs on established patterns. **Verify the pattern exists before using it; never invent a second way to do something that already has a way.**
- Before creating a type, component, hook, or service: it probably already exists. Search first.
- New shared logic gets globalized into the registry or a service — never copied into a second feature.

## Scaffolding
- Scaffold with `bun run gen domain|feature|component` — never hand-roll the folder shape. The generator is the pattern.

## The block
- Every server operation goes through `protectedOperation()` in `packages/app/core`. No exceptions, no direct handlers.
- **Only repositories touch `@acme/payload`.** Only services call repositories. Features import a domain's `index.ts` — never a deep path.
- Every repository and service file starts with `import 'server-only'` as its first line.
- Cross-boundary types travel as **type-only imports** (`import type`). No tRPC, no client bundling of server code.
- Identity is **never** a parameter. `learnerId`, `orgId`, and `userId` come from `ctx` at the service boundary — never from client input, never from an AI tool argument, never inferred from a prompt.

## Types
- `strict` everywhere. `any` and `unknown` are banned. No `@ts-expect-error` without a linked issue.
- Types are **derived, never hand-written**: Payload generated types and Better Auth generated types are the source of truth; registry types come from `as const satisfies` maps.
- Invalid prop/state combinations must be unrepresentable — discriminated unions, not optional-prop soup.
- Run `bun run typecheck` before handing anything back. Green from a cold cache or it isn't done.

## UI
- Tokens only. No raw values — no `p-[13px]`, no hex colors, no hardcoded `text-white`. If a token doesn't exist, add it to `packages/theme/tokens.ts`.
- Check for an existing component before creating one. Extend or compose; never duplicate a near-identical component.
- Layers: `@acme/ui/html` (semantic elements, depends only on `@acme/theme`) + `@nyc-tron/ui` (controls) → `@acme/app/components` (product components, never import `packages/app/features`) → `packages/app/features` (screens). Both boundaries are lint-enforced.
- Controls come from [NYC-Tron UI](https://github.com/mikevocalz/NYC-Tron-UI): `import { Button } from '@nyc-tron/ui/components/Button'`. Never build a wrapper that re-implements one, and never reintroduce a deleted kit primitive (`bun run check:tron` fails).
- Moyo's look is class strings, spread first: `<Button {...buttonLook({ variant: 'outline', size: 'sm' })} title="Cancel" onPress={…} />`, `<Card {...cardLook()}>`, `<Badge {...badgeLook('attention')} label="…" />` (`packages/app/components/tron-styles.ts`). Tron does not merge classes — add only non-conflicting utilities with `className`; restyle with `unstyled` + a recipe.
- Semantics come from `@acme/ui/html` (Main, Section, Article, Nav, Form, Label, FileInput, headings). No raw `<button>`/`<input>`/`<select>`/`<textarea>` in shared code, and no press/input control from `react-native` outside a `.native` fork.
- Tron reads Moyo's tokens (`--color-primary`, `--color-surface-raised`, `--color-border`, `--radius-control`, …) straight from `packages/theme/theme.css`; never mount `TronThemeProvider`.
- Spacing uses the named tiers (`gap-stack`, `gap-group`, …). Touch targets come from the age-band token, never a hardcoded size — on Tron controls through `targetSize` (`buttonLook` sets it; `TARGET.young` for K–2), which `bun run check:targets` verifies.
- Hierarchy comes from size, weight, and space. Borders are structure, never emphasis. One display moment and one highlighter accent per screen.

## Design sequence
Every screen goes through these steps in order; each leaves the artifact named beside it.
1. User research: who uses the screen, when, and how often.
2. Mobbin pass: 3–5 structural references, cited structure-only in the file header.
3. Design system: token diff in `packages/theme/tokens.ts`.
4. web-designer-pro (`tooling/web-designer-pro`): `DIRECTION.md`, three explorations (`explore/a|b|c`) for anything hero-scale, shots per round (`shots/rN/sheet.png`), scores in `CRITIQUE.md`.
5. Frontend design: the screen, built from tokens.
6. UX copy.
7. Accessibility review: screen reader, keyboard, contrast in light and dark.
8. Design critique against the rubric in `CRITIQUE.md`.
9. Design handoff, including a motion row per component (`docs/motion/README.md`).
10. Code review.

CI's `design-evidence` job re-shoots and scans both web apps on every PR; a scan FAIL fails the build.

## Children's surfaces
- No paywall, price, or upgrade prompt may render on a learner surface. Ever.
- No engagement-pressure mechanics aimed at minors — no shame copy, no guilt notifications, no late-night pushes.
- Learner-facing AI operations must traverse the Safety Plane. Never call a model directly from a feature.

## Comments
- Header block per file: what it is, why it exists, where the source of truth lives, `SOT-KEYWORDS:`.
- Comment **decisions and non-obvious constraints** — why this fallback, why this ordering, why this isn't the obvious approach.
- Do not narrate code. No "// map over the items". No placeholder or TODO-stub comments in delivered work.

## Delivery
- Finish the feature. No stubs, no "next steps" handoffs, no half-wired paths.
- Work on a branch per feature or iteration.
- **Git:** read status and history freely. Never run `reset --hard`, `checkout --force`, `rebase`, `clean`, or force-push without explicit approval.

