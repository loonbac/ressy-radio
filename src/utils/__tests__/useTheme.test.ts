import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTheme } from '../useTheme';

function hasDark(): boolean {
  return document.documentElement.classList.contains('dark');
}

describe('useTheme', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    // Ensure no leftover startViewTransition from another test.
    delete (document as unknown as Record<string, unknown>).startViewTransition;
  });
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).startViewTransition;
  });

  it('defaults to dark and applies the .dark class on mount', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('dark');
    expect(hasDark()).toBe(true);
  });

  it('reads a persisted light theme', () => {
    window.localStorage.setItem('ui.theme', 'light');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('light');
    expect(hasDark()).toBe(false);
  });

  it('toggles dark → light, updates the class, and persists', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('dark');

    act(() => result.current.toggleTheme());

    expect(result.current.theme).toBe('light');
    expect(hasDark()).toBe(false);
    expect(window.localStorage.getItem('ui.theme')).toBe('light');

    act(() => result.current.toggleTheme());
    expect(result.current.theme).toBe('dark');
    expect(hasDark()).toBe(true);
    expect(window.localStorage.getItem('ui.theme')).toBe('dark');
  });

  it('routes the swap through startViewTransition when available', () => {
    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });
    (document as unknown as Record<string, unknown>).startViewTransition =
      startViewTransition;

    const { result } = renderHook(() => useTheme());
    act(() => result.current.toggleTheme());

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(result.current.theme).toBe('light');
  });
});
