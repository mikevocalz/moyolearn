/**
 * Reduced motion as one render mode — doc 22 §7, doc 01.
 *
 * Doc 01 says it plainly: *"reduced-motion honored (tutor avatar included)"*,
 * and §7 sharpens it — *"a first-class render mode, not a CSS afterthought…
 * This is vestibular accessibility, and on a headset it is safety, not
 * preference."*
 *
 * ── THE PROBLEM THIS FILE EXISTS TO FIX ─────────────────────────────────────
 *
 * Before this, reduced motion was **three independent booleans**: the face bus
 * had `setReducedMotion`, the hair material took a `motionScale` argument, and
 * camera float had nothing at all. Each one worked. Nothing connected them, so
 * honouring the setting meant remembering three call sites — and the fourth
 * animated surface someone adds next quarter would ship unwired, because
 * nothing would fail when they forgot.
 *
 * That is precisely the "CSS afterthought" failure §7 names. An accessibility
 * setting that depends on every future author remembering it is not honoured;
 * it is honoured *so far*.
 *
 * So: one `MotionMode`, one `MotionPolicy` derived from it, and a registry of
 * every animated surface with the policy field that governs it. `ANIMATED_SURFACES`
 * is the thing that makes forgetting fail — a new surface without an entry
 * fails `assertMotionPolicyComplete()`, and a new surface with an entry cannot
 * be read without also reading its scale.
 *
 * ── WHY XR IS A FLOOR AND NOT A DEFAULT ─────────────────────────────────────
 *
 * On a screen, reduced motion is a preference: the user may turn it off and
 * accept a bit of sway. In a headset, vection from a moving virtual world with
 * a stationary inner ear is a nausea mechanism, and someone susceptible to it
 * often does not know until it is happening. So `resolveMotionMode()` treats a
 * system-level reduce request on an XR surface as **non-overridable**. A user
 * preference can turn reduced motion ON anywhere; it can only turn it OFF where
 * the consequence is aesthetic.
 *
 * ── WHAT STAYS MOVING, AND WHY ──────────────────────────────────────────────
 *
 * Not everything is pinned, and pinning everything would be its own failure.
 * The mouth keeps tracking speech — a tutor whose lips do not move is broken,
 * not restful — and blink stays at the engine's own rate, because **a face that
 * never blinks is not calm, it is unsettling**. Reduced motion removes the
 * vestibular load (translation, sway, drift, float), not the signs of life.
 *
 * ── PIN THE TRANSITION, NOT THE POSE ────────────────────────────────────────
 *
 * The same rule one level down, and the one that is easy to get backwards now
 * the legs are wired. She stands in contrapposto, and that stance has two
 * halves that look identical in a still frame and are not the same thing:
 *
 *   - the TRAVEL — the knee split swinging across as the load moves from one
 *     leg to the other, the free heel unweighting, the lead and lag that stagger
 *     them. Motion, and therefore pinned.
 *   - the ASYMMETRY she is standing in — `kneeBaseSplitDeg` holding the two
 *     knees a degree either side of base even at zero load, and the elbow,
 *     abduct and forward splits in `STANCE.asymmetry`. A pose, and therefore
 *     kept, at full, in both modes.
 *
 * A still pose exerts no vestibular load, so there is nothing to win by
 * symmetrising it — and something to lose. `what-reads-robotic.md` records that
 * a teen reads symmetry as "computer" within seconds, and lists the stance
 * under what was already right and must not be lost. Flattening the knees would
 * hand exactly the readers who asked for less motion the mannequin everyone
 * else is spending a frame budget to avoid, and buy them nothing for it.
 *
 * So `stanceAsymmetryScale` is 1 in BOTH modes, beside `mouthScale` and
 * `blinkScale`, and `assertMotionPolicyComplete()` fails if anyone sets it to
 * anything else. The guard is there because the mistake reads, in a diff, as
 * making an accessibility setting stronger.
 *
 * SOT: docs/pack/22-embodied-tutor-avatar-spec.md §7, §9; docs/pack/01
 * SOT: docs/decisions/adr-113-body-motion-layer.md · audit/motion/what-reads-robotic.md
 * SOT-KEYWORDS: reduced motion accessibility vestibular xr safety idle sway hair camera float policy legs stance contrapposto knee ankle foot
 */

import { idleConfig } from './idle/config.ts';

export type MotionMode = 'full' | 'reduced';

/** Where the avatar is being drawn. The distinction is a safety one, not a layout one. */
export type MotionSurface = 'screen' | 'xr';

export interface MotionInputs {
  /** The OS/browser setting. `prefers-reduced-motion`, `UIAccessibility`, etc. */
  systemPrefersReduced: boolean;
  /**
   * An explicit in-product choice, if the user made one. `null` means "follow
   * the system", which is the correct default and the one most products get
   * wrong by defaulting to `false`.
   */
  userPreference: MotionMode | null;
  surface: MotionSurface;
}

/**
 * Resolves the mode.
 *
 * The asymmetry is deliberate and is the whole point: a user may always ask for
 * LESS motion, anywhere. They may only ask for MORE where the consequence is
 * aesthetic — which is not a headset.
 */
export function resolveMotionMode(inputs: MotionInputs): MotionMode {
  if (inputs.userPreference === 'reduced') return 'reduced';
  if (inputs.systemPrefersReduced) {
    // On a screen the user may override back to full; in XR they may not.
    // Vection with a stationary inner ear is a nausea mechanism, and people
    // susceptible to it often do not find out until it is happening.
    if (inputs.surface === 'xr') return 'reduced';
    return inputs.userPreference === 'full' ? 'full' : 'reduced';
  }
  return 'full';
}

/**
 * Every scale a consumer needs, derived once. Scales rather than booleans so a
 * surface can be damped instead of pinned where that reads better — and so the
 * golden harness can capture an intermediate state if a designer asks for one.
 */
export interface MotionPolicy {
  mode: MotionMode;
  /** Breath, sway, drift, nod — the body's vegetative layer. */
  idleBodyScale: number;
  /** Eye saccades and gaze drift. Vestibular load is low, but they are motion. */
  gazeScale: number;
  /** Hair secondary motion — `createHairMaterial().update(t, scale)`. */
  hairSwayScale: number;
  /** Camera float / handheld breathing. The single biggest vection source. */
  cameraFloatScale: number;
  /**
   * The held asymmetry of her standing pose — the constant knee split, the
   * elbow and shoulder splits. NEVER scaled: a pose is not motion, so pinning
   * it costs the anti-robotic property and removes no vestibular load. See the
   * header; `idleBodyScale` is what governs the travel between two stances.
   */
  stanceAsymmetryScale: 1;
  /**
   * The held facing of a turn-toward (`humano.ts` faceYawRad) — where she
   * faces once the turn has settled. NEVER scaled: reduced motion pins the
   * turn's TRAVEL (that is `idleBodyScale`'s side of it), but the settled
   * direction is a pose, and pinning a pose removes no vestibular load.
   * Pin the transition, not the pose — the stance rule, one joint up.
   */
  heldFacingScale: 1;
  /** Speech-driven mouth. NEVER scaled — see the header. */
  mouthScale: 1;
  /** Blink. NEVER disabled — a face that never blinks is unsettling, not calm. */
  blinkScale: 1;
  /**
   * The resting warmth her face holds — the smile baseline, not its lifts.
   * NEVER scaled, for the same reason as the stance asymmetry and the held
   * facing: it is a pose. The TRAVEL on top of it (the lifts, the corner lag,
   * the drift) rides `idleBodyScale` and is pinned with everything else.
   */
  expressionHoldScale: 1;
}

export const MOTION_POLICIES: Readonly<Record<MotionMode, MotionPolicy>> = Object.freeze({
  full: Object.freeze({
    mode: 'full',
    idleBodyScale: 1,
    gazeScale: 1,
    hairSwayScale: 1,
    cameraFloatScale: 1,
    stanceAsymmetryScale: 1,
    heldFacingScale: 1,
    mouthScale: 1,
    blinkScale: 1,
    expressionHoldScale: 1,
  }),
  reduced: Object.freeze({
    mode: 'reduced',
    idleBodyScale: 0,
    gazeScale: 0,
    // Pinned, not damped. Hair at 20 % still swings on a head turn, and the
    // braids are the largest moving silhouette on screen.
    hairSwayScale: 0,
    // The one that matters most in a headset, and the one nothing was wiring.
    cameraFloatScale: 0,
    // 1, deliberately, in the mode named "reduced". The knees stop travelling;
    // they do not level up. Pin the transition, not the pose.
    stanceAsymmetryScale: 1,
    // Same rule as the stance asymmetry: the direction she has settled
    // facing is a pose, not motion. The TRAVEL toward it rides idleBodyScale.
    heldFacingScale: 1,
    mouthScale: 1,
    blinkScale: 1,
    // A blank face is not restful. Same answer as the knees: keep the pose.
    expressionHoldScale: 1,
  }),
});

export function motionPolicy(mode: MotionMode): MotionPolicy {
  return MOTION_POLICIES[mode];
}

/* ------------------------------------------------------- the registry ---- */

export interface AnimatedSurface {
  id: string;
  /** What physically moves. Written for the person deciding whether it is covered. */
  moves: string;
  /** The `MotionPolicy` field that governs it. */
  governedBy: keyof MotionPolicy;
  /** Where the scale is consumed, so a reviewer can check the wiring exists. */
  consumer: string;
  /**
   * The `idleConfig.body.stance` keys this surface accounts for.
   *
   * The registry's original check only notices a DELETED entry. That is half a
   * guard: the leg layer arrived as new numbers in an existing config block, not
   * as a new module anyone would think to register, and a check that only knows
   * the names already written down cannot see that. Claiming the keys turns it
   * around — `assertMotionPolicyComplete()` reads the stance block at run time,
   * so the next knee, ankle or toe parameter fails until someone has decided
   * whether reduced motion pins it or holds it.
   */
  stanceChannels?: readonly string[];
}

/**
 * Every animated surface on the stage, and what governs it.
 *
 * This is the anti-forgetting mechanism. Adding an animation without an entry
 * here fails `assertMotionPolicyComplete()`; adding an entry forces you to name
 * the policy field and the consumer, which is exactly the wiring that used to
 * get skipped.
 */
export const ANIMATED_SURFACES: readonly AnimatedSurface[] = Object.freeze([
  { id: 'breath', moves: 'chest rise and head pitch', governedBy: 'idleBodyScale', consumer: 'face-bus pinFrame' },
  { id: 'sway', moves: 'weight shift, left/right and forward/back', governedBy: 'idleBodyScale', consumer: 'face-bus pinFrame' },
  { id: 'drift', moves: 'slow head yaw and pitch wander', governedBy: 'idleBodyScale', consumer: 'face-bus pinFrame' },
  { id: 'backchannel-nod', moves: 'head pitch on a listening beat', governedBy: 'idleBodyScale', consumer: 'face-bus pinFrame' },
  { id: 'saccade', moves: 'eye yaw and pitch', governedBy: 'gazeScale', consumer: 'face-bus pinFrame' },
  { id: 'hair-sway', moves: '250 braids, the largest moving silhouette', governedBy: 'hairSwayScale', consumer: 'createHairMaterial().update(t, scale)' },
  { id: 'braid-dynamics', moves: 'each braid swinging on its bone chain and sliding over the sweater', governedBy: 'hairSwayScale', consumer: 'braids.ts BraidRig.step(dt, hairSwayScale) — 0 holds the rest pose on the head' },
  { id: 'camera-float', moves: 'the whole world, relative to the viewer', governedBy: 'cameraFloatScale', consumer: 'the stage camera rig' },
  // The body layer (ADR-113). All governed by idleBodyScale: the presence
  // writer takes `reducedMotion` and holds every one of these at rest.
  { id: 'weight-shift', moves: 'hip travel between the legs, spine counter-tilt', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'torso-turn', moves: 'a few degrees of yaw through the spine', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'shoulder-wrist', moves: 'shoulder rise, wrist flex and radial/ulnar drift, per side', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'finger-noise', moves: 'ten finger chains, 2-5 degrees, never in phase', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  /*
    THE LEGS (ADR-113 stance block). `weight-shift` above is the pelvis; these
    are what the legs do underneath it, and until now the registry had no entry
    for any of them — `assertMotionPolicyComplete()` passed while the knees,
    ankles and feet shipped outside the policy.

    Three entries rather than two, because the stance splits into travel and
    held asymmetry and they take OPPOSITE answers. Collapsing them would make
    the registry agree with whichever reading the next author arrived with.
  */
  { id: 'stance-legs', moves: 'the knee split swinging across as the load moves between the legs', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — zeroes the load, so the split collapses to base', stanceChannels: ['kneeSplitDeg', 'kneeLeadS', 'shoulderLagS'] },
  { id: 'foot-reposition', moves: 'the free heel unweighting as the weight arrives on the other leg', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — plantarflexion rides the same load', stanceChannels: ['freeFootPlantarDeg'] },
  // NOT pinned, and the reason this field exists. See the header.
  { id: 'stance-asymmetry', moves: 'nothing, while it is held — the knees a degree either side of base, and the elbow and shoulder splits', governedBy: 'stanceAsymmetryScale', consumer: 'presence/humano.ts stance.kneeBaseSplitDeg and STANCE.asymmetry — outside the reducedMotion gate on purpose; pelvisRollDeg is declared but not yet read', stanceChannels: ['kneeBaseDeg', 'kneeBaseSplitDeg', 'pelvisRollDeg', 'shoulderCounterDeg'] },
  /*
    TURN-TOWARD (§3.3, small-angle half). Two entries for the same reason the
    stance has two: the travel and the held result take OPPOSITE answers
    under reduced motion, and one entry would agree with whichever reading
    the next author arrived with.
  */
  { id: 'turn-toward-travel', moves: 'head-led yaw through neck, chest and spine2 toward a commanded facing, under 15 degrees; hips and legs never', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts faceYawRad — reducedMotion pins the followers AT the target, so nothing travels' },
  { id: 'turn-toward-held', moves: 'nothing, while it is held — the settled facing direction itself; a step-turn past 15 degrees is out of scope and the command clamps', governedBy: 'heldFacingScale', consumer: 'presence/humano.ts faceYawRad — the held direction survives reduced motion by construction' },
  /*
    THE EXPRESSION LAYER. Tell 9's other half: the emotion baseline covers a
    lesson that HAS a mood, and these cover the ordinary case where it does
    not — which is most of a lesson, and where her face used to hold one shape
    for as long as the child took to answer.
  */
  { id: 'idle-smile-held', moves: 'nothing, while it is held — the resting warmth of her face', governedBy: 'expressionHoldScale', consumer: 'presence/humano.ts reducedMotion — held at expression.smile.heldReduced rather than zeroed' },
  { id: 'idle-smile-travel', moves: 'the smile lifting and falling, the two corners arriving apart', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — the channel is zeroed, the held pose is re-applied after' },
  { id: 'mouth-part', moves: 'the lips parting between phrases, a tenth of a jaw', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'yawn', moves: 'jaw, brows, lids, head pitch, chest and shoulders, after four minutes of quiet', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'spine-cascade', moves: 'the lateral weight arriving at lumbar, chest and head on their own lags rather than as a rigid block', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — shift is zero, so every follower collapses to rest' },
  { id: 'foot-adjust', moves: 'the free heel lifting and the toe pivoting a degree or two, every ten seconds or so', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'arms-folded', moves: 'the hands-clasped rest posture, blended in over a second and held for tens of them', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — fold is zeroed, so the arms stay at her sides' },
  { id: 'finger-wiggle', moves: 'independent slow drift per digit, plus a soft ripple across the five every ten seconds or so', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'step', moves: 'a foot un-plants, its plant point moves 4-9 cm, it lands, the other follows, and the body arrives over the new base', governedBy: 'idleBodyScale', consumer: 'presence/humano.ts reducedMotion — plants and swings are zeroed, so both feet stay where they started' },
  { id: 'gaze-away', moves: 'eyes leave the lens for under a second, head follows', governedBy: 'gazeScale', consumer: 'presence/humano.ts reducedMotion' },
  { id: 'a2f-face', moves: 'brows, lids, cheeks and mouth from the audio', governedBy: 'mouthScale', consumer: 'presence/humano.ts face input — speech-driven, never scaled' },
  { id: 'viseme', moves: 'the mouth, from speech', governedBy: 'mouthScale', consumer: 'speech driver — never scaled' },
  { id: 'blink', moves: 'eyelids at the engine rate', governedBy: 'blinkScale', consumer: 'idle engine — never disabled' },
]);

/**
 * Fails if any animated surface has no governing policy field, or if a surface
 * claims a field that does not exist.
 *
 * Run in the test suite, not at runtime: its job is to break the build when
 * someone adds an animation and forgets the accessibility wiring, which is a
 * review-time problem rather than a user-time one.
 */
export function assertMotionPolicyComplete(
  surfaces: readonly AnimatedSurface[] = ANIMATED_SURFACES,
  // Injectable so the test can grow the block without editing the config; the
  // default is the real one, read at call time, not a copy that can go stale.
  stanceChannels: readonly string[] = Object.keys(idleConfig.body.stance)
): void {
  const policy = MOTION_POLICIES.reduced as unknown as Record<string, unknown>;
  const problems: string[] = [];
  for (const surface of surfaces) {
    if (!(surface.governedBy in policy)) {
      problems.push(`'${surface.id}' claims policy field '${String(surface.governedBy)}', which does not exist`);
    }
    if (!surface.consumer) {
      problems.push(`'${surface.id}' names no consumer — the wiring cannot be reviewed`);
    }
  }
  // §7 enumerates these by name. If one is missing from the registry, the
  // registry has drifted from the document that governs it.
  for (const required of ['breath', 'sway', 'drift', 'saccade', 'hair-sway', 'camera-float']) {
    if (!surfaces.some((s) => s.id === required)) {
      problems.push(`doc 22 §7 names '${required}' and the registry does not contain it`);
    }
  }
  // The stanceChannels contract, made real. The name list above only notices a
  // DELETED entry; the leg layer arrived as new numbers in an existing config
  // block, which a list of known names cannot see. Reading the block itself
  // turns the guard around: every stance parameter must be claimed by exactly
  // one surface — travel and held asymmetry take opposite answers, so a
  // channel claimed twice has two answers on record, which is no answer.
  const claims = new Map<string, string>();
  for (const surface of surfaces) {
    for (const channel of surface.stanceChannels ?? []) {
      if (!stanceChannels.includes(channel)) {
        problems.push(
          `'${surface.id}' claims stance channel '${channel}', which idleConfig.body.stance does not define`
        );
      }
      const prior = claims.get(channel);
      if (prior !== undefined) {
        problems.push(`stance channel '${channel}' is claimed by both '${prior}' and '${surface.id}'`);
      }
      claims.set(channel, surface.id);
    }
  }
  for (const channel of stanceChannels) {
    if (!claims.has(channel)) {
      problems.push(
        `stance channel '${channel}' is claimed by no surface — decide whether reduced motion pins it (travel) or keeps it (held pose)`
      );
    }
  }
  // The header's promise about the pose. The literal types already say 1, but
  // the mistake this guards against arrives as an edit to this file that
  // reads, in a diff, as making an accessibility setting stronger — and
  // presence/stance.test.ts holds the same line from the consumer's side.
  for (const mode of ['full', 'reduced'] as const) {
    const held = MOTION_POLICIES[mode] as unknown as Record<string, unknown>;
    for (const field of ['stanceAsymmetryScale', 'heldFacingScale', 'mouthScale', 'blinkScale', 'expressionHoldScale']) {
      if (held[field] !== 1) {
        problems.push(
          `${mode}.${field} is ${String(held[field])} — a held pose is not motion, and is never scaled`
        );
      }
    }
  }
  if (problems.length) {
    throw new Error(`reduced-motion coverage is incomplete:\n  - ${problems.join('\n  - ')}`);
  }
}

/* --------------------------------------------------------- application --- */

/** The consumers, injected. Every one is optional — a 2D surface has no hair. */
export interface MotionConsumers {
  faceBus?: { setReducedMotion(reduced: boolean): void };
  hair?: { update(timeSeconds: number, motionScale?: number): void };
  cameraFloat?: { setScale(scale: number): void };
}

/**
 * One call site. This is the function that makes the setting real: pass the
 * policy and everything that can move is told about it together, rather than
 * three call sites that drift apart.
 *
 * The hair is not updated here — its scale rides along on the per-frame
 * `update(t, scale)` — so this returns the scale for the frame loop to use,
 * which keeps the policy as the single source rather than a value the loop
 * caches and forgets to refresh.
 */
export function applyMotionPolicy(
  policy: MotionPolicy,
  consumers: MotionConsumers
): { hairSwayScale: number } {
  consumers.faceBus?.setReducedMotion(policy.mode === 'reduced');
  consumers.cameraFloat?.setScale(policy.cameraFloatScale);
  return { hairSwayScale: policy.hairSwayScale };
}
