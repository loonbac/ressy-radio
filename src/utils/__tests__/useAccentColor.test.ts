import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAccentColor, applyAccent, ACCENT_PRESETS } from '../useAccentColor';

function cssVar(name: string): string {
  return document.documentElement.style.getPropertyValue(name).trim();
}

describe('useAccentColor', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('style');
  });

  it('ships ten presets', () => {
    expect(ACCENT_PRESETS).toHaveLength(10);
  });

  it('applyAccent sets the accent custom properties (and clears on null)', () => {
    applyAccent('#3b82f6');
    expect(cssVar('--color-cyan')).toBe('#3b82f6');
    expect(cssVar('--color-accent-soft')).toContain('#3b82f6');
    expect(cssVar('--color-dark-cyan')).toContain('#3b82f6');

    applyAccent(null);
    expect(cssVar('--color-cyan')).toBe('');
    expect(cssVar('--color-accent-soft')).toBe('');
  });

  it('setAccent applies + persists the chosen colour', () => {
    const { result } = renderHook(() => useAccentColor());
    act(() => result.current.setAccent('#ec4899'));
    expect(result.current.accent).toBe('#ec4899');
    expect(cssVar('--color-cyan')).toBe('#ec4899');
    expect(window.localStorage.getItem('ui.accent')).toBe('#ec4899');
  });

  it('reads a persisted accent on mount and applies it', () => {
    window.localStorage.setItem('ui.accent', '#10b981');
    const { result } = renderHook(() => useAccentColor());
    expect(result.current.accent).toBe('#10b981');
    expect(cssVar('--color-cyan')).toBe('#10b981');
  });

  it('clears the accent (null) — removes the overrides and storage', () => {
    window.localStorage.setItem('ui.accent', '#f97316');
    const { result } = renderHook(() => useAccentColor());
    expect(result.current.accent).toBe('#f97316');

    act(() => result.current.setAccent(null));
    expect(result.current.accent).toBeNull();
    expect(cssVar('--color-cyan')).toBe('');
    expect(window.localStorage.getItem('ui.accent')).toBeNull();
  });
});
