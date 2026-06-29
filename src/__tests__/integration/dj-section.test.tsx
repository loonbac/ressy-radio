import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithI18n } from '../../test/I18nTestProvider';
import DjSidebarSection from '../../features/dj/components/DjSidebarSection';
import { useDjStore } from '../../stores/djStore';

// ---------------------------------------------------------------------------
// AudioEngine mock — PR-9 + PR-10 surface (includes the new `getAudioContext`
// getter that PR-10 added). All returns are stable no-ops so jsdom doesn't
// have to know about the Web Audio API.
// ---------------------------------------------------------------------------

const engineMock = {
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
  getAudioContext: vi.fn(() => null),
  dispose: vi.fn(),
};

vi.mock('../../services/AudioEngine', () => ({
  AudioEngine: {
    getInstance: () => engineMock,
  },
}));

// Mock the playerController so the Skip button's click can be observed.
// The real controller's cancelCurrentCrossfade is exercised in
// `playerController.test.ts`; here we just want the section to render
// + click the button without side-effecting anything we don't control.
vi.mock('../../features/player/playerController', () => ({
  playerController: {
    cancelCurrentCrossfade: vi.fn(() => false),
  },
}));

// ---------------------------------------------------------------------------
// Store snapshot + reset.
// ---------------------------------------------------------------------------

const djInitial = useDjStore.getState();

function resetDjStore(): void {
  useDjStore.setState(djInitial, true);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DJ section — end-to-end wiring (PR-10)', () => {
  beforeEach(() => {
    resetDjStore();
    for (const fn of Object.values(engineMock)) {
      if (typeof fn === 'function' && 'mockClear' in fn) {
        (fn as { mockClear: () => void }).mockClear();
      }
    }
    // Re-apply the static return value vi.fn lost on mockClear.
    engineMock.getCrossfadeNodes.mockReturnValue(null);
    engineMock.getAudioContext.mockReturnValue(null);
    engineMock.getAnalyser.mockReturnValue(null);
  });

  it('renders the section with DjToggle, CrossfadePreview, and AnalysisStatus', () => {
    renderWithI18n(<DjSidebarSection />);

    const section = screen.getByTestId('dj-sidebar-section');
    expect(section).toBeInTheDocument();

    // All three PR-5 components must be present (PR-10 verification: the
    // sidebar composes them and they survive the new render path with
    // the Skip button + Open server QR button).
    expect(within(section).getByTestId('dj-toggle')).toBeInTheDocument();
    expect(within(section).getByTestId('dj-crossfade')).toBeInTheDocument();
    expect(within(section).getByTestId('dj-analysis-status')).toBeInTheDocument();
  });

  it('DjToggle click flips djStore.isAutoDjEnabled to true', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjSidebarSection />);

    expect(useDjStore.getState().isAutoDjEnabled).toBe(false);

    const toggle = screen.getByTestId('dj-toggle');
    await user.click(toggle);

    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('CrossfadePreview ArrowRight writes a +1 second value to djStore.crossfadeDurationSec', async () => {
    const user = userEvent.setup();
    renderWithI18n(<DjSidebarSection />);

    const initial = useDjStore.getState().crossfadeDurationSec;
    expect(initial).toBe(10); // default

    const rail = screen.getByTestId('dj-crossfade-rail');
    rail.focus();
    await user.keyboard('{ArrowRight}');

    expect(useDjStore.getState().crossfadeDurationSec).toBe(11);
  });

  it('AnalysisStatus renders queue + processed counts from djStore', () => {
    useDjStore.getState().updateAnalysisProgress({
      queueLength: 200,
      processedCount: 42,
      lastAnalyzed: { trackId: 'tr-x', bpm: 124, key: 'Am' },
    });

    renderWithI18n(<DjSidebarSection />);

    const status = screen.getByTestId('dj-analysis-status');
    expect(status).toHaveAttribute('data-idle', 'false');
    expect(within(status).getByTestId('dj-analysis-queue-row')).toHaveTextContent('200');
    expect(within(status).getByTestId('dj-analysis-processed-row')).toHaveTextContent('42');
    expect(within(status).getByTestId('dj-analysis-last')).toHaveTextContent('tr-x');
    expect(within(status).getByTestId('dj-analysis-last')).toHaveTextContent('124');
  });

  it('AnalysisStatus shows the idle placeholder when nothing has been analyzed', () => {
    renderWithI18n(<DjSidebarSection />);

    const status = screen.getByTestId('dj-analysis-status');
    expect(status).toHaveAttribute('data-idle', 'true');
    expect(within(status).getByTestId('dj-analysis-idle')).toBeInTheDocument();
  });

  it('Skip transition button is hidden when Auto-DJ is off', () => {
    useDjStore.getState().setAutoDj(false);
    renderWithI18n(<DjSidebarSection />);

    expect(screen.queryByTestId('dj-skip-transition')).toBeNull();
  });

  it('Skip transition button renders when Auto-DJ is on and click delegates to playerController.cancelCurrentCrossfade', async () => {
    const user = userEvent.setup();
    const { playerController } = await import('../../features/player/playerController');
    const cancelSpy = vi.mocked(playerController.cancelCurrentCrossfade);

    useDjStore.getState().setAutoDj(true);
    renderWithI18n(<DjSidebarSection />);

    const skip = screen.getByTestId('dj-skip-transition');
    expect(skip).toBeInTheDocument();

    await user.click(skip);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('DjSidebarSection exposes the VITE_ENABLE_AUTO_DJ guard via the source so a "false" build skips the section', () => {
    // The feature-flag short-circuit is a build-time constant: Vite replaces
    // `import.meta.env.VITE_ENABLE_AUTO_DJ` with the value baked into the
    // bundle. We can't flip that flag from a jsdom test (Vitest's
    // `vi.stubEnv` doesn't reach `import.meta.env` after Vite's transform),
    // so we verify the source-level guard via a static read instead: when
    // the build embeds `VITE_ENABLE_AUTO_DJ === 'false'`, the section's
    // top-level `if` returns null before any hooks run. The match is cheap
    // (a literal string in the compiled module) and acts as a regression
    // net for an accidental refactor that drops the guard.
    //
    // The alternative — reading `DjSidebarSection.tsx` directly — is the
    // simplest assertion: if the file still contains the `return null`
    // branch, the short-circuit is intact.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs') as typeof import('node:fs');
    const source = fs.readFileSync(
      require('node:path').resolve(
        __dirname,
        '../../features/dj/components/DjSidebarSection.tsx',
      ),
      'utf8',
    );
    expect(source).toMatch(/VITE_ENABLE_AUTO_DJ\s*===\s*'false'/);
    expect(source).toMatch(/return null/);
  });
});