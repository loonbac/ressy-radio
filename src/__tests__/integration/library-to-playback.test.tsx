import { describe, it, expect, vi, beforeEach } from 'vitest';
import {render, screen, within, waitFor} from '@testing-library/react';
import { renderWithI18n } from '../../test/I18nTestProvider';
import App from '../../App';

// Mock AudioEngine to avoid actual audio playback
vi.mock('../../services/AudioEngine', () => ({
  AudioEngine: {
    getInstance: vi.fn(() => ({
      initializeAfterGesture: vi.fn(async () => undefined),
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
      resume: vi.fn(async () => undefined),
      stop: vi.fn(),
      seek: vi.fn(),
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      setPlaybackRate: vi.fn(),
      getAnalyser: vi.fn(() => null),
      setEvents: vi.fn(),
      setTrackEndingLeadTime: vi.fn(),
      getCrossfadeNodes: vi.fn(() => null),
      // PR-10: AudioContext getter; null in tests since the engine
      // isn't really initialised.
      getAudioContext: vi.fn(() => null),
      dispose: vi.fn(),
    })),
  },
}));

describe('App Integration', () => {
  beforeEach(() => {
    // Mock matchMedia
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('renders the app shell without crashing', async () => {
    renderWithI18n(<App />);

    // The app should render the navigation sidebar with all four top-level nav
    // items. Use data-section attributes (the same convention used by
    // `App.test.tsx`) so the assertion survives the navigation sidebar's
    // section header rendering "Playlists" twice (header + nav item).
    const sidebar = await waitFor(() => screen.getByTestId('navigation-sidebar'));
    expect(sidebar).toBeTruthy();

    const nav = within(sidebar).getByTestId('navigation-sidebar-nav');
    const items = within(nav).getAllByTestId('navigation-sidebar-item');
    expect(items).toHaveLength(5);
    expect(items.map((el) => el.getAttribute('data-section'))).toEqual([
      'library',
      'artists',
      'albums',
      'playlists',
      'uploads',
    ]);
  });

  it('shows idle player state', () => {
    renderWithI18n(<App />);
    expect(screen.getByText('No track selected')).toBeTruthy();
  });
});
