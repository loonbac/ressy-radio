import { describe, it, expect } from 'vitest';
import { formatTime, formatYear, truncate } from '../format';

describe('formatTime', () => {
  it('formats 0 seconds', () => {
    expect(formatTime(0)).toBe('0:00');
  });

  it('formats seconds under a minute', () => {
    expect(formatTime(45)).toBe('0:45');
  });

  it('formats minutes and seconds', () => {
    expect(formatTime(123)).toBe('2:03');
  });

  it('formats hours, minutes and seconds', () => {
    expect(formatTime(3661)).toBe('1:01:01');
  });

  it('pads minutes and seconds when needed', () => {
    expect(formatTime(3600)).toBe('1:00:00');
  });

  it('handles negative values gracefully', () => {
    expect(formatTime(-5)).toBe('0:00');
  });

  it('handles NaN gracefully', () => {
    expect(formatTime(NaN)).toBe('0:00');
  });

  it('handles Infinity gracefully', () => {
    expect(formatTime(Infinity)).toBe('0:00');
  });
});

describe('formatYear', () => {
  it('returns year as string when provided', () => {
    expect(formatYear(1999)).toBe('1999');
  });

  it('returns em dash when undefined', () => {
    expect(formatYear()).toBe('—');
  });

  it('returns em dash when null', () => {
    expect(formatYear(null as unknown as number)).toBe('—');
  });
});

describe('truncate', () => {
  it('returns the original string when within max length', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  it('truncates with ellipsis when over max length', () => {
    const result = truncate('hello world this is long', 10);
    expect(result).toBe('hello worl…');
    expect(result.length).toBe(11);
  });

  it('handles empty string', () => {
    expect(truncate('', 5)).toBe('');
  });

  it('truncates at exact boundary', () => {
    expect(truncate('12345', 5)).toBe('12345');
    expect(truncate('123456', 5)).toBe('12345…');
  });
});
