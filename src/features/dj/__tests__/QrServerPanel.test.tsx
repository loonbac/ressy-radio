import { render, screen, waitFor } from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import QrServerPanel from '../components/QrServerPanel';
import { useDjStore } from '../../../stores/djStore';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  // Reset djStore to a known state so serverInfo is null at the top of each
  // test (each test sets it explicitly when it wants the QR to render).
  useDjStore.setState({ serverInfo: null }, false);
});

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

interface RenderOverrides {
  serverInfo?: { port: number; url: string } | null;
  onDismiss?: () => void;
}

function renderPanel(overrides: RenderOverrides = {}) {
  const onDismiss = overrides.onDismiss ?? vi.fn();
  const props = {
    serverInfo: overrides.serverInfo === undefined ? null : overrides.serverInfo,
    onDismiss,
  };
  return { ...renderWithI18n(<QrServerPanel {...props} />), onDismiss };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('QrServerPanel', () => {
  it('renders the modal title and dismiss button when server info is null', () => {
    renderPanel();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/auto-dj server/i);
    expect(screen.getByTestId('dj-qr-modal-dismiss')).toBeInTheDocument();
  });

  it('shows the "starting server" placeholder when no server info is provided', () => {
    renderPanel({ serverInfo: null });

    expect(screen.getByTestId('dj-qr-frame')).toBeInTheDocument();
    expect(screen.getByText(/starting server/i)).toBeInTheDocument();
    expect(screen.queryByTestId('dj-qr-image')).toBeNull();
  });

  it('renders the literal URL in the URL row', () => {
    renderPanel({ serverInfo: { port: 4533, url: 'http://192.168.1.10:4533' } });

    const urlNode = screen.getByTestId('dj-qr-url');
    expect(urlNode).toHaveTextContent('http://192.168.1.10:4533');
  });

  it('generates a QR data URL when serverInfo.url is provided', async () => {
    renderPanel({ serverInfo: { port: 4533, url: 'http://192.168.1.10:4533' } });

    await waitFor(() => {
      const img = screen.getByTestId('dj-qr-image');
      expect(img).toBeInTheDocument();
      expect(img.tagName).toBe('IMG');
    });

    const img = screen.getByTestId('dj-qr-image');
    expect(img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    expect(img.getAttribute('alt')).toContain('http://192.168.1.10:4533');
  });

  it('disables the copy button when serverInfo is null', () => {
    renderPanel({ serverInfo: null });

    const copy = screen.getByTestId('dj-qr-copy');
    expect(copy).toBeDisabled();
  });

  it('copies the URL to the clipboard when the copy button is clicked', async () => {
    // `userEvent.setup()` installs its own navigator.clipboard stub, so the
    // mock must be defined AFTER setup or the component would hit userEvent's
    // stub instead of this spy.
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderPanel({ serverInfo: { port: 4533, url: 'http://192.168.1.10:4533' } });

    const copy = screen.getByTestId('dj-qr-copy');
    expect(copy).not.toBeDisabled();

    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith('http://192.168.1.10:4533');
  });

  it('flips the copy button to a copied indicator on success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const user = userEvent.setup();
    renderPanel({ serverInfo: { port: 4533, url: 'http://192.168.1.10:4533' } });

    const copy = screen.getByTestId('dj-qr-copy');
    await user.click(copy);

    expect(copy.getAttribute('data-copied')).toBe('true');
    expect(copy).toHaveTextContent(/✓/);
  });

  it('fires onDismiss when the X button is clicked', async () => {
    const user = userEvent.setup();
    const { onDismiss } = renderPanel();

    await user.click(screen.getByTestId('dj-qr-modal-dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('fires onDismiss when the backdrop is clicked', async () => {
    const user = userEvent.setup();
    const { onDismiss } = renderPanel();

    await user.click(screen.getByTestId('dj-qr-modal-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does NOT fire onDismiss when clicking inside the modal', async () => {
    const user = userEvent.setup();
    const { onDismiss } = renderPanel();

    await user.click(screen.getByTestId('dj-qr-modal'));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('fires onDismiss when Escape is pressed (document-level listener)', async () => {
    const user = userEvent.setup();
    const { onDismiss } = renderPanel();

    await user.keyboard('{Escape}');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders the instructions copy', () => {
    renderPanel();

    const instructions = screen.getByTestId('dj-qr-instructions');
    expect(instructions).toBeInTheDocument();
    expect(instructions.textContent).toMatch(/symfonium/i);
  });
});

// Sanity check: a render outside the I18n provider throws (verifies the
// helper, not the component, but ensures the test setup is robust).
describe('QrServerPanel (integration)', () => {
  it('can be rendered with the raw @testing-library/react render', () => {
    expect(() =>
      render(<QrServerPanel serverInfo={null} onDismiss={vi.fn()} />),
    ).toThrow(/I18nProvider/);
  });
});