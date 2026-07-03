import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const togglePlayPause = vi.fn();
vi.mock('../playerController', () => ({
  playerController: { togglePlayPause: () => togglePlayPause() },
}));

import { usePlayerHotkeys } from '../usePlayerHotkeys';

function pressSpace(target?: EventTarget): void {
  const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
  if (target) target.dispatchEvent(event);
  else window.dispatchEvent(event);
}

describe('usePlayerHotkeys', () => {
  beforeEach(() => {
    togglePlayPause.mockClear();
    document.body.innerHTML = '';
  });

  it('Space toggles play/pause', () => {
    renderHook(() => usePlayerHotkeys());
    pressSpace();
    expect(togglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('ignores Space while typing in an input', () => {
    renderHook(() => usePlayerHotkeys());
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    pressSpace(input);
    expect(togglePlayPause).not.toHaveBeenCalled();
  });

  it('ignores Space when a button is focused (button handles it itself)', () => {
    renderHook(() => usePlayerHotkeys());
    const btn = document.createElement('button');
    document.body.appendChild(btn);
    pressSpace(btn);
    expect(togglePlayPause).not.toHaveBeenCalled();
  });

  it('ignores Ctrl+Space', () => {
    renderHook(() => usePlayerHotkeys());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true }));
    expect(togglePlayPause).not.toHaveBeenCalled();
  });
});
