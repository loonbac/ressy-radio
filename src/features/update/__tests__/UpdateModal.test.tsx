import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UpdateGate from '../UpdateModal';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SEEN_VERSION_KEY = 'musica.lastSeenVersion';

/** Stub `fetch` so `/version.json` resolves to the given payload. */
function stubVersionJson(version: string, changelog: string[]): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ version, changelog }),
    }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('UpdateGate — what\'s new modal (current version, fresh visit)', () => {
  it('shows the centered changelog modal to a user who has not seen it', async () => {
    stubVersionJson(__APP_VERSION__, ['Mejora A', 'Mejora B']);
    render(<UpdateGate />);

    const modal = await screen.findByTestId('whats-new-modal');
    expect(modal).toBeInTheDocument();
    expect(screen.getByText('Mejora A')).toBeInTheDocument();
    expect(screen.getByText(`Ressy-Radio v${__APP_VERSION__}`)).toBeInTheDocument();
    // The pending-update modal must NOT be shown on a current bundle.
    expect(screen.queryByTestId('update-modal')).not.toBeInTheDocument();
  });

  it('persists dismissal so the modal never re-shows for that version', async () => {
    stubVersionJson(__APP_VERSION__, ['Mejora A']);
    const { unmount } = render(<UpdateGate />);

    await screen.findByTestId('whats-new-modal');
    await userEvent.click(screen.getByTestId('whats-new-ok'));

    // Closing is animated: the modal unmounts after the exit animation.
    await waitFor(() =>
      expect(screen.queryByTestId('whats-new-modal')).not.toBeInTheDocument(),
    );
    expect(window.localStorage.getItem(SEEN_VERSION_KEY)).toBe(__APP_VERSION__);

    // Fresh mount (next visit): still hidden for this user.
    unmount();
    render(<UpdateGate />);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('whats-new-modal')).not.toBeInTheDocument();
  });

  it('does not show anything when the version was already seen', async () => {
    window.localStorage.setItem(SEEN_VERSION_KEY, __APP_VERSION__);
    stubVersionJson(__APP_VERSION__, ['Mejora A']);
    render(<UpdateGate />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('whats-new-modal')).not.toBeInTheDocument();
  });

  it('does not show the modal when the changelog is empty', async () => {
    stubVersionJson(__APP_VERSION__, []);
    render(<UpdateGate />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('whats-new-modal')).not.toBeInTheDocument();
  });
});

describe('UpdateGate — pending update modal (newer deployed version)', () => {
  it('shows the reload modal, not the what\'s new modal', async () => {
    stubVersionJson('99.0.0', ['Cambio nuevo']);
    render(<UpdateGate />);

    expect(await screen.findByTestId('update-modal')).toBeInTheDocument();
    expect(screen.queryByTestId('whats-new-modal')).not.toBeInTheDocument();
  });

  it('shows the reload modal even if the user saw an older version\'s changelog', async () => {
    window.localStorage.setItem(SEEN_VERSION_KEY, __APP_VERSION__);
    stubVersionJson('99.0.0', ['Cambio nuevo']);
    render(<UpdateGate />);

    expect(await screen.findByTestId('update-modal')).toBeInTheDocument();
  });

  it('dismissing it marks the new version as seen (no repeat after reload)', async () => {
    stubVersionJson('99.0.0', ['Cambio nuevo']);
    render(<UpdateGate />);

    await screen.findByTestId('update-modal');
    await userEvent.click(screen.getByTestId('update-dismiss'));

    // Closing is animated: the modal unmounts after the exit animation.
    await waitFor(() =>
      expect(screen.queryByTestId('update-modal')).not.toBeInTheDocument(),
    );
    expect(window.localStorage.getItem(SEEN_VERSION_KEY)).toBe('99.0.0');
  });
});
