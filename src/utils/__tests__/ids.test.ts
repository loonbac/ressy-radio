import { describe, it, expect } from 'vitest';
import { createId } from '../ids';

describe('createId', () => {
  it('returns a non-empty string', () => {
    const id = createId();
    expect(id).toBeTruthy();
    expect(typeof id).toBe('string');
  });

  it('includes the prefix when provided', () => {
    const id = createId('track');
    expect(id.startsWith('track-')).toBe(true);
  });

  it('returns unique ids on consecutive calls', () => {
    const a = createId();
    const b = createId();
    expect(a).not.toBe(b);
  });
});
