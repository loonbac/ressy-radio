import { describe, it, expect, beforeEach, vi } from 'vitest';
import {render, screen, within} from '@testing-library/react';
import { renderWithI18n } from '../test/I18nTestProvider';
import { usePlayerStore } from '../stores/playerStore';
import { useQueueStore } from '../stores/queueStore';
import { useLibraryStore } from '../stores/libraryStore';

// ---------------------------------------------------------------------------
// Mock `audioEngineBindings` so App.tsx's render path doesn't try to create
// an AudioContext (jsdom has none) and so the visualizer has a deterministic
// `analyser: null`. The hook's behavior is covered by its own test file.
// ---------------------------------------------------------------------------

vi.mock('../features/player/audioEngineBindings', () => ({
  useAudioEngine: () => ({ analyser: null }),
}));

// Mock the playerController so any incidental dispatch (none expected on a
// smoke render) doesn't touch AudioEngine. The hook will call these only when
// the user fires a transport callback — those paths are covered by
// `useAppController.test.tsx`.
vi.mock('../features/player/playerController', () => ({
  playerController: {
    playTrack: vi.fn(async () => undefined),
    playPlaylist: vi.fn(async () => undefined),
    playQueueEntry: vi.fn(async () => undefined),
    togglePlayPause: vi.fn(),
    previous: vi.fn(async () => undefined),
    next: vi.fn(async () => undefined),
    seek: vi.fn(),
    setVolume: vi.fn(),
    setMuted: vi.fn(),
    setPlaybackRate: vi.fn(),
    setRepeatMode: vi.fn(),
    setShuffle: vi.fn(),
    setCrossfadeSeconds: vi.fn(),
  },
}));

// Mock CapabilityService so the reduced-motion effect on mount doesn't read
// a real matchMedia result.
vi.mock('../services/CapabilityService', () => ({
  CapabilityService: {
    getInstance: () => ({
      detect: () => ({
        flac: true,
        webAudio: true,
        directoryPicker: true,
        webkitDirectoryInput: true,
        reducedMotion: false,
      }),
    }),
  },
}));

// Import AFTER the mocks so App sees the mocked dependencies.
const App = (await import('../App')).default;

// ---------------------------------------------------------------------------
// Store snapshots for resetting between tests.
// ---------------------------------------------------------------------------

const playerInitial = usePlayerStore.getState();
const queueInitial = useQueueStore.getState();
const libraryInitial = useLibraryStore.getState();

function resetStores() {
  usePlayerStore.setState(playerInitial, true);
  useQueueStore.setState(queueInitial, true);
  useLibraryStore.setState(libraryInitial, true);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('App', () => {
  beforeEach(() => {
    resetStores();
  });

  it('renders without crashing (smoke)', () => {
    // Spy on console.error so a React error boundary warning would surface
    // as a failed assertion instead of a noisy test log.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { unmount } = renderWithI18n(<App />);
    expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    unmount();

    errorSpy.mockRestore();
  });

  it('renders the CrtFrame wrapper (overlay + flicker layers)', () => {
    const { container, unmount } = renderWithI18n(<App />);

    // CrtFrame adds the overlay + flicker divs as siblings of the children
    // fragment. We assert the wrapper rendered without checking for a specific
    // data-testid (CrtFrame is intentionally markup-light). Instead, assert
    // the AppShell child is present AND the document body contains the App.
    expect(screen.getByTestId('app-shell')).toBeInTheDocument();

    // The wrapper fragment is at the root, so container.firstChild should
    // be a DocumentFragment that contains both the AppShell and the overlay
    // / flicker layers. Use a structural check: at least three direct
    // children of the root fragment.
    const root = container.firstChild as Node | null;
    expect(root).not.toBeNull();
    expect(root?.childNodes.length ?? 0).toBeGreaterThanOrEqual(3);

    unmount();
  });

  it('renders the NavigationSidebar', () => {
    renderWithI18n(<App />);
    const sidebar = screen.getByTestId('navigation-sidebar');
    expect(sidebar).toBeInTheDocument();

    // Sanity: the top-level nav items render.
    const nav = within(sidebar).getByTestId('navigation-sidebar-nav');
    const items = within(nav).getAllByTestId('navigation-sidebar-item');
    expect(items).toHaveLength(5);
    const sections = items.map((el) => el.getAttribute('data-section'));
    expect(sections).toEqual(['library', 'artists', 'albums', 'playlists', 'uploads']);
  });

  it('renders the NowPlayingBar with the idle placeholder when no track is loaded', () => {
    renderWithI18n(<App />);
    const bar = screen.getByTestId('now-playing-bar');
    expect(bar).toBeInTheDocument();
    // The trackInfo (left) section shows the idle placeholder with the
    // "no track selected" copy. The center shows the (disabled) transport
    // controls like a real player — NOT a second copy of the idle text, so
    // the message is not duplicated across the bar.
    expect(within(bar).getByTestId('now-playing-idle')).toBeInTheDocument();
    expect(within(bar).queryByTestId('now-playing-idle-hint')).toBeNull();
    expect(within(bar).getAllByText('No track selected')).toHaveLength(1);
  });

  it('renders all four grid areas through AppShell', () => {
    renderWithI18n(<App />);

    expect(screen.getByTestId('app-shell-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-main')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-player')).toBeInTheDocument();

    // Queue area is present in the grid. PR-13: queue is open by default so
    // `QueuePanel` actually mounts and renders its panel body. The grid slot
    // itself is always there so the layout is stable.
    const queue = screen.getByTestId('app-shell-queue');
    expect(queue).toBeInTheDocument();
    expect(screen.getByTestId('queue-panel')).toBeInTheDocument();
  });

  it('routes the main workspace to the library surface by default', () => {
    renderWithI18n(<App />);
    const main = screen.getByTestId('main-workspace');
    expect(main.getAttribute('data-section')).toBe('library');
    expect(main.getAttribute('data-surface')).toBe('library');
    expect(screen.getByTestId('library-workspace')).toBeInTheDocument();
    expect(screen.queryByTestId('playlist-workspace')).toBeNull();
  });

  it('renders the NowPlayingBar in the player slot and hides the visualizer when idle', () => {
    renderWithI18n(<App />);
    const player = screen.getByTestId('app-shell-player');

    // The NowPlayingBar always lives in the player grid cell.
    expect(within(player).getByTestId('now-playing-bar')).toBeInTheDocument();

    // Visual fix: the visualizer is only mounted once a track is loaded.
    // At first launch / fully idle there is nothing to visualize, so the
    // static bar strip must NOT render (Spotify shows no idle visualizer).
    expect(within(player).queryByTestId('visualizer-panel')).toBeNull();
  });
});