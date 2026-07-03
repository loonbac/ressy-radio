import { useCallback } from 'react';
import type { PlaybackState, RepeatMode } from '../../../types/ui';
import { useT } from '../../../i18n/I18nProvider';
import Icon from '../../../components/common/Icon';
import type { IconName } from '../../../components/common/Icon';
import styles from './player.module.css';

/**
 * TransportControls — the row of buttons under any NowPlayingBar.
 *
 * Layout: Shuffle | Previous | Play/Pause | Next | Repeat.
 *
 * Behavior:
 * - Play/Pause shows `<Icon name="play" />` when the player is not actively
 *   playing (idle, loading, buffering, paused, ended, error, unsupported) and
 *   `<Icon name="pause" />` when the player is in the `playing` state.
 * - Repeat cycles off → all → one on each click, with a distinct icon per
 *   mode (`<Icon name="repeat-all" />` for off/all and
 *   `<Icon name="repeat-one" />` for one; the `off` state is dimmed via the
 *   active CSS class instead of swapping icons).
 * - Shuffle toggles via `onShuffleToggle`; the button is highlighted when
 *   `shuffleEnabled` is true.
 * - When `disabled` is true (no track loaded OR browser does not support
 *   FLAC/Web Audio) every button is grayed out and clicks are ignored.
 *
 * Disabled-but-active nuance: the design says all buttons are disabled
 * when `disabled=true`. The active/playing highlight is still rendered on
 * Play/Pause when `playbackState === 'playing'` so the user has visual
 * feedback about the current state even though interaction is blocked.
 */
export interface TransportControlsProps {
  playbackState: PlaybackState;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onRepeatChange: (mode: RepeatMode) => void;
  onShuffleToggle: () => void;
  /** Disables every button (compatibility unsupported / no track loaded). */
  disabled?: boolean;
}

const REPEAT_ORDER: ReadonlyArray<RepeatMode> = ['off', 'all', 'one'];

function nextRepeat(current: RepeatMode): RepeatMode {
  const idx = REPEAT_ORDER.indexOf(current);
  // Defensive: unknown mode falls back to 'off' → 'all'.
  const nextIdx = idx < 0 ? 1 : (idx + 1) % REPEAT_ORDER.length;
  return REPEAT_ORDER[nextIdx]!;
}

function repeatLabel(mode: RepeatMode, t: ReturnType<typeof useT>): string {
  switch (mode) {
    case 'off':
      return t.player.repeatOff;
    case 'all':
      return t.player.repeatAll;
    case 'one':
      return t.player.repeatOne;
  }
}

function repeatIcon(mode: RepeatMode): IconName {
  switch (mode) {
    case 'off':
      return 'repeat-all'; // dimmed via class when off
    case 'all':
      return 'repeat-all';
    case 'one':
      return 'repeat-one';
  }
}

function playPauseLabel(state: PlaybackState, t: ReturnType<typeof useT>): string {
  return state === 'playing' ? t.player.pause : t.player.play;
}

function playPauseIcon(state: PlaybackState): IconName {
  return state === 'playing' ? 'pause' : 'play';
}

function isPlaying(state: PlaybackState): boolean {
  return state === 'playing';
}

function TransportControls({
  playbackState,
  repeatMode,
  shuffleEnabled,
  onPlayPause,
  onPrevious,
  onNext,
  onRepeatChange,
  onShuffleToggle,
  disabled = false,
}: TransportControlsProps) {
  const t = useT();

  const handleRepeatClick = useCallback(() => {
    if (disabled) return;
    onRepeatChange(nextRepeat(repeatMode));
  }, [disabled, onRepeatChange, repeatMode]);

  const guard = useCallback(
    (handler: () => void) => () => {
      if (disabled) return;
      handler();
    },
    [disabled],
  );

  const playing = isPlaying(playbackState);
  const repeatActive = repeatMode !== 'off';
  const repeatIconClass = `${styles.transportBtn} ${repeatActive ? styles.transportBtnActive : ''}`;

  const playPauseBtnClass = [
    styles.transportBtn,
    styles.transportBtnPrimary,
    playing ? styles.transportBtnPlaying : '',
  ]
    .filter(Boolean)
    .join(' ');

  const ppLabel = playPauseLabel(playbackState, t);
  const rLabel = repeatLabel(repeatMode, t);

  return (
    <div className={styles.transportGroup} role="group" aria-label={t.player.transportControls} data-testid="transport-controls">
      <button
        type="button"
        className={`${styles.transportBtn} ${shuffleEnabled ? styles.transportBtnActive : ''}`}
        onClick={guard(onShuffleToggle)}
        disabled={disabled}
        aria-label={shuffleEnabled ? t.player.shuffleOn : t.player.shuffleOff}
        aria-pressed={shuffleEnabled}
        title={t.player.shuffle}
        data-testid="shuffle-button"
      >
        <Icon name="shuffle" size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={styles.transportBtn}
        onClick={guard(onPrevious)}
        disabled={disabled}
        aria-label={t.player.previous}
        title={t.player.previous}
        data-testid="previous-button"
      >
        <Icon name="previous" size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={playPauseBtnClass}
        onClick={guard(onPlayPause)}
        disabled={disabled}
        aria-label={ppLabel}
        title={ppLabel}
        data-testid="play-pause-button"
      >
        <Icon name={playPauseIcon(playbackState)} size={18} aria-hidden />
      </button>
      <button
        type="button"
        className={styles.transportBtn}
        onClick={guard(onNext)}
        disabled={disabled}
        aria-label={t.player.next}
        title={t.player.next}
        data-testid="next-button"
      >
        <Icon name="next" size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={repeatIconClass}
        onClick={handleRepeatClick}
        disabled={disabled}
        aria-label={rLabel}
        title={rLabel}
        data-testid="repeat-button"
        data-repeat-mode={repeatMode}
      >
        <Icon name={repeatIcon(repeatMode)} size={16} aria-hidden />
      </button>
    </div>
  );
}

export default TransportControls;
