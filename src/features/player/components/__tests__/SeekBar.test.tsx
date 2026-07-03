import {fireEvent, render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import { describe, expect, it, vi } from 'vitest';
import SeekBar from '../SeekBar';

/**
 * jsdom does not implement `PointerEvent` natively — it does not exist on
 * `globalThis` in the test environment. `fireEvent.pointerDown` builds a
 * synthetic event that drops `clientX`/`clientY` and `pointerId` because the
 * underlying constructor isn't available. The component reads `clientX` (and
 * `pointerId` for capture release), so we construct the events manually as
 * `MouseEvent` instances with the pointer-specific fields attached via
 * `Object.defineProperty`.
 */
function makePointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
  pointerId = 1,
): MouseEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY: 8,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

function dispatchPointer(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number,
): void {
  fireEvent(target, makePointerEvent(type, clientX));
}

function mockRailRect(rail: HTMLElement, width = 100): void {
  Object.defineProperty(rail, 'getBoundingClientRect', {
    value: () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: width,
      bottom: 8,
      width,
      height: 8,
      toJSON: () => ({}),
    }),
    writable: true,
    configurable: true,
  });
}

describe('SeekBar', () => {
  it('renders the position and duration labels using mm:ss formatting', () => {
    renderWithI18n(<SeekBar positionSeconds={65} durationSeconds={240} onSeek={vi.fn()} />);

    expect(screen.getByTestId('seek-bar-position')).toHaveTextContent('1:05');
    expect(screen.getByTestId('seek-bar-duration')).toHaveTextContent('4:00');
  });

  it('formats hour-long durations as h:mm:ss', () => {
    renderWithI18n(<SeekBar positionSeconds={0} durationSeconds={3725} onSeek={vi.fn()} />);

    expect(screen.getByTestId('seek-bar-duration')).toHaveTextContent('1:02:05');
  });

  it('calls onSeek with the click position when the rail is clicked', () => {
    const onSeek = vi.fn();

    const { getByTestId } = renderWithI18n(
      <SeekBar positionSeconds={50} durationSeconds={200} onSeek={onSeek} />,
    );
    const rail = getByTestId('seek-bar-rail') as HTMLElement;
    mockRailRect(rail);

    // Clicking at the 25% mark of a 200s track should commit 50s.
    dispatchPointer(rail, 'pointerdown', 25);
    dispatchPointer(rail, 'pointerup', 25);

    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(50);
  });

  it('clamps the click position to the duration when the pointer is past the rail end', () => {
    const onSeek = vi.fn();

    const { getByTestId } = renderWithI18n(
      <SeekBar positionSeconds={0} durationSeconds={120} onSeek={onSeek} />,
    );
    const rail = getByTestId('seek-bar-rail') as HTMLElement;
    mockRailRect(rail);

    // Click well past the right edge — should clamp to the duration.
    dispatchPointer(rail, 'pointerdown', 250);
    dispatchPointer(rail, 'pointerup', 250);

    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(120);
  });

  it('clamps the click position to zero when the pointer is before the rail', () => {
    const onSeek = vi.fn();

    const { getByTestId } = renderWithI18n(
      <SeekBar positionSeconds={0} durationSeconds={120} onSeek={onSeek} />,
    );
    const rail = getByTestId('seek-bar-rail') as HTMLElement;
    mockRailRect(rail);

    dispatchPointer(rail, 'pointerdown', -50);
    dispatchPointer(rail, 'pointerup', -50);

    expect(onSeek).toHaveBeenCalledWith(0);
  });

  it('updates the displayed position during a drag and commits on pointerup', () => {
    const onSeek = vi.fn();

    const { getByTestId } = renderWithI18n(
      <SeekBar positionSeconds={20} durationSeconds={200} onSeek={onSeek} />,
    );
    const rail = getByTestId('seek-bar-rail') as HTMLElement;
    mockRailRect(rail);

    dispatchPointer(rail, 'pointerdown', 30);
    // No commit yet — drag is in progress.
    expect(onSeek).not.toHaveBeenCalled();

    // Drag the preview position to 75% (150s of 200s).
    dispatchPointer(rail, 'pointermove', 75);
    expect(screen.getByTestId('seek-bar-position')).toHaveTextContent('2:30');

    dispatchPointer(rail, 'pointerup', 75);

    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(150);

    // After commit, the position label falls back to the upstream value (20s).
    expect(screen.getByTestId('seek-bar-position')).toHaveTextContent('0:20');
  });

  it('does not commit a seek if pointerup fires without a preceding pointerdown', () => {
    const onSeek = vi.fn();

    const { getByTestId } = renderWithI18n(
      <SeekBar positionSeconds={0} durationSeconds={120} onSeek={onSeek} />,
    );
    const rail = getByTestId('seek-bar-rail') as HTMLElement;
    mockRailRect(rail);

    dispatchPointer(rail, 'pointerup', 25);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('renders the rail as disabled when duration is zero', () => {
    renderWithI18n(<SeekBar positionSeconds={0} durationSeconds={0} onSeek={vi.fn()} />);

    const rail = screen.getByTestId('seek-bar-rail');
    expect(rail.getAttribute('aria-disabled')).toBe('true');
    expect(rail.getAttribute('tabindex')).toBe('-1');
  });
});