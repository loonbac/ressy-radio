import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import AccentColorPicker from '../AccentColorPicker';
import { ACCENT_PRESETS } from '../../../utils/useAccentColor';

describe('AccentColorPicker', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('style');
    delete (document as unknown as Record<string, unknown>).startViewTransition;
  });

  it('renders a swatch per preset', () => {
    renderWithI18n(<AccentColorPicker />);
    for (const preset of ACCENT_PRESETS) {
      expect(screen.getByTestId(`accent-swatch-${preset.id}`)).toBeInTheDocument();
    }
  });

  it('applies + persists the accent when a swatch is clicked', async () => {
    const user = userEvent.setup();
    renderWithI18n(<AccentColorPicker />);

    await user.click(screen.getByTestId('accent-swatch-violet'));

    const violet = ACCENT_PRESETS.find((p) => p.id === 'violet')!.value;
    expect(document.documentElement.style.getPropertyValue('--color-cyan').trim()).toBe(violet);
    expect(window.localStorage.getItem('ui.accent')).toBe(violet);
    // Active swatch reflects the selection.
    expect(screen.getByTestId('accent-swatch-violet')).toHaveAttribute('aria-pressed', 'true');
  });
});
