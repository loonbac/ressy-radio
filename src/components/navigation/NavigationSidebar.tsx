import type { KeyboardEvent, ReactNode } from 'react';
import type { AppSection, PlaylistSummary, ScanState } from '../../types/ui';
import { useT } from '../../i18n/I18nProvider';
import Button from '../common/Button';
import Icon from '../common/Icon';
import type { IconName } from '../common/Icon';
import LanguageSelector from '../common/LanguageSelector';
import SourcePicker from '../../features/library/components/SourcePicker';
import styles from './NavigationSidebar.module.css';

/**
 * NavigationSidebar — left rail that drives the app's top-level navigation.
 *
 * Three sections stacked vertically:
 *
 *   1. **Top-level nav items** — Library / Artists / Albums / Playlists.
 *      The active section gets a cyan left-border + cyan text + faint cyan
 *      background tint, mirroring the selection treatment used by
 *      `TrackTable` and `PlaylistList`.
 *   2. **Playlists list** — a compact sidebar list of `PlaylistSummary`s.
 *      Clicking a playlist fires `onSelectPlaylist(id)`; the parent may also
 *      switch to the playlists section via `onNavigate('playlists')` so the
 *      active-section indicator updates.
 *   3. **Footer (source picker + new-playlist button)** — the library
 *      source label, the "Select Source / Rescan" affordance from
 *      `SourcePicker` (which also surfaces an inline scan-status pill),
 *      and a "New Playlist" CTA.
 *
 * The sidebar is **fully controlled** — every datum and every action is a
 * prop. No store access, no local state. The LOON dark/taupe/cyan palette
 * and the `--shell-sidebar-width: 16rem` width come from
 * `src/styles/tokens.css` / `src/styles/layout.css`.
 */
export interface NavigationSidebarProps {
  /** The currently active AppSection — drives the cyan highlight. */
  activeSection: AppSection;
  /** List of playlists to display in the sidebar. */
  playlists: PlaylistSummary[];
  /** Current scan status; drives the inline status pill + footer state. */
  scanStatus: ScanState;
  /** Display label for the active library source (e.g. "My FLAC Library"). */
  sourceLabel?: string;
  /** Fired when the user activates a top-level navigation item. */
  onNavigate: (section: AppSection) => void;
  /** Fired when the user clicks a playlist in the sidebar list. */
  onSelectPlaylist: (playlistId: string) => void;
  /** Fired when the user clicks the "New Playlist" CTA. */
  onCreatePlaylist: () => void;
  /** Fired when the user wants to pick a library source folder. */
  onSelectSource: () => void;
  /** Fired when the user wants to rescan the active source. */
  onRescan: () => void;
  /**
   * Optional Auto-DJ section rendered between the playlist list and the
   * footer. Composed by the parent (`App`) — typically a `<DjSidebarSection />`
   * that owns its own modal. When `undefined`, the sidebar renders unchanged
   * (preserves pre-PR-5 builds).
   */
  djSection?: ReactNode;
}

/**
 * Top-level navigation entries surfaced in the sidebar. Order is fixed
 * (Library → Artists → Albums → Playlists) to match the LOON web reference.
 *
 * `iconName` is an `IconName` from the unified `<Icon />` component; the
 * sidebar renders an inline SVG glyph rather than a font-bound emoji so the
 * icon inherits the LOON palette via CSS `color`.
 *
 * Labels are resolved from the i18n table at render time so the sidebar stays
 * in sync with the active locale.
 */
const NAV_SECTION_KEYS: ReadonlyArray<AppSection> = ['library', 'artists', 'albums', 'playlists'];
const NAV_ICON_KEYS: Record<AppSection, IconName> = {
  library: 'library',
  artists: 'artist',
  albums: 'album',
  tracks: 'library',
  search: 'library',
  playlists: 'playlist',
};

/** Map an `AppSection` to the matching `Translations.nav` key. Falls back to
 *  `t.nav.library` for sections the sidebar doesn't render (`tracks`, `search`)
 *  so the typing stays narrow. */
function navLabel(
  t: ReturnType<typeof useT>,
  section: AppSection,
): string {
  switch (section) {
    case 'library':
      return t.nav.library;
    case 'artists':
      return t.nav.artists;
    case 'albums':
      return t.nav.albums;
    case 'playlists':
      return t.nav.playlists;
    case 'tracks':
    case 'search':
    default:
      return t.nav.library;
  }
}

function NavigationSidebar({
  activeSection,
  playlists,
  scanStatus,
  sourceLabel,
  onNavigate,
  onSelectPlaylist,
  onCreatePlaylist,
  onSelectSource,
  onRescan,
  djSection,
}: NavigationSidebarProps) {
  const t = useT();

  const navItems = NAV_SECTION_KEYS.map((section) => ({
    section,
    iconName: NAV_ICON_KEYS[section],
    label: navLabel(t, section),
  }));

  return (
    <aside
      className={styles.sidebar}
      data-testid="navigation-sidebar"
      aria-label={t.navAria.navigation}
    >
      <header className={styles.sidebarHeader} data-testid="navigation-sidebar-header">
        <span className={styles.sidebarBrand}>{t.app.brand}</span>
        <span className={styles.sidebarSubtitle}>{t.app.subtitle}</span>
      </header>

      <nav className={styles.navList} data-testid="navigation-sidebar-nav" aria-label={t.navAria.sections}>
        {navItems.map((item) => (
          <NavItem
            key={item.section}
            section={item.section}
            iconName={item.iconName}
            label={item.label}
            isActive={activeSection === item.section}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <section className={styles.navSection} data-testid="navigation-sidebar-playlists-section">
        <div className={styles.navSectionHeader}>
          <span>{t.nav.playlists}</span>
          <span
            className={styles.navSectionHeaderCount}
            data-testid="navigation-sidebar-playlist-count"
          >
            {t.scan.playlistsCount(playlists.length)}
          </span>
        </div>
        {playlists.length === 0 ? (
          <div className={styles.playlistListEmpty} data-testid="navigation-sidebar-playlist-empty">
            {t.scan.noPlaylistsYet}
          </div>
        ) : (
          <div className={styles.playlistList} data-testid="navigation-sidebar-playlist-list">
            {playlists.map((playlist) => (
              <PlaylistRow
                key={playlist.id}
                playlist={playlist}
                isActive={activeSection === 'playlists'}
                onSelect={onSelectPlaylist}
              />
            ))}
          </div>
        )}
      </section>

      {djSection !== undefined && djSection !== null ? (
        <div data-testid="navigation-sidebar-dj-section">{djSection}</div>
      ) : null}

      <div className={styles.sidebarFooter} data-testid="navigation-sidebar-footer">
        <Button
          variant="primary"
          {...(styles.newPlaylistButton !== undefined
            ? { className: styles.newPlaylistButton }
            : {})}
          onClick={onCreatePlaylist}
          data-testid="navigation-sidebar-new-playlist"
        >
          {t.scan.newPlaylist}
        </Button>

        <SourcePicker
          {...(sourceLabel !== undefined ? { sourceLabel } : {})}
          scanStatus={scanStatus}
          onSelectSource={onSelectSource}
          onRescan={onRescan}
        />

        {/* Language selector — sits below the SourcePicker so the user can
            switch locales without leaving the navigation rail. The component
            reads/writes the locale via the I18nProvider context. */}
        <LanguageSelector />

        {/* Scan status badge: the SourcePicker already renders its own inline
            status pill (SourcePicker.status pill, surfaced via the
            `source-picker-status` testid), so the sidebar footer no longer
            duplicates the indicator. Keeping a redundant "Idle" pill at the
            bottom of the sidebar made the footer look detached from the
            SourcePicker it was describing. */}
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ *
 * Nav item (private)                                                  *
 * ------------------------------------------------------------------ */

interface NavItemProps {
  section: AppSection;
  iconName: IconName;
  label: string;
  isActive: boolean;
  onNavigate: (section: AppSection) => void;
}

function NavItem({ section, iconName, label, isActive, onNavigate }: NavItemProps) {
  function handleClick(): void {
    onNavigate(section);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onNavigate(section);
    }
  }

  const itemClass = [styles.navItem, isActive ? styles.navItemActive : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={itemClass}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      aria-current={isActive ? 'page' : undefined}
      data-testid="navigation-sidebar-item"
      data-section={section}
      data-active={isActive ? 'true' : 'false'}
    >
      <span className={styles.navItemIcon} aria-hidden="true">
        <Icon name={iconName} size={16} />
      </span>
      <span className={styles.navItemLabel}>{label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Playlist row (private)                                              *
 * ------------------------------------------------------------------ */

interface PlaylistRowProps {
  playlist: PlaylistSummary;
  isActive: boolean;
  onSelect: (playlistId: string) => void;
}

function PlaylistRow({ playlist, isActive, onSelect }: PlaylistRowProps) {
  const t = useT();

  function handleClick(): void {
    onSelect(playlist.id);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(playlist.id);
    }
  }

  const rowClass = [styles.playlistItem, isActive ? styles.playlistItemActive : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      role="button"
      tabIndex={0}
      className={rowClass}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      aria-pressed={isActive}
      aria-label={t.playlist.openAria(playlist.name)}
      data-testid="navigation-sidebar-playlist-row"
      data-playlist-id={playlist.id}
      data-active={isActive ? 'true' : 'false'}
    >
      <span className={styles.playlistItemName} title={playlist.name}>
        {playlist.name}
      </span>
      <span className={styles.playlistItemCount}>{t.playlist.trackCount(playlist.trackCount)}</span>
    </div>
  );
}

export default NavigationSidebar;
