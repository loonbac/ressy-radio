import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TrackViewModel } from '../../../../types/ui';
import NowPlayingBar from '../NowPlayingBar';

/**
 * Build a minimal TrackViewModel-shaped object that satisfies
 * `exactOptionalPropertyTypes`. The artwork field is conditionally included
 * because TrackViewModel declares `artwork?: ArtworkRef` — assigning it to
 * `undefined` directly is rejected by the strict TS config.
 */
function makeTrack(overrides: Partial<TrackViewModel> = {}): TrackViewModel {
  const base: TrackViewModel = {
    id: 'track-1',
    title: 'Crystal Caverns',
    artists: ['Synthwave Engineer'],
    album: 'Neon Underground',
    durationSeconds: 240,
    fileRef: {
      kind: 'file',
      file: new File(['fake'], 'crystal-caverns.flac', { type: 'audio/flac' }),
      relativePath: 'crystal-caverns.flac',
      size: 4_000_000,
      lastModified: 1_700_000_000_000,
    },
  };
  return { ...base, ...overrides };
}

/**
 * Build a full set of stubbed callbacks. Each test only checks the ones it
 * cares about; the rest are silent no-ops that satisfy the prop contract.
 */
function makeCallbacks() {
  return {
    onPlayPause: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onSeek: vi.fn(),
    onVolumeChange: vi.fn(),
    onMuteToggle: vi.fn(),
    onRepeatChange: vi.fn(),
    onShuffleToggle: vi.fn(),
    onCrossfadeChange: vi.fn(),
    onPlaybackRateChange: vi.fn(),
    onToggleQueue: vi.fn(),
  };
}

describe('NowPlayingBar', () => {
  it('renders track info (title, artist, artwork) when a track is loaded', () => {
    const track = makeTrack({
      artwork: {
        objectUrl: 'blob:mock/artwork',
        width: 48,
        height: 48,
        source: 'embedded',
      },
    });

    renderWithI18n(
      <NowPlayingBar
        track={track}
        playbackState="playing"
        positionSeconds={42}
        durationSeconds={240}
        volume={0.7}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...makeCallbacks()}
      />,
    );

    const title = screen.getByTestId('now-playing-title');
    const artist = screen.getByTestId('now-playing-artist');

    expect(title).toHaveTextContent('Crystal Caverns');
    expect(artist).toHaveTextContent('Synthwave Engineer');

    // The artwork should render as an <img> because we supplied an ArtworkRef.
    const info = screen.getByTestId('now-playing-track-info');
    const img = info.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('blob:mock/artwork');
  });

  it('renders the idle state when no track is loaded', () => {
    renderWithI18n(
      <NowPlayingBar
        playbackState="idle"
        positionSeconds={0}
        durationSeconds={0}
        volume={0.5}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...makeCallbacks()}
      />,
    );

    const idle = screen.getByTestId('now-playing-idle');
    expect(idle).toHaveTextContent('No track selected');

    // The track title/artist should NOT be present when no track is loaded.
    expect(screen.queryByTestId('now-playing-title')).toBeNull();
    expect(screen.queryByTestId('now-playing-artist')).toBeNull();
  });

  it('shows the compatibility message instead of controls when compatibilityMessage is set', () => {
    renderWithI18n(
      <NowPlayingBar
        track={makeTrack()}
        playbackState="unsupported"
        positionSeconds={0}
        durationSeconds={240}
        volume={0.5}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        compatibilityMessage="FLAC playback is not supported in this browser."
        {...makeCallbacks()}
      />,
    );

    const message = screen.getByTestId('now-playing-compatibility');
    expect(message).toHaveTextContent('FLAC playback is not supported in this browser.');

    // The transport controls should NOT render in the center section when
    // a compatibility message is set (the message replaces them).
    expect(screen.queryByTestId('transport-controls')).toBeNull();
  });

  it('shows the transport controls (disabled) and no duplicated idle text when no track is loaded', () => {
    // When no track is loaded, the center column renders the transport +
    // seek like a real player (Spotify shows a greyed play button even with
    // nothing loaded), with the buttons DISABLED. It must NOT show a centered
    // "no track" hint — the left section already shows that, so a centered
    // copy read as a duplicated message.
    renderWithI18n(
      <NowPlayingBar
        playbackState="idle"
        positionSeconds={0}
        durationSeconds={0}
        volume={0.5}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...makeCallbacks()}
      />,
    );

    // No duplicated centered idle hint.
    expect(screen.queryByTestId('now-playing-idle-hint')).toBeNull();
    // Center column renders the transport controls, but disabled.
    expect(screen.getByTestId('play-pause-button')).toBeDisabled();
    expect(screen.getByTestId('previous-button')).toBeDisabled();
    expect(screen.getByTestId('next-button')).toBeDisabled();
    // Volume control stays interactive (no PlaybackRateControl — that was
    // removed when the right column was rebalanced).
    expect(screen.queryByTestId('volume-control')).not.toBeNull();
    expect(screen.queryByTestId('playback-rate-control')).toBeNull();
  });

  it('shows the correct position in the SeekBar', () => {
    renderWithI18n(
      <NowPlayingBar
        track={makeTrack()}
        playbackState="playing"
        positionSeconds={65}
        durationSeconds={240}
        volume={0.5}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...makeCallbacks()}
      />,
    );

    expect(screen.getByTestId('seek-bar-position')).toHaveTextContent('1:05');
    expect(screen.getByTestId('seek-bar-duration')).toHaveTextContent('4:00');
  });

  it('renders the volume control', () => {
    renderWithI18n(
      <NowPlayingBar
        track={makeTrack()}
        playbackState="playing"
        positionSeconds={0}
        durationSeconds={240}
        volume={0.7}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...makeCallbacks()}
      />,
    );

    expect(screen.getByTestId('volume-control')).toBeInTheDocument();
    expect(screen.getByTestId('volume-mute-button')).toBeInTheDocument();
    expect(screen.getByTestId('volume-rail')).toBeInTheDocument();
    expect(screen.getByTestId('volume-value')).toHaveTextContent('70%');
  });

  it('renders the queue toggle button and fires onToggleQueue when clicked', async () => {
    const callbacks = makeCallbacks();
    const user = userEvent.setup();

    renderWithI18n(
      <NowPlayingBar
        track={makeTrack()}
        playbackState="paused"
        positionSeconds={0}
        durationSeconds={240}
        volume={0.5}
        muted={false}
        repeatMode="off"
        shuffleEnabled={false}
        crossfadeSeconds={0}
        {...callbacks}
      />,
    );

    const queueButton = screen.getByTestId('queue-toggle-button');
    expect(queueButton).toBeInTheDocument();
    expect(queueButton).toHaveAttribute('aria-label', 'Toggle queue');

    await user.click(queueButton);
    expect(callbacks.onToggleQueue).toHaveBeenCalledTimes(1);
  });
});
