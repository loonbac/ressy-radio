import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { AppSection, PlaylistSummary } from '../../types/ui';
import { useT } from '../../i18n/I18nProvider';
import Button from '../common/Button';
import Icon from '../common/Icon';
import type { IconName } from '../common/Icon';
import SettingsPanel from '../../features/settings/SettingsPanel';
import appCharacter from '../../assets/app-character.png';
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
  /** Fired when the user activates a top-level navigation item. */
  onNavigate: (section: AppSection) => void;
  /** Fired when the user clicks a playlist in the sidebar list. */
  onSelectPlaylist: (playlistId: string) => void;
  /** Fired when the user clicks the "New Playlist" CTA. */
  onCreatePlaylist: () => void;
  /** Current UI theme. When provided (with `onToggleTheme`), a theme toggle
   *  button is shown next to the settings gear. */
  theme?: 'light' | 'dark';
  /** Fired when the user clicks the theme toggle. */
  onToggleTheme?: () => void;
  /** Seconds per full rotation for the BPM-synced logo spin; `undefined`
   *  keeps the logo still (not playing / no BPM). */
  logoSpinSeconds?: number | undefined;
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
const NAV_SECTION_KEYS: ReadonlyArray<AppSection> = [
  'library',
  'artists',
  'albums',
  'playlists',
  'uploads',
];
const NAV_ICON_KEYS: Record<AppSection, IconName> = {
  library: 'library',
  artists: 'artist',
  albums: 'album',
  tracks: 'library',
  search: 'library',
  playlists: 'playlist',
  uploads: 'upload',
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
    case 'uploads':
      return t.nav.uploads;
    case 'tracks':
    case 'search':
    default:
      return t.nav.library;
  }
}

function NavigationSidebar({
  activeSection,
  playlists,
  onNavigate,
  onSelectPlaylist,
  onCreatePlaylist,
  theme,
  onToggleTheme,
  logoSpinSeconds,
}: NavigationSidebarProps) {
  const t = useT();
  const [settingsOpen, setSettingsOpen] = useState(false);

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
        <div className={styles.sidebarBrandRow} data-tauri-drag-region>
          <img
            src={appCharacter}
            alt=""
            className={[styles.sidebarLogo, logoSpinSeconds !== undefined ? styles.sidebarLogoSpinning : '']
              .filter(Boolean)
              .join(' ')}
            style={logoSpinSeconds !== undefined ? { animationDuration: `${logoSpinSeconds}s` } : undefined}
            data-tauri-drag-region
          />
          <div className={styles.sidebarBrandGroup} data-tauri-drag-region>
            <span className={styles.sidebarBrand} data-tauri-drag-region>
              {t.app.brand}
            </span>
            <span className={styles.sidebarSubtitle} data-tauri-drag-region>
              {t.app.subtitle}
            </span>
          </div>
        </div>
        {onToggleTheme ? (
          <div className={styles.sidebarHeaderActions}>
            <button
              type="button"
              className={styles.settingsButton}
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? t.theme.switchToLight : t.theme.switchToDark}
              title={theme === 'dark' ? t.theme.switchToLight : t.theme.switchToDark}
              data-testid="navigation-sidebar-theme-toggle"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} aria-hidden />
            </button>
          </div>
        ) : null}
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

      <div className={styles.sidebarFooter} data-testid="navigation-sidebar-footer">
        <Button
          variant="ghost"
          {...(styles.newPlaylistButton !== undefined
            ? { className: styles.newPlaylistButton }
            : {})}
          onClick={onCreatePlaylist}
          data-testid="navigation-sidebar-new-playlist"
        >
          {t.scan.newPlaylist}
        </Button>

        <div className={styles.footerDivider} aria-hidden="true" />

        <button
          type="button"
          className={styles.settingsFooterButton}
          onClick={() => setSettingsOpen(true)}
          aria-label={t.settings.open}
          title={t.settings.open}
          data-testid="navigation-sidebar-settings-button"
        >
          <Icon name="settings" size={16} aria-hidden />
          <span>{t.settings.open}</span>
        </button>
      </div>

      {settingsOpen ? <SettingsPanel onClose={() => setSettingsOpen(false)} /> : null}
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
