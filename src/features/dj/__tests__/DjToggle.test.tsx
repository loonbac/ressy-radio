import { screen } from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, beforeEach } from 'vitest';
import DjToggle from '../components/DjToggle';
import { useDjStore } from '../../../stores/djStore';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  useDjStore.setState(
    { isAutoDjEnabled: false, crossfadeDurationSec: 10 },
    false,
  );
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DjToggle', () => {
  it('renders the Auto-DJ label and the off state', () => {
    renderWithI18n(<DjToggle />);

    const button = screen.getByTestId('dj-toggle');
    expect(button).toBeInTheDocument();
    expect(button).toHaveTextContent(/auto-dj/i);
    expect(button).toHaveAttribute('data-enabled', 'false');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('dj-toggle-state')).toHaveTextContent(/off/i);
  });

  it('flips to the on state after a click and writes djStore.isAutoDjEnabled=true', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjToggle />);

    const button = screen.getByTestId('dj-toggle');
    await user.click(button);

    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
    expect(button).toHaveAttribute('data-enabled', 'true');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('dj-toggle-state')).toHaveTextContent(/on/i);
  });

  it('flips back to off when clicked twice', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjToggle />);

    const button = screen.getByTestId('dj-toggle');
    await user.click(button);
    await user.click(button);

    expect(useDjStore.getState().isAutoDjEnabled).toBe(false);
    expect(button).toHaveAttribute('data-enabled', 'false');
  });

  it('activates on Enter key', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjToggle />);

    const button = screen.getByTestId('dj-toggle');
    button.focus();
    await user.keyboard('{Enter}');

    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
  });

  it('activates on Space key', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjToggle />);

    const button = screen.getByTestId('dj-toggle');
    button.focus();
    await user.keyboard(' ');

    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
  });

  it('does nothing when disabled and clicked', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjToggle disabled />);

    const button = screen.getByTestId('dj-toggle');
    expect(button).toBeDisabled();

    await user.click(button);
    expect(useDjStore.getState().isAutoDjEnabled).toBe(false);
  });
});