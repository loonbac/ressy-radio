import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useInterfaceZoom } from '../useInterfaceZoom';

/** Read the current zoom the hook wrote to the document root. */
function currentZoom(): string {
  return (document.documentElement.style as CSSStyleDeclaration & Record<string, string>).zoom;
}

function pressCtrl(key: string): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }));
}

describe('useInterfaceZoom', () => {
  beforeEach(() => {
    window.localStorage.clear();
    (document.documentElement.style as CSSStyleDeclaration & Record<string, string>).zoom = '';
  });
  afterEach(() => {
    (document.documentElement.style as CSSStyleDeclaration & Record<string, string>).zoom = '';
  });

  it('applies the persisted zoom on mount', () => {
    window.localStorage.setItem('ui.zoom', '1.4');
    renderHook(() => useInterfaceZoom());
    expect(currentZoom()).toBe('1.4');
  });

  it('Ctrl + "=" zooms in and Ctrl + "-" zooms out by a step', () => {
    renderHook(() => useInterfaceZoom());
    pressCtrl('='); // 1.0 -> 1.1
    expect(currentZoom()).toBe('1.1');
    pressCtrl('-'); // 1.1 -> 1.0
    expect(currentZoom()).toBe('1');
  });

  it('Ctrl + "0" resets to 100%', () => {
    renderHook(() => useInterfaceZoom());
    pressCtrl('=');
    pressCtrl('=');
    expect(currentZoom()).toBe('1.2');
    pressCtrl('0');
    expect(currentZoom()).toBe('1');
  });

  it('Ctrl + wheel adjusts zoom and persists it', () => {
    renderHook(() => useInterfaceZoom());
    // Negative deltaY (scroll up) zooms in.
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true }));
    expect(parseFloat(currentZoom())).toBeGreaterThan(1);
    expect(parseFloat(window.localStorage.getItem('ui.zoom') || '0')).toBeGreaterThan(1);
  });

  it('clamps within [0.5, 3]', () => {
    renderHook(() => useInterfaceZoom());
    for (let i = 0; i < 40; i++) pressCtrl('-'); // way past the floor
    expect(parseFloat(currentZoom())).toBeCloseTo(0.5, 5);
    for (let i = 0; i < 60; i++) pressCtrl('='); // way past the ceiling
    expect(parseFloat(currentZoom())).toBeCloseTo(3, 5);
  });

  it('ignores wheel/keys without a modifier', () => {
    renderHook(() => useInterfaceZoom());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true }));
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
    // Never set → stays at the mount default of '1'.
    expect(currentZoom()).toBe('1');
  });
});
