import assert from 'node:assert/strict';
import test from 'node:test';
import { assessMotionSourceUse } from './catalog.ts';

test('research mode can evaluate all four sources without promoting their rights', () => {
  for (const source of ['streamtalk', 'trimodal-context', 'pats', 'talking-with-hands'] as const) {
    assert.equal(assessMotionSourceUse(source, 'research').allowed, true);
  }
});

test('commercial mode fails closed for sources without a fully cleared dependency chain', () => {
  for (const source of ['streamtalk', 'trimodal-context', 'pats', 'talking-with-hands'] as const) {
    assert.equal(assessMotionSourceUse(source, 'commercial').allowed, false);
  }
});

test('PATS and Talking With Hands are explicitly noncommercial-only', () => {
  assert.equal(assessMotionSourceUse('pats', 'commercial').source.dataLicense, 'CC BY-NC 2.0');
  assert.equal(assessMotionSourceUse('talking-with-hands', 'commercial').source.dataLicense, 'CC BY-NC 4.0');
});

test('StreamTalk remains review-required until SMPL-X and WavLM assets are audited', () => {
  const result = assessMotionSourceUse('streamtalk', 'commercial');
  assert.equal(result.allowed, false);
  assert.equal(result.source.commercialReadiness, 'review-required');
});
