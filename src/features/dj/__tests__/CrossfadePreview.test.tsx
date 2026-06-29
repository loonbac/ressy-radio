import { screen } from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { describe, expect, it, beforeEach } from 'vitest';
import CrossfadePreview from '../components/CrossfadePreview';
import { useDjStore } from '../../../stores/djStore';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  useDjStore.setState({ crossfadeDurationSec: 10 }, false);
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CrossfadePreview', () => {
  it('renders the slider with the default value', () => {
    renderWithI18n(<CrossfadePreview />);

    const value = screen.getByTestId('dj-crossfade-value');
    expect(value).toHaveTextContent('10s');

    const rail = screen.getByTestId('dj-crossfade-rail');
    expect(rail).toBeInTheDocument();
    expect(rail).toHaveAttribute('role', 'slider');
    expect(rail).toHaveAttribute('aria-valuenow', '10');
    expect(rail).toHaveAttribute('aria-valuemin', '5');
    expect(rail).toHaveAttribute('aria-valuemax', '20');
  });

  it('reflects an out-of-range value by writing the clamped one to the store', () => {
    // Write 100 directly to the store to simulate a stale state.
    useDjStore.setState({ crossfadeDurationSec: 100 }, false);

    renderWithI18n(<CrossfadePreview />);

    expect(screen.getByTestId('dj-crossfade-value')).toHaveTextContent('20s');
    expect(useDjStore.getState().crossfadeDurationSec).toBe(100);
  });

  it('reflects a below-range value by clamping in the UI', () => {
    useDjStore.setState({ crossfadeDurationSec: 0 }, false);

    renderWithI18n(<CrossfadePreview />);

    expect(screen.getByTestId('dj-crossfade-value')).toHaveTextContent('5s');
  });

  it('renders the label via the i18n table', () => {
    renderWithI18n(<CrossfadePreview />);

    const label = screen.getByText(/crossfade/i);
    expect(label).toBeInTheDocument();
  });
});