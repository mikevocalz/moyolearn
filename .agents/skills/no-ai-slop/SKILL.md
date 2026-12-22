---
name: no-ai-slop
description: Edit human-facing prose to remove generic AI phrasing while preserving the writer's actual voice, or audit text for recognizable AI-slop patterns without rewriting. Use for documentation, PR descriptions, release notes, product copy, and other prose.
license: MIT
---

# No AI slop

Adapted from [petergyang/no-ai-slop](https://github.com/petergyang/no-ai-slop), MIT licensed. Keep the original attribution and license in this directory.

## Two modes

**Edit:** Read the complete draft, identify its point and voice, make the minimum effective changes, and return the full revised text plus a short change note.

**Detect:** When asked to audit without rewriting, identify each observable pattern, quote the line, and give a concise fix. Do not guess whether a person or model wrote it, score the draft, or rewrite it.

## Editing rules

- Preserve the writer's vocabulary, cadence, humor, bluntness, uncertainty, and useful rough edges.
- Do not add facts, claims, examples, statistics, citations, or opinions.
- Cut generic setup and empty claims. Replace abstractions with specific mechanisms or evidence only when the draft supplies them.
- Prefer direct verbs and active voice. Keep passive voice when the actor is unknown or irrelevant.
- Keep strong sentences. Do not make every paragraph the same length or shape.
- Keep structure unless it obscures the point.
- Remove filler and inflated words when they add no meaning: "delve", "foster", "leverage", "utilize", "facilitate", "empower", "streamline", "robust", "cutting-edge", "game changer", "transformative", "elevate", "harness", "ever-evolving".
- Remove empty openers such as "Here's the thing", "Let's dive in", "The reality is", and "What nobody tells you".
- Avoid formulaic binary contrasts ("not X, but Y"), fake revelations after colons, dramatic fragments, repeated sentence patterns, synonym cycling, and summary-recap endings.
- Avoid unsupported "experts agree" or "studies show". Name the source or flag the missing evidence.
- Do not use em dashes as a default rhythm. Prefer commas, periods, or parentheses.
- Do not add decorative emoji, bold emphasis, or headers to prose that does not need them.

## Workflow

1. Read the entire draft and identify its audience, purpose, and voice.
2. Mark each sentence that is generic, unsupported, repetitive, or less clear than the writer's original.
3. Make the smallest useful edit.
4. Check the result against `eval.md`.
5. Return the full draft. For detection-only requests, return findings and stop.

This skill is for prose. It is not a code-style linter and must not be used to flatten code comments or technical writing into marketing copy.
