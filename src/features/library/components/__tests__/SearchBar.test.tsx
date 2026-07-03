import {render, screen, act, fireEvent} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchBar from '../SearchBar';

describe('SearchBar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the input with the provided placeholder', () => {
    renderWithI18n(
      <SearchBar searchQuery="" onSearchChange={vi.fn()} placeholder="Find a track…" />,
    );
    expect(screen.getByPlaceholderText('Find a track…')).toBeInTheDocument();
  });

  it('fires onSearchChange after the debounce window expires', () => {
    const onSearchChange = vi.fn();
    renderWithI18n(<SearchBar searchQuery="" onSearchChange={onSearchChange} />);

    const input = screen.getByRole('searchbox');

    // Type "ambient" character by character. Each keystroke schedules a fresh
    // debounce timer; only the final one survives past the window.
    act(() => {
      fireEvent.change(input, { target: { value: 'a' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'am' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'amb' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'ambi' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'ambie' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'ambien' } });
      vi.advanceTimersByTime(100);
      fireEvent.change(input, { target: { value: 'ambient' } });
    });

    // Not yet — the final keystroke started a 300 ms timer; we are still
    // inside the window.
    expect(onSearchChange).not.toHaveBeenCalled();

    // Advance past the 300 ms debounce. The final timer fires once.
    act(() => {
      vi.advanceTimersByTime(350);
    });

    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenLastCalledWith('ambient');
  });

  it('renders the clear button only when the query is non-empty', () => {
    const { rerender } = renderWithI18n(<SearchBar searchQuery="" onSearchChange={vi.fn()} />);
    expect(screen.queryByTestId('search-bar-clear')).toBeNull();

    rerender(<SearchBar searchQuery="ambient" onSearchChange={vi.fn()} />);
    expect(screen.getByTestId('search-bar-clear')).toBeInTheDocument();
    expect(screen.getByTestId('search-bar-clear')).toHaveAttribute('aria-label', 'Clear search');
  });

  it('fires onSearchChange with an empty string when the clear button is clicked', () => {
    const onSearchChange = vi.fn();
    renderWithI18n(<SearchBar searchQuery="ambient" onSearchChange={onSearchChange} />);

    // Clear is intentionally NOT debounced — the parent should clear the
    // filtered set immediately so the user sees the full library. No timer
    // advance is required.
    act(() => {
      fireEvent.click(screen.getByTestId('search-bar-clear'));
    });

    expect(onSearchChange).toHaveBeenCalledTimes(1);
    expect(onSearchChange).toHaveBeenCalledWith('');
  });
});
