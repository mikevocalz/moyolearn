---
name: natalie-motion-evaluation
description: Evaluate conversational avatar motion for semantic timing, naturalness, diversity, continuity, hand realism, listener behavior, accessibility, and child-safety. Use when comparing gesture models, reviewing generated motion, building fixtures, or accepting Natalie animation changes.
---

# Natalie motion evaluation

## Test the conversation, not isolated poses

Build a scenario matrix that covers:
- Explanation and teaching with illustrative gestures.
- Questions and answers with restrained emphasis.
- Storytelling with varied gesture rhythm.
- Listening to a learner for short and long turns.
- Backchannels, turn-yield, interruptions, and pauses.
- Neutral, excited, uncertain, and calm tutor delivery.
- Different speaking rates, sentence lengths, and supported languages.
- Silence and reduced-motion mode.

## Required measurements

Report metrics with the exact dataset split, fps, skeleton, checkpoint hash, and evaluator version:
- Fréchet Gesture Distance (FGD) for distributional similarity.
- Beat Consistency / audio-motion synchronization.
- Gesture diversity against the ground-truth range, not "higher is always better".
- Semantic alignment between transcript spans and gesture events.
- Joint velocity and acceleration/jerk distributions.
- Root drift and long-horizon continuity.
- Hand/finger range, contact plausibility, and left/right symmetry.
- Listener-response latency and turn-transition timing.
- Stillness ratio and gesture density by conversation type.

Metrics are not interchangeable. FGD does not prove semantic correctness, natural listening, or safe social behavior.

## Visual review

Render the same deterministic clips from front, three-quarter, and side views. Inspect:
- Shoulder and wrist arcs.
- Finger articulation and hand settling.
- Head/neck coordination with torso.
- Foot contact and root drift.
- Motion starts/stops and cross-chunk seams.
- Facial expression ownership and gaze breaks.
- Whether the motion looks intentional at normal playback speed, not only frame-by-frame.

Use Blender MCP for rig inspection, retarget verification, and renders. Preserve reproducible scene files and evidence. Do not mark a screenshot as a test result without the exact source clip and settings.

## Safety and accessibility

Run the existing gesture firewall on provider-space and target-space tracks. Verify no reach toward camera, lean-in, sustained stare, beckoning, simulated affection, attention-seeking wave, or disappointed slump. Invalid chunks fail closed to the existing calm idle; never splice around a bad frame.

Run reduced-motion and low-performance-tier checks. Reduced motion must be genuinely still except for explicitly permitted essential cues.

## Acceptance

A change passes only when:
1. Unit and type tests pass.
2. The exact model/data/checkpoint provenance is recorded.
3. All required scenario clips have reproducible outputs.
4. Objective metrics are compared to a pinned baseline.
5. Human visual review records specific defects and fixes.
6. Child-safety and reduced-motion gates pass.
7. No test or metric is described as run unless its output exists.
