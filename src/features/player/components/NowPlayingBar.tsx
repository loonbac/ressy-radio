import type { TrackViewModel } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import ArtworkImage from '../../../components/common/ArtworkImage';
import Icon from '../../../components/common/Icon';
import TransportControls from './TransportControls';
import SeekBar from './SeekBar';
import VolumeControl from './VolumeControl';
import VisualizerPanel from './VisualizerPanel';
import styles from './player.module.css';

/**
 * NowPlayingBar — the persistent bottom bar of the player.
 *
 * Layout: three horizontal sections (CSS grid) inside a fixed bar that
 * spans the full width of the viewport.
 *
 *   | Track info (~30%) | Transport + Seek (~40%) | Volume / Rate / Queue (~30%) |
 *
 * The bar always renders all three sections so the user can see the player
 * affordance even when nothing is loaded. The left section swaps between the
 * "no track selected" idle placeholder and the actual track info; the center
 * section swaps between the transport controls + seekbar and a compatibility
 * message when the browser cannot play FLAC.
 *
 * Disabled-when-no-track semantics:
 * - Transport buttons are disabled (every callback short-circuits).
 * - SeekBar already clamps to `durationSeconds = 0` and renders as disabled.
 * - VolumeControl accepts a `disabled` prop and gate
 *   their pointer / keyboard handlers.
 *
 * Disabled-when-unsupported semantics (design §"Browser capability failures
 * must produce explicit UI states instead of silent failures"):
 * - The center section is replaced with a centered compatibility message.
 * - Transport is disabled (and the message carries the explanation).
 * - Volume/rate/queue controls remain interactive so the user can still
 *   adjust preferences while waiting for a compatible browser.
 */
export interface NowPlayingBarProps {
  track?: TrackViewModel;
  playbackState: import('../../../types/ui').PlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeatMode: import('../../../types/ui').RepeatMode;
  shuffleEnabled: boolean;
  crossfadeSeconds: number;
  compatibilityMessage?: string;
  /** Web Audio analyser for the artwork visualizer overlay. `null` until the
   *  engine initialises. */
  analyser?: AnalyserNode | null;
  /** Whether the user prefers reduced motion (forwarded to the visualizer). */
  reducedMotion?: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
  onRepeatChange: (mode: import('../../../types/ui').RepeatMode) => void;
  onShuffleToggle: () => void;
  onCrossfadeChange: (seconds: number) => void;
  onToggleQueue: () => void;
}

function NowPlayingBar({
  track,
  playbackState,
  positionSeconds,
  durationSeconds,
  volume,
  muted,
  repeatMode,
  shuffleEnabled,
  crossfadeSeconds: _crossfadeSeconds,
  compatibilityMessage,
  analyser = null,
  reducedMotion = false,
  onPlayPause,
  onPrevious,
  onNext,
  onSeek,
  onVolumeChange,
  onMuteToggle,
  onRepeatChange,
  onShuffleToggle,
  onCrossfadeChange: _onCrossfadeChange,
  onToggleQueue,
}: NowPlayingBarProps) {
  const t = useT();

  const isUnsupported = compatibilityMessage !== undefined && compatibilityMessage.length > 0;
  // Transport is disabled when there is no track OR the player is in an
  // explicit unsupported state. Volume/rate/queue stay interactive so the
  // user can configure preferences while no track is loaded.
  const transportDisabled = track === undefined || isUnsupported;
  // Volume stays interactive even with no track loaded — it's a global output
  // setting the user should be able to adjust anytime (e.g. on the welcome /
  // folder-selection screen). Only a truly unsupported audio stack disables it.
  const volumeRateDisabled = isUnsupported;

  return (
    <div
      className={styles.nowPlayingBar}
      role="region"
      aria-label={t.player.regionAria}
      data-testid="now-playing-bar"
    >
      {/* Full-width, semi-transparent audio visualizer spanning the entire
          bottom bar, behind the controls. Only mounted with a track loaded;
          it only animates while playing. Bars rise from the bottom edge. */}
      {track !== undefined ? (
        <div className={styles.nowPlayingVizBackdrop} aria-hidden="true">
          <VisualizerPanel
            analyser={analyser}
            playbackState={playbackState}
            reducedMotion={reducedMotion}
            barCount={56}
            maxBarHeightPx={70}
          />
        </div>
      ) : null}

      <div className={styles.nowPlayingTrackInfo} data-testid="now-playing-track-info">
        {track !== undefined ? (
          <>
            <ArtworkImage
              {...(track.artwork !== undefined ? { artwork: track.artwork } : {})}
              alt={track.title}
              size="thumb"
              {...(styles.nowPlayingArtwork !== undefined
                ? { className: styles.nowPlayingArtwork }
                : {})}
            />
            <div className={styles.nowPlayingTrackText}>
              <div
                className={styles.nowPlayingTitle}
                title={track.title}
                data-testid="now-playing-title"
              >
                {track.title}
              </div>
              <div
                className={styles.nowPlayingArtist}
                title={track.artists.join(', ')}
                data-testid="now-playing-artist"
              >
                {track.artists.join(', ')}
              </div>
            </div>
          </>
        ) : (
          <div
            className={styles.nowPlayingIdle}
            data-testid="now-playing-idle"
          >
            <Icon
              name="music-note"
              size={16}
              {...(styles.idleLabel !== undefined ? { className: styles.idleLabel } : {})}
              aria-hidden
            />
            <span className={styles.idleLabel}>{t.player.noTrackSelected}</span>
          </div>
        )}
      </div>

      <div className={styles.nowPlayingCenter} data-testid="now-playing-center">
        {isUnsupported ? (
          <div
            className={styles.nowPlayingCompatibility}
            role="status"
            data-testid="now-playing-compatibility"
          >
            <span className={styles.compatibilityLabel} aria-hidden="true">!</span>
            <span className={styles.compatibilityLabel}>{compatibilityMessage}</span>
          </div>
        ) : (
          // Always render the transport + seek in the center — like a real
          // player (Spotify shows the greyed play button even with nothing
          // loaded). When no track is loaded `transportDisabled` greys the
          // buttons and the SeekBar clamps to a 0-duration disabled rail.
          // (We used to show a centered "no track" hint here, but the left
          // section already says that, so it read as a duplicated message.)
          <>
            <div className={styles.nowPlayingControls}>
              <TransportControls
                playbackState={playbackState}
                repeatMode={repeatMode}
                shuffleEnabled={shuffleEnabled}
                onPlayPause={onPlayPause}
                onPrevious={onPrevious}
                onNext={onNext}
                onRepeatChange={onRepeatChange}
                onShuffleToggle={onShuffleToggle}
                disabled={transportDisabled}
              />
            </div>
            <div className={styles.nowPlayingSeek}>
              <SeekBar
                positionSeconds={positionSeconds}
                durationSeconds={durationSeconds}
                onSeek={onSeek}
              />
            </div>
          </>
        )}
      </div>

      <div className={styles.nowPlayingRight} data-testid="now-playing-right">
        <VolumeControl
          volume={volume}
          muted={muted}
          onVolumeChange={onVolumeChange}
          onMuteToggle={onMuteToggle}
          disabled={volumeRateDisabled}
        />
        <button
          type="button"
          className={styles.queueToggleButton}
          onClick={onToggleQueue}
          aria-label={t.player.queueToggle}
          title={t.player.queueToggleTitle}
          data-testid="queue-toggle-button"
        >
          <Icon name="queue" size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}

export default NowPlayingBar;
