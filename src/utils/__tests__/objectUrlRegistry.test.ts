import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ObjectUrlRegistry } from '../objectUrlRegistry';

describe('ObjectUrlRegistry', () => {
  let registry: ObjectUrlRegistry;

  beforeEach(() => {
    registry = new ObjectUrlRegistry();
  });

  it('starts empty', () => {
    expect(registry.getCount()).toBe(0);
  });

  it('registers URLs under an owner id', () => {
    registry.register('owner-1', 'blob:http://example.com/1');
    expect(registry.getCount()).toBe(1);
  });

  it('registers multiple URLs for the same owner', () => {
    registry.register('owner-1', 'blob:http://example.com/1');
    registry.register('owner-1', 'blob:http://example.com/2');
    expect(registry.getCount()).toBe(2);
  });

  it('revokes URLs for a specific owner', () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');

    registry.register('owner-1', 'blob:http://example.com/1');
    registry.register('owner-2', 'blob:http://example.com/2');

    registry.revoke('owner-1');

    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith('blob:http://example.com/1');
    expect(registry.getCount()).toBe(1);

    revokeSpy.mockRestore();
  });

  it('revokeAll revokes every URL and clears the registry', () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');

    registry.register('owner-1', 'blob:http://example.com/1');
    registry.register('owner-1', 'blob:http://example.com/2');
    registry.register('owner-2', 'blob:http://example.com/3');

    registry.revokeAll();

    expect(revokeSpy).toHaveBeenCalledTimes(3);
    expect(registry.getCount()).toBe(0);

    revokeSpy.mockRestore();
  });

  it('revoke for unknown owner does nothing', () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL');
    registry.revoke('nonexistent');
    expect(revokeSpy).not.toHaveBeenCalled();
    revokeSpy.mockRestore();
  });

  it('getCount remains accurate after revoke', () => {
    registry.register('owner-1', 'blob:http://example.com/1');
    registry.register('owner-1', 'blob:http://example.com/2');
    expect(registry.getCount()).toBe(2);
    registry.revoke('owner-1');
    expect(registry.getCount()).toBe(0);
  });
});
