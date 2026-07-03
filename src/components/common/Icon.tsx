import type { ReactNode } from 'react';
import styles from './common.module.css';

/**
 * Icon — unified inline-SVG icon set for the LOON aesthetic.
 *
 * Every glyph is stroke-based (no filled regions) and renders with
 * `stroke="currentColor"` + `fill="none"`, so the icon inherits whatever
 * color the surrounding text/button paints via the CSS `color` property.
 * That means the LOON palette (`--color-cyan`, `--color-beige`,
 * `--color-taupe`, etc.) lights up each glyph automatically — no per-icon
 * color overrides, no font dependency.
 *
 * The viewBox is `0 0 24 24` so all icons share the same metric and can be
 * swapped freely. `strokeWidth={1.75}` with `strokeLinecap/linejoin` set to
 * `round` mirrors the LOON Svelte reference and reads crisply at 16/20 px.
 *
 * Usage:
 * ```tsx
 * <Icon name="library" size={16} aria-hidden />
 * <Icon name="check" size={14} title="Success" />
 * ```
 */
export type IconName =
  | 'library'
  | 'artist'
  | 'album'
  | 'playlist'
  | 'shuffle'
  | 'previous'
  | 'play'
  | 'pause'
  | 'next'
  | 'repeat-all'
  | 'repeat-one'
  | 'volume-mute'
  | 'volume-low'
  | 'volume-medium'
  | 'volume-high'
  | 'queue'
  | 'music-note'
  | 'check'
  | 'plus'
  | 'x'
  | 'search'
  | 'folder'
  | 'rescan'
  | 'alert'
  | 'chevron-down'
  | 'chevron-up'
  | 'equalizer'
  | 'settings'
  | 'sun'
  | 'moon'
  | 'log-out'
  | 'info'
  | 'upload';

export interface IconProps {
  name: IconName;
  /** Pixel size for both width and height. Default: 16. */
  size?: number;
  className?: string;
  /** Defaults to `true` unless `title` is supplied. */
  'aria-hidden'?: boolean;
  /** When provided, the icon is announced as an `img` with this accessible name. */
  title?: string;
}

/* ------------------------------------------------------------------ *
 * Path source of truth — every icon name resolves to its <path>/<g>.
 * Keeping all geometry in one const makes audits trivial and lets future
 * icons be added by extending `IconName` + `ICON_PATHS` only.
 * ------------------------------------------------------------------ */

const ICON_PATHS: Record<IconName, ReactNode> = {
  // library — stacked horizontal lines + small note (queue/list-music vibe)
  library: (
    <>
      <path d="M3 6h13" />
      <path d="M3 12h13" />
      <path d="M3 18h9" />
      <circle cx="18" cy="18" r="2" />
      <path d="M20 18V8l4-1v8" />
    </>
  ),
  // artist — microphone outline
  artist: (
    <>
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
      <path d="M9 22h6" />
    </>
  ),
  // album — disc with center dot
  album: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="0.5" />
    </>
  ),
  // playlist — list with plus (list-plus)
  playlist: (
    <>
      <path d="M3 6h12" />
      <path d="M3 12h12" />
      <path d="M3 18h8" />
      <path d="M18 14v8" />
      <path d="M14 18h8" />
    </>
  ),
  // shuffle — two crossing arrows
  shuffle: (
    <>
      <path d="M16 3h5v5" />
      <path d="M4 20L21 3" />
      <path d="M21 16v5h-5" />
      <path d="M15 15l6 6" />
      <path d="M4 4l5 5" />
    </>
  ),
  // previous — triangle pointing left + vertical bar (skip-back)
  previous: (
    <>
      <path d="M19 20L9 12l10-8z" />
      <path d="M5 19V5" />
    </>
  ),
  // play — triangle pointing right (filled via fill to read as a solid play
  // glyph rather than an outline). The fill still inherits currentColor.
  play: (
    <path d="M6 4l14 8-14 8z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
  ),
  // pause — two vertical bars
  pause: (
    <>
      <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  // next — triangle pointing right + vertical bar (skip-forward)
  next: (
    <>
      <path d="M5 4l10 8-10 8z" />
      <path d="M19 5v14" />
    </>
  ),
  // repeat-all — two curved arrows forming a loop
  'repeat-all': (
    <>
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </>
  ),
  // repeat-one — same loop + a "1" indicator
  'repeat-one': (
    <>
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      <path d="M11 12h2v6" />
      <path d="M13 10l-2 2" />
    </>
  ),
  // volume-mute — speaker + X
  'volume-mute': (
    <>
      <path d="M11 5L6 9H2v6h4l5 4z" />
      <path d="M22 9l-6 6" />
      <path d="M16 9l6 6" />
    </>
  ),
  // volume-low — speaker + 1 wave
  'volume-low': (
    <>
      <path d="M11 5L6 9H2v6h4l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    </>
  ),
  // volume-medium — speaker + 2 waves
  'volume-medium': (
    <>
      <path d="M11 5L6 9H2v6h4l5 4z" />
      <path d="M15 9a4 4 0 0 1 0 6" />
      <path d="M17.5 6.5a7 7 0 0 1 0 11" />
    </>
  ),
  // volume-high — speaker + 3 waves
  'volume-high': (
    <>
      <path d="M11 5L6 9H2v6h4l5 4z" />
      <path d="M15 9a4 4 0 0 1 0 6" />
      <path d="M17.5 6.5a7 7 0 0 1 0 11" />
      <path d="M20 4a11 11 0 0 1 0 16" />
    </>
  ),
  // queue — 3 horizontal lines
  queue: (
    <>
      <path d="M3 6h18" />
      <path d="M3 12h18" />
      <path d="M3 18h12" />
    </>
  ),
  // music-note — eighth note (stem + flag + note head)
  'music-note': (
    <>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </>
  ),
  // check — checkmark
  check: <path d="M4 12l5 5L20 6" />,
  // plus — + glyph
  plus: (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  // x — close glyph
  x: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </>
  ),
  // search — circle + handle (magnifier)
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  // folder — folder outline
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  // rescan — refresh / circular arrows
  rescan: (
    <>
      <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
      <path d="M3 21v-5h5" />
    </>
  ),
  // alert — triangle with !
  alert: (
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5" />
      <circle cx="12" cy="18" r="0.5" fill="currentColor" stroke="none" />
    </>
  ),
  // chevron-down — V pointing down
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  // chevron-up — V pointing up
  'chevron-up': <path d="M18 15l-6-6-6 6" />,
  // equalizer — three vertical bars (visual cue for "loudness normalizer")
  equalizer: (
    <>
      <line x1="6" y1="4" x2="6" y2="20" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="18" y1="2" x2="18" y2="22" />
    </>
  ),
  // settings — gear (Feather-style) for the settings button
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),

  // sun — light-theme glyph (disc + 8 rays)
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </>
  ),

  // moon — dark-theme glyph (crescent)
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,

  // log-out — door/box with an arrow leaving (Feather-style)
  'log-out': (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </>
  ),

  // info — circled "i"
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <circle cx="12" cy="8" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),

  // upload — tray with an up-arrow (Feather-style)
  upload: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8l-5-5-5 5" />
      <path d="M12 3v13" />
    </>
  ),
};

function Icon({
  name,
  size = 16,
  className,
  'aria-hidden': ariaHidden,
  title,
}: IconProps) {
  const composed = [styles.icon, className].filter(Boolean).join(' ');
  const hidden = ariaHidden ?? title === undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={composed}
      role={title !== undefined ? 'img' : 'presentation'}
      aria-hidden={hidden}
      data-icon={name}
    >
      {title !== undefined ? <title>{title}</title> : null}
      {ICON_PATHS[name]}
    </svg>
  );
}

export default Icon;
