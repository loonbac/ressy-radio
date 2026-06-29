import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  CrossfadeCoordinator,
  CROSSFADE_DEFAULTS,
  type CrossfadeOptions,
} from '../CrossfadeCoordinator';
import { FLAT_PROFILE, eqProfileForFadeOut } from '../eqProfile';

// ---------------------------------------------------------------------------
// Minimal mocks for Web Audio API
// ---------------------------------------------------------------------------

/**
 * Fake `AudioParam`. Records every call to the four scheduling methods
 * the coordinator uses (`cancelScheduledValues`, `setValueAtTime`,
 * `linearRampToValueAtTime`) so tests can assert the exact schedule.
 */
class FakeAudioParam {
  value: number;
  constructor(initial: number) {
    this.value = initial;
  }
  cancelScheduledValues = vi.fn((_time: number) => undefined as unknown);
  setValueAtTime = vi.fn((value: number, _time: number) => {
    this.value = value;
    return this;
  });
  linearRampToValueAtTime = vi.fn((value: number, _time: number) => {
    this.value = value;
    return this;
  });
}

/** Shared base so we can spot `connect` / `disconnect` calls if needed. */
class FakeAudioNode {
  connect = vi.fn(() => undefined as unknown);
  disconnect = vi.fn();
}

class FakeGainNode extends FakeAudioNode {
  gain: FakeAudioParam;
  constructor(initial = 1) {
    super();
    this.gain = new FakeAudioParam(initial);
  }
}

class FakeBiquadFilterNode extends FakeAudioNode {
  type: BiquadFilterType = 'lowshelf';
  frequency: FakeAudioParam;
  gain: FakeAudioParam;
  Q: FakeAudioParam;
  constructor(initial = 0) {
    super();
    this.gain = new FakeAudioParam(initial);
    this.frequency = new FakeAudioParam(350);
    this.Q = new FakeAudioParam(1);
  }
}

class FakeAudioContext {
  currentTime = 0;
  destination = new FakeAudioNode();
  state: 'suspended' | 'running' = 'running';
  createGain = vi.fn(() => new FakeGainNode());
  createBiquadFilter = vi.fn(() => new FakeBiquadFilterNode());
}

// ---------------------------------------------------------------------------
// Fixture builder
// ---------------------------------------------------------------------------

interface CoordinatorFixture {
  ctx: FakeAudioContext;
  trackAGain: FakeGainNode;
  trackBGain: FakeGainNode;
  trackALow: FakeBiquadFilterNode;
  trackBLow: FakeBiquadFilterNode;
  trackAMid: FakeBiquadFilterNode;
  trackBMid: FakeBiquadFilterNode;
  trackAHigh: FakeBiquadFilterNode;
  trackBHigh: FakeBiquadFilterNode;
  coordinator: CrossfadeCoordinator;
  /** Sum of all `setValueAtTime` + `linearRampToValueAtTime` calls. */
  allRampCalls(): Array<{ param: string; method: 'set' | 'linear'; value: number; time: number }>;
}

function makeFixture(opts: {
  trackAGainInitial?: number;
  trackBGainInitial?: number;
  currentTime?: number;
} = {}): CoordinatorFixture {
  const ctx = new FakeAudioContext();
  ctx.currentTime = opts.currentTime ?? 100;
  const trackAGain = new FakeGainNode(opts.trackAGainInitial ?? 1);
  const trackBGain = new FakeGainNode(opts.trackBGainInitial ?? 0);
  const trackALow = new FakeBiquadFilterNode(0);
  const trackBLow = new FakeBiquadFilterNode(0);
  const trackAMid = new FakeBiquadFilterNode(0);
  const trackBMid = new FakeBiquadFilterNode(0);
  const trackAHigh = new FakeBiquadFilterNode(0);
  const trackBHigh = new FakeBiquadFilterNode(0);

  const coordinator = new CrossfadeCoordinator(
    ctx as unknown as AudioContext,
    trackAGain as unknown as GainNode,
    trackBGain as unknown as GainNode,
    trackALow as unknown as BiquadFilterNode,
    trackBLow as unknown as BiquadFilterNode,
    trackAMid as unknown as BiquadFilterNode,
    trackBMid as unknown as BiquadFilterNode,
    trackAHigh as unknown as BiquadFilterNode,
    trackBHigh as unknown as BiquadFilterNode,
  );

  function collect(
    param: FakeAudioParam,
    name: string,
  ): Array<{ param: string; method: 'set' | 'linear'; value: number; time: number }> {
    const out: Array<{ param: string; method: 'set' | 'linear'; value: number; time: number }> = [];
    for (const call of param.setValueAtTime.mock.calls) {
      out.push({ param: name, method: 'set', value: call[0] as number, time: call[1] as number });
    }
    for (const call of param.linearRampToValueAtTime.mock.calls) {
      out.push({ param: name, method: 'linear', value: call[0] as number, time: call[1] as number });
    }
    return out;
  }

  return {
    ctx,
    trackAGain,
    trackBGain,
    trackALow,
    trackBLow,
    trackAMid,
    trackBMid,
    trackAHigh,
    trackBHigh,
    coordinator,
    allRampCalls() {
      return [
        ...collect(trackAGain.gain, 'trackAGain'),
        ...collect(trackBGain.gain, 'trackBGain'),
        ...collect(trackALow.gain, 'trackALow'),
        ...collect(trackBLow.gain, 'trackBLow'),
        ...collect(trackAMid.gain, 'trackAMid'),
        ...collect(trackBMid.gain, 'trackBMid'),
        ...collect(trackAHigh.gain, 'trackAHigh'),
        ...collect(trackBHigh.gain, 'trackBHigh'),
      ];
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CrossfadeCoordinator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('scheduleCrossfade — basic gain ramps', () => {
    it('schedules a 1→0 ramp on trackAGain over the crossfade window', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: false,
      });
      expect(handle).not.toBeNull();
      expect(handle?.trackAEndTime).toBe(120);
      expect(handle?.trackBStartAt).toBe(110);
      expect(handle?.durationSec).toBe(10);
      expect(handle?.trackId).toBe('a-track');

      // setValueAtTime anchors the ramp at the current value (1) at 110,
      // then linearRampToValueAtTime ends at 0 at 120.
      const setCalls = f.trackAGain.gain.setValueAtTime.mock.calls;
      expect(setCalls).toHaveLength(1);
      expect(setCalls[0]?.[0]).toBe(1);
      expect(setCalls[0]?.[1]).toBe(110);

      const linearCalls = f.trackAGain.gain.linearRampToValueAtTime.mock.calls;
      expect(linearCalls).toHaveLength(1);
      expect(linearCalls[0]?.[0]).toBe(0);
      expect(linearCalls[0]?.[1]).toBe(120);
    });

    it('schedules a 0→1 ramp on trackBGain over the same window', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: false,
      });

      const setCalls = f.trackBGain.gain.setValueAtTime.mock.calls;
      expect(setCalls[0]?.[0]).toBe(0);
      expect(setCalls[0]?.[1]).toBe(110);

      const linearCalls = f.trackBGain.gain.linearRampToValueAtTime.mock.calls;
      expect(linearCalls[0]?.[0]).toBe(1);
      expect(linearCalls[0]?.[1]).toBe(120);
    });

    it('returns a handle describing the crossfade window', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(200, 195, null, {
        durationSec: 5,
        eqSwapEnabled: false,
      });
      expect(handle).toEqual({
        trackId: null,
        trackAEndTime: 200,
        trackBStartAt: 195,
        durationSec: 5,
      });
      expect(f.coordinator.getActiveHandle()).toBe(handle);
    });

    it('preserves the current gain value at the anchor (does not assume 1 / 0)', () => {
      // Edge case: trackAGain is at 0.4 mid-fade when we schedule a
      // new crossfade. The ramp should anchor at 0.4, not blindly at 1.
      const f = makeFixture({ trackAGainInitial: 0.4, trackBGainInitial: 0.6 });
      f.coordinator.scheduleCrossfade(50, 40, null, {
        durationSec: 10,
        eqSwapEnabled: false,
      });
      expect(f.trackAGain.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(0.4);
      expect(f.trackBGain.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(0.6);
    });
  });

  describe('scheduleCrossfade — defaults', () => {
    it('uses CROSSFADE_DEFAULTS when options are omitted', () => {
      const f = makeFixture();
      // No options passed. TrackAEndTime - TrackBStartAt = 10 s.
      const handle = f.coordinator.scheduleCrossfade(120, 110, 'a-track');
      expect(handle).not.toBeNull();
      expect(handle?.durationSec).toBe(10);
      // EQ swap is on by default → 3 filter ramps per deck (6 total).
      const eqRampCount = f.allRampCalls().filter(
        (c) => c.method === 'linear' && c.param !== 'trackAGain' && c.param !== 'trackBGain',
      ).length;
      expect(eqRampCount).toBe(6);
    });

    it('CROSSFADE_DEFAULTS exposes the documented defaults', () => {
      expect(CROSSFADE_DEFAULTS.durationSec).toBe(10);
      expect(CROSSFADE_DEFAULTS.eqSwapEnabled).toBe(true);
      expect(CROSSFADE_DEFAULTS.eqRampDurationSec).toBe(4);
      expect(CROSSFADE_DEFAULTS.eqProfileA).toEqual(FLAT_PROFILE);
      expect(CROSSFADE_DEFAULTS.eqProfileB).toEqual(FLAT_PROFILE);
    });
  });

  describe('scheduleCrossfade — 3-band EQ swap', () => {
    it('schedules 3 EQ ramps per deck over the last eqRampDurationSec of A', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 4,
        eqProfileA: { low: 2, mid: 0, high: -1 },
        eqProfileB: { low: 0, mid: 1, high: 2 },
      });

      // EQ window = [120 - 4, 120] = [116, 120].
      // Gain ramp window = [110, 120].
      // EQ ramps should start at 116 and end at 120.
      for (const param of [f.trackALow, f.trackBLow, f.trackAMid, f.trackBMid, f.trackAHigh, f.trackBHigh]) {
        const setCalls = param.gain.setValueAtTime.mock.calls;
        expect(setCalls).toHaveLength(1);
        expect(setCalls[0]?.[1]).toBe(116);
        const linearCalls = param.gain.linearRampToValueAtTime.mock.calls;
        expect(linearCalls).toHaveLength(1);
        expect(linearCalls[0]?.[1]).toBe(120);
      }
    });

    it('uses eqProfileA as the start value and eqProfileB as the end value', () => {
      const f = makeFixture();
      const a: CrossfadeOptions['eqProfileA'] = { low: 2, mid: 0, high: -1 };
      const b: CrossfadeOptions['eqProfileB'] = { low: 0, mid: 1, high: 2 };
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 4,
        eqProfileA: a,
        eqProfileB: b,
      });

      // Track A low
      expect(f.trackALow.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(2);
      expect(f.trackALow.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(0);
      // Track A mid
      expect(f.trackAMid.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackAMid.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(1);
      // Track A high
      expect(f.trackAHigh.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(-1);
      expect(f.trackAHigh.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(2);

      // Track B shares the same start (A's profile) and end (B's profile).
      expect(f.trackBLow.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(2);
      expect(f.trackBLow.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackBMid.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackBMid.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(1);
      expect(f.trackBHigh.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(-1);
      expect(f.trackBHigh.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(2);
    });

    it('skips EQ ramps when eqSwapEnabled is false', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: false,
        eqRampDurationSec: 4,
      });
      // No EQ calls on any of the 6 filter nodes.
      for (const param of [f.trackALow, f.trackBLow, f.trackAMid, f.trackBMid, f.trackAHigh, f.trackBHigh]) {
        expect(param.gain.setValueAtTime).not.toHaveBeenCalled();
        expect(param.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
      }
      // But the gain ramps still happened.
      expect(f.trackAGain.gain.setValueAtTime).toHaveBeenCalledTimes(1);
      expect(f.trackBGain.gain.setValueAtTime).toHaveBeenCalledTimes(1);
    });

    it('skips EQ ramps when eqRampDurationSec is 0', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 0,
      });
      for (const param of [f.trackALow, f.trackBLow, f.trackAMid, f.trackBMid, f.trackAHigh, f.trackBHigh]) {
        expect(param.gain.setValueAtTime).not.toHaveBeenCalled();
        expect(param.gain.linearRampToValueAtTime).not.toHaveBeenCalled();
      }
    });

    it('works with the eqProfileForFadeOut helper', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 4,
        eqProfileA: eqProfileForFadeOut('a'),
        eqProfileB: eqProfileForFadeOut('b'),
      });
      // eqProfileForFadeOut('a') = { low: 1, mid: 0, high: -3 }
      expect(f.trackALow.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(1);
      expect(f.trackAMid.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackAHigh.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(-3);
      // eqProfileForFadeOut('b') = { low: -3, mid: 0, high: 1 }
      expect(f.trackALow.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(-3);
      expect(f.trackAMid.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackAHigh.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(1);
    });

    it('clamps the EQ start time so it never starts before the gain ramp', () => {
      // Crossfade is 2 s, but eqRampDurationSec is 10 s → request would
      // start at -8. Coordinator should clamp it to trackBStartAt.
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(102, 100, 'a-track', {
        durationSec: 2,
        eqSwapEnabled: true,
        eqRampDurationSec: 10,
        eqProfileA: { low: 1, mid: 1, high: 1 },
        eqProfileB: { low: 0, mid: 0, high: 0 },
      });
      // EQ start must be >= 100 (the gain ramp start).
      for (const param of [f.trackALow, f.trackAMid, f.trackAHigh, f.trackBLow, f.trackBMid, f.trackBHigh]) {
        const startTime = param.gain.setValueAtTime.mock.calls[0]?.[1] as number;
        expect(startTime).toBeGreaterThanOrEqual(100);
        const endTime = param.gain.linearRampToValueAtTime.mock.calls[0]?.[1] as number;
        expect(endTime).toBe(102);
      }
    });
  });

  describe('scheduleCrossfade — invalid inputs', () => {
    it('returns null when trackBStartAt > trackAEndTime (B starts after A ends)', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(100, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: false,
      });
      expect(handle).toBeNull();
      // Nothing was scheduled.
      expect(f.trackAGain.gain.setValueAtTime).not.toHaveBeenCalled();
      expect(f.trackBGain.gain.setValueAtTime).not.toHaveBeenCalled();
    });

    it('returns null when the window is zero (trackBStartAt == trackAEndTime)', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(100, 100, 'a-track', {
        durationSec: 0,
        eqSwapEnabled: false,
      });
      expect(handle).toBeNull();
    });

    it('returns null when durationSec is non-positive', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(100, 100, 'a-track', {
        durationSec: 0,
        eqSwapEnabled: false,
      });
      expect(handle).toBeNull();
    });

    it('returns null when trackAEndTime is non-finite', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(NaN, 100, 'a-track');
      expect(handle).toBeNull();
    });

    it('returns null when trackBStartAt is non-finite', () => {
      const f = makeFixture();
      const handle = f.coordinator.scheduleCrossfade(100, Infinity, 'a-track');
      expect(handle).toBeNull();
    });
  });

  describe('cancel', () => {
    it('clears scheduled values on every AudioParam the coordinator wrote to', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 4,
      });
      const trackAGainCallsBefore = f.trackAGain.gain.cancelScheduledValues.mock.calls.length;
      const trackALowCallsBefore = f.trackALow.gain.cancelScheduledValues.mock.calls.length;
      // Now cancel.
      f.coordinator.cancel();
      // Each call to `cancel()` adds exactly ONE new call to every param
      // the coordinator wrote to (the scheduleRamp pre-cleanup call
      // already ran at schedule time). 2 gain params + 6 EQ params.
      expect(f.trackAGain.gain.cancelScheduledValues.mock.calls.length).toBe(trackAGainCallsBefore + 1);
      expect(f.trackBGain.gain.cancelScheduledValues.mock.calls.length).toBe(trackAGainCallsBefore + 1);
      for (const param of [f.trackALow, f.trackBLow, f.trackAMid, f.trackBMid, f.trackAHigh, f.trackBHigh]) {
        expect(param.gain.cancelScheduledValues.mock.calls.length).toBe(trackALowCallsBefore + 1);
      }
      // Handle is dropped.
      expect(f.coordinator.getActiveHandle()).toBeNull();
    });

    it('uses the AudioContext.currentTime as the cancel anchor', () => {
      const f = makeFixture({ currentTime: 42.5 });
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', { eqSwapEnabled: false });
      f.coordinator.cancel();
      // The cancel() call's anchor is currentTime (42.5). The earlier
      // scheduleRamp pre-cleanup call uses 110 (the schedule start).
      // We want the LAST call on each param to be the cancel anchor.
      const aCalls = f.trackAGain.gain.cancelScheduledValues.mock.calls;
      const bCalls = f.trackBGain.gain.cancelScheduledValues.mock.calls;
      expect(aCalls[aCalls.length - 1]?.[0]).toBe(42.5);
      expect(bCalls[bCalls.length - 1]?.[0]).toBe(42.5);
    });

    it('is idempotent', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', { eqSwapEnabled: false });
      f.coordinator.cancel();
      const callsAfterFirst = f.trackAGain.gain.cancelScheduledValues.mock.calls.length;
      // Second cancel is a no-op — the param should not see another call.
      f.coordinator.cancel();
      expect(f.trackAGain.gain.cancelScheduledValues.mock.calls.length).toBe(callsAfterFirst);
    });

    it('is a no-op when nothing was scheduled', () => {
      const f = makeFixture();
      f.coordinator.cancel();
      expect(f.trackAGain.gain.cancelScheduledValues).not.toHaveBeenCalled();
    });

    it('re-arming calls cancelScheduledValues on the same param at the new anchor', () => {
      const f = makeFixture();
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', { eqSwapEnabled: false });
      // Back-to-back crossfade without explicit cancel() — the coordinator
      // must call cancelScheduledValues on every param it re-schedules
      // (each `scheduleRamp` does a pre-cleanup pass).
      f.coordinator.scheduleCrossfade(220, 215, 'a-track', { eqSwapEnabled: false });
      // trackAGain.gain.cancelScheduledValues should now have at least
      // 2 calls: one at the first schedule (110) and one at the second (215).
      const cancelCalls = f.trackAGain.gain.cancelScheduledValues.mock.calls.map((c) => c[0]);
      expect(cancelCalls).toContain(110);
      expect(cancelCalls).toContain(215);
    });
  });

  describe('integration with eqProfileForFadeOut', () => {
    it('produces a balanced mirror-image crossfade (A fades down, B fades up, EQ swaps)', () => {
      const f = makeFixture();
      const aProfile = eqProfileForFadeOut('a');
      const bProfile = eqProfileForFadeOut('b');
      f.coordinator.scheduleCrossfade(120, 110, 'a-track', {
        durationSec: 10,
        eqSwapEnabled: true,
        eqRampDurationSec: 4,
        eqProfileA: aProfile,
        eqProfileB: bProfile,
      });
      // A fades 1→0, B fades 0→1.
      expect(f.trackAGain.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(0);
      expect(f.trackBGain.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(1);
      // EQ mirrors: A starts at aProfile, ends at bProfile.
      // Low band: +1 → -3, Mid: 0 → 0, High: -3 → +1.
      expect(f.trackALow.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(aProfile.low);
      expect(f.trackALow.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(bProfile.low);
      expect(f.trackAMid.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(aProfile.mid);
      expect(f.trackAMid.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(bProfile.mid);
      expect(f.trackAHigh.gain.setValueAtTime.mock.calls[0]?.[0]).toBe(aProfile.high);
      expect(f.trackAHigh.gain.linearRampToValueAtTime.mock.calls[0]?.[0]).toBe(bProfile.high);
    });
  });
});
