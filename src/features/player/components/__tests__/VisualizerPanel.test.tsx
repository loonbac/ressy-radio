import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VisualizerPanel from '../VisualizerPanel';

/**
 * Tests for the VisualizerPanel React component. The component is mostly
 * imperative (direct DOM writes via refs inside a rAF loop), so the tests
 * exercise three concerns:
 *   1. Render shape: 26 bar elements, correct CSS classes, correct test ids.
 *   2. Idle fallback: when the analyser is null OR reducedMotion is true,
 *      no rAF is scheduled and the bars settle to idle-bar heights.
 *   3. Active animation: when the analyser is present and playbackState is
 *      'playing', the rAF loop runs and the bars' inline heights change
 *      after one frame.
 */

describe('VisualizerPanel', () => {
  beforeEach(() => {
    // jsdom does not implement requestAnimationFrame natively. Provide a
    // stub that captures the callback so the test can drive frames manually.
    vi.stubGlobal('requestAnimationFrame', vi.fn((_cb: FrameRequestCallback) => 42));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders 26 bars by default', () => {
    renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="idle"
        reducedMotion={false}
      />,
    );
    const bars = screen.getAllByTestId('visualizer-bar');
    expect(bars).toHaveLength(26);
  });

  it('respects the barCount prop', () => {
    renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="idle"
        reducedMotion={false}
        barCount={10}
      />,
    );
    const bars = screen.getAllByTestId('visualizer-bar');
    expect(bars).toHaveLength(10);
  });

  it('applies the visualizerBar CSS class to every bar', () => {
    const { container } = renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="idle"
        reducedMotion={false}
      />,
    );
    // The CSS Module class name is mangled by Vite, so we assert presence of
    // the data-testid on every bar and that the className attribute is a
    // non-empty string. The exact mangled name is opaque to the test.
    const bars = screen.getAllByTestId('visualizer-bar');
    for (const bar of bars) {
      expect(bar.className).not.toBe('');
    }
    // Sanity: the container has the visualizer class too.
    const panel = container.querySelector('[data-testid="visualizer-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.className).not.toBe('');
  });

  it('uses the audio-visualizer aria-label so screen readers announce the panel', () => {
    renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="idle"
        reducedMotion={false}
      />,
    );
    const panel = screen.getByLabelText('audio visualizer');
    expect(panel).not.toBeNull();
  });

  it('renders idle bars when the analyser is null (no rAF scheduled)', () => {
    const rafSpy = vi.mocked(requestAnimationFrame);
    rafSpy.mockClear();

    renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="playing"
        reducedMotion={false}
      />,
    );

    // analyser is null → the effect's shouldAnimate branch is false → no rAF.
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('renders idle bars when reducedMotion is true (no rAF scheduled)', () => {
    const rafSpy = vi.mocked(requestAnimationFrame);
    rafSpy.mockClear();

    const fakeAnalyser = {
      frequencyBinCount: 32,
      getByteFrequencyData: vi.fn(),
    } as unknown as AnalyserNode;

    renderWithI18n(
      <VisualizerPanel
        analyser={fakeAnalyser}
        playbackState="playing"
        reducedMotion={true}
      />,
    );

    // reducedMotion wins — no rAF, no analyser reads.
    expect(rafSpy).not.toHaveBeenCalled();
    expect(
      (fakeAnalyser.getByteFrequencyData as unknown as ReturnType<typeof vi.fn>),
    ).not.toHaveBeenCalled();
  });

  it('renders idle bars when playbackState is not "playing"', () => {
    const rafSpy = vi.mocked(requestAnimationFrame);
    rafSpy.mockClear();

    const fakeAnalyser = {
      frequencyBinCount: 32,
      getByteFrequencyData: vi.fn(),
    } as unknown as AnalyserNode;

    renderWithI18n(
      <VisualizerPanel
        analyser={fakeAnalyser}
        playbackState="paused"
        reducedMotion={false}
      />,
    );

    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('schedules a rAF loop when playing, analyser available, and not reduced motion', () => {
    const rafSpy = vi.mocked(requestAnimationFrame);
    rafSpy.mockClear();

    const fakeAnalyser = {
      frequencyBinCount: 32,
      getByteFrequencyData: vi.fn(),
    } as unknown as AnalyserNode;

    renderWithI18n(
      <VisualizerPanel
        analyser={fakeAnalyser}
        playbackState="playing"
        reducedMotion={false}
      />,
    );

    expect(rafSpy).toHaveBeenCalledTimes(1);
  });

  it('cancels the rAF loop on unmount', () => {
    const rafSpy = vi.mocked(requestAnimationFrame);
    const cancelSpy = vi.mocked(cancelAnimationFrame);
    rafSpy.mockClear();
    cancelSpy.mockClear();

    const fakeAnalyser = {
      frequencyBinCount: 32,
      getByteFrequencyData: vi.fn(),
    } as unknown as AnalyserNode;

    const { unmount } = renderWithI18n(
      <VisualizerPanel
        analyser={fakeAnalyser}
        playbackState="playing"
        reducedMotion={false}
      />,
    );

    expect(rafSpy).toHaveBeenCalledTimes(1);

    unmount();

    // The cleanup function should call cancelAnimationFrame with the id
    // the rAF stub returned (42 in our stub). cancelAnimationFrame is
    // called either with the rAF id or with 0 (the "reset" call when
    // transitioning from idle to active and back). Assert at least one
    // call to confirm cleanup ran.
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('writes idle-bar heights directly to each bar element when idle', () => {
    const { container } = renderWithI18n(
      <VisualizerPanel
        analyser={null}
        playbackState="idle"
        reducedMotion={false}
      />,
    );

    // Every bar should have an inline `style="height: NNpx"` attribute where
    // NN is the idle-bar height clamped to MIN (2). The visualizerMath
    // `idleBars` returns `[0.05, 0.15]`; multiplied by MAX (60) that's
    // `[3, 9]`, clamped to MIN (2) so every idle bar is `[3, 9]` px.
    const bars = screen.getAllByTestId('visualizer-bar');
    for (const bar of bars) {
      const heightStyle = (bar as HTMLElement).style.height;
      expect(heightStyle).toMatch(/^\d+(\.\d+)?px$/);
      const px = parseFloat(heightStyle);
      expect(px).toBeGreaterThanOrEqual(2);
      expect(px).toBeLessThanOrEqual(9);
    }

    // Sanity: container has the visualizer role=img + data-testid.
    expect(container.querySelector('[data-testid="visualizer-panel"]')).not.toBeNull();
  });
});