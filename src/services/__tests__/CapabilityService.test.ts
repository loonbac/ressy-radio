import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CapabilityService } from '../CapabilityService';

/**
 * Helper to stub `HTMLAudioElement.prototype.canPlayType` with a deterministic
 * value. Returns a spy so tests can assert on it if needed.
 */
function stubCanPlayType(returnValue: string) {
  const spy = vi.fn(() => returnValue);
  // jsdom's HTMLAudioElement prototype may not expose canPlayType; assign it.
  Object.defineProperty(HTMLAudioElement.prototype, 'canPlayType', {
    configurable: true,
    writable: true,
    value: spy,
  });
  return spy;
}

/**
 * Replace the cached singleton with a fresh one so each test gets a clean
 * detection result. The static `instance` field is private; we rely on the
 * fact that `getInstance()` caches on first call, so we re-import the module
 * via `vi.resetModules` to force a fresh instance.
 */
async function freshInstance(): Promise<CapabilityService> {
  vi.resetModules();
  const mod = await import('../CapabilityService');
  return mod.CapabilityService.getInstance();
}

describe('CapabilityService', () => {
  beforeEach(() => {
    // Reset the module registry so each test gets a fresh singleton + cache.
    vi.resetModules();
  });

  it('detect returns an object with every BrowserCapabilities field', async () => {
    stubCanPlayType('probably');
    const svc = await freshInstance();
    const caps = svc.detect();

    expect(caps).toHaveProperty('flac');
    expect(caps).toHaveProperty('webAudio');
    expect(caps).toHaveProperty('directoryPicker');
    expect(caps).toHaveProperty('webkitDirectoryInput');
    expect(caps).toHaveProperty('reducedMotion');
    expect(typeof caps.flac).toBe('boolean');
    expect(typeof caps.webAudio).toBe('boolean');
    expect(typeof caps.directoryPicker).toBe('boolean');
    expect(typeof caps.webkitDirectoryInput).toBe('boolean');
    expect(typeof caps.reducedMotion).toBe('boolean');
  });

  it('detect caches the result — second call returns the same reference', async () => {
    stubCanPlayType('probably');
    const svc = await freshInstance();

    const first = svc.detect();
    const second = svc.detect();

    // Strict reference equality: the cache returns the same object.
    expect(second).toBe(first);

    // Spot-check a few fields to make sure the cached value is reasonable.
    expect(typeof second.flac).toBe('boolean');
  });

  it('flac is supported when canPlayType returns "probably"', async () => {
    stubCanPlayType('probably');
    const svc = await freshInstance();
    const caps = svc.detect();
    expect(caps.flac).toBe(true);
  });

  it('flac is unsupported when canPlayType returns ""', async () => {
    stubCanPlayType('');
    const svc = await freshInstance();
    const caps = svc.detect();
    expect(caps.flac).toBe(false);
  });
});