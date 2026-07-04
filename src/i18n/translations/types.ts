/**
 * `Translations` — the full shape of user-facing strings shipped by the app.
 *
 * Every locale module (`en.ts`, `es.ts`) MUST export a `Translations`-typed
 * object that satisfies every key. Because the type is referenced via
 * `Record<Locale, Translations>` in `I18nProvider.tsx`, a missing key in either
 * module is a TypeScript compile error — the i18n layer is exhaustive by
 * construction.
 *
 * Naming convention:
 * - namespaces are short nouns matching the surface they describe.
 * - non-trivial plurals or interpolations are exposed as functions returning
 *   a string (e.g. `playlist.trackCount`, `scan.scanningProgress`) so each
 *   locale controls how the count is rendered.
 */
export interface Translations {
  app: { brand: string; subtitle: string };
  /** Document title: rendered as `${app.brand} — ${app.subtitle}`. */
  documentTitle: (brand: string, subtitle: string) => string;
  nav: { library: string; artists: string; albums: string; playlists: string; uploads: string };
  navAria: { sections: string; navigation: string };
  scan: {
    idle: string;
    selecting: string;
    scanning: string;
    complete: string;
    empty: string;
    error: string;
    librarySource: string;
    noFolderSelected: string;
    selectSource: string;
    rescan: string;
    rescanAria: string;
    selectSourceAria: string;
    newPlaylist: string;
    noPlaylistsYet: string;
    /** Sidebar playlist-count badge — bare number, kept for future pluralization. */
    playlistsCount: (n: number) => string;
    /** Live scan-progress label: `${parsed} / ${discovered} tracks parsed`. */
    scanProgress: (discovered: number, parsed: number) => string;
    /** Mid-scan message when no files have been discovered yet. */
    scanningFolder: string;
    /** Mid-scan message: `${parsed} files scanned`. Plural-aware. */
    scannedCount: (n: number) => string;
    /** Live scan-progress: `Scanning — discovered X, parsed Y…`. */
    scanningLive: (discovered: number, parsed: number) => string;
    /** Status pill shown while a folder picker is open. */
    choosingFolder: string;
    /** Status pill shown after a successful scan completes. */
    scanComplete: string;
    /** Status pill shown when a source contains zero .flac files. */
    noFlacFiles: string;
    /** Status pill shown when the scan pipeline errored. */
    scanFailed: string;
  };
  /** Library surface — section titles, search bar, filter bar, error states. */
  library: {
    playAllShuffle: string;
    sectionTitle: {
      library: string;
      artists: string;
      albums: string;
      tracks: string;
      search: string;
      playlists: string;
    };
    search: {
      placeholder: string;
      ariaLabel: string;
      clearAria: string;
    };
    filter: {
      title: string;
      clear: string;
      empty: string;
      fieldGenre: string;
      fieldArtist: string;
      fieldAlbum: string;
      fieldYear: string;
      /** Placeholder shown inside the Genre text filter input. */
      genrePlaceholder: string;
      /** Placeholder shown inside the Artist text filter input. */
      artistPlaceholder: string;
      /** Placeholder shown inside the Album text filter input. */
      albumPlaceholder: string;
      /** Placeholder shown inside the year-range "from" input. */
      yearFromPlaceholder: string;
      /** Placeholder shown inside the year-range "to" input. */
      yearToPlaceholder: string;
      /** Aria label for the year-range "from" input. */
      yearFromAria: string;
      /** Aria label for the year-range "to" input. */
      yearToAria: string;
      removeAria: (label: string) => string;
    };
    empty: {
      folderEmptyTitle: string;
      folderEmptyHint: string;
      selectingTitle: string;
      selectingHint: string;
      idleTitle: string;
      idleHint: string;
      playlistsPlaceholderTitle: string;
      playlistsPlaceholderHint: string;
    };
    error: {
      fallback: string;
      retryAction: string;
    };
  };
  empty: {
    title: string;
    hint: string;
    action: string;
    noResults: string;
    noTracks: string;
    pickPlaylist: string;
    pickPlaylistHint: string;
    noArtists: string;
    noAlbums: string;
    artistsHint: string;
    albumsHint: string;
  };
  player: {
    noTrackSelected: string;
    previous: string;
    next: string;
    play: string;
    pause: string;
    shuffle: string;
    shuffleOn: string;
    shuffleOff: string;
    repeatOff: string;
    repeatAll: string;
    repeatOne: string;
    mute: string;
    unmute: string;
    volumeMute: string;
    volumeLow: string;
    volumeMedium: string;
    volumeHigh: string;
    crossfade: string;
    crossfadeOff: string;
    playbackRate: string;
    seek: string;
    transportControls: string;
    queue: string;
    queueToggle: string;
    queueToggleTitle: string;
    /** Aria / title for the loudness-normalizer toggle button. */
    normalizeToggle: string;
    /** Aria / title for the loudness-normalizer toggle button when active. */
    normalizeToggleOn: string;
    regionAria: string;
    compatibilityFlac: string;
    compatibilityWebAudio: string;
    compatibilityDirectory: string;
  };
  queue: {
    title: string;
    clear: string;
    clearAria: string;
    closeAria: string;
    closeTitle: string;
    empty: string;
    emptyHint: string;
    upcoming: string;
    history: string;
    fromPlaylist: string;
    fromLibrary: string;
    fromManual: string;
    /** Header status label when shuffle is enabled. */
    shuffleOn: string;
    /** Header status label when shuffle is disabled. */
    shuffleOff: string;
    /** First-launch tip banner copy (PR-13 UI polish). */
    tipTitle: string;
    tipBody: string;
    /** Aria label for the queue tip dismiss button. */
    tipDismissAria: string;
    /** Aria label for a queue row's "play" action. */
    rowPlayAria: (title: string, artist: string) => string;
    /** Aria label for a queue row's remove button. */
    rowRemoveAria: (title: string) => string;
    /** Aria label for a queue row's move-up button. */
    rowMoveUpAria: (title: string) => string;
    /** Aria label for a queue row's move-down button. */
    rowMoveDownAria: (title: string) => string;
  };
  playlist: {
    createPlaceholder: string;
    rename: string;
    renameCancel: string;
    delete: string;
    deleteConfirm: string;
    deleteCancel: string;
    play: string;
    empty: string;
    emptyHint: string;
    createTitle: string;
    createInputPlaceholder: string;
    createButton: string;
    openAria: (name: string) => string;
    /** Pluralization for the playlist track-count badge. */
    trackCount: (n: number) => string;
    /** Bare N track + total duration: `2 tracks · 7:21`. */
    trackDurationMeta: (trackLabel: string, duration: string) => string;
    /** Aria label for an editor row's remove button. */
    rowRemoveAria: (title: string) => string;
    /** Aria label for an editor row's move-up button. */
    rowMoveUpAria: (title: string) => string;
    /** Aria label for an editor row's move-down button. */
    rowMoveDownAria: (title: string) => string;
  };
  track: {
    unknownArtist: string;
    playAria: (title: string, artist: string) => string;
    queueAria: (title: string) => string;
    selectAlbumAria: (title: string, artist: string) => string;
    selectArtistAria: (name: string) => string;
    artworkAria: { artist: (name: string) => string; album: (title: string) => string };
  };
  grid: {
    artistCounts: (albums: number, tracks: number) => string;
    albumTrackCount: (n: number) => string;
  };
  status: {
    info: string;
    loading: string;
    empty: string;
    error: string;
    unsupported: string;
    success: string;
  };
  /** Onboarding copy for the library first-launch empty state. Three
   *  numbered steps + the hero subtitle. Step labels are short nouns;
   *  descriptions explain what happens at that step. */
  onboarding: {
    step1Label: string;
    step1Description: string;
    step2Label: string;
    step2Description: string;
    step3Label: string;
    step3Description: string;
  };
  shell: {
    aria: string;
  };
  visualizer: {
    aria: string;
  };
  language: {
    label: string;
    en: string;
    es: string;
  };
  /** Settings modal (gear button in the sidebar header). */
  theme: {
    /** Aria/title for the toggle when currently dark (click → light). */
    switchToLight: string;
    /** Aria/title for the toggle when currently light (click → dark). */
    switchToDark: string;
  };
  settings: {
    /** Section label above the accent-colour picker. */
    accentColor: string;
    /** Modal title. */
    title: string;
    /** Section label above the language selector. */
    language: string;
    /** Aria label for the gear button that opens settings. */
    open: string;
    /** Aria label for the close button. */
    dismiss: string;
    /** Section label above the account/session block. */
    account: string;
    /** Log-out button label. */
    logout: string;
    /** Section label above the mobile (Subsonic) credentials block. */
    mobileApps: string;
    /** Explainer shown during setup (not yet configured). */
    mobileAppsHint: string;
    /** Label for the server address row. */
    mobileServer: string;
    /** Username field label. */
    mobileUsername: string;
    /** Password field label. */
    mobilePassword: string;
    /** Save button. */
    mobileSave: string;
    /** Headline once credentials are stored. */
    mobileSavedTitle: string;
    /** Note under the saved state: password is encrypted, change any time. */
    mobileSavedNote: string;
    /** Success message right after saving. */
    mobileSaved: string;
    /** Success message right after a password change. */
    mobilePasswordChanged: string;
    /** Change-password button. */
    mobileChangePassword: string;
    /** New-password field label (change flow). */
    mobileNewPassword: string;
    /** Cancel button (change flow). */
    mobileCancel: string;
    /** Remove-access button. */
    mobileRemove: string;
    /** Confirm prompt before removing access. */
    mobileRemoveConfirm: string;
    /** Copy-to-clipboard button. */
    mobileCopy: string;
    /** Copy feedback. */
    mobileCopied: string;
    /** Show-password toggle aria label. */
    mobileShowPassword: string;
    /** Hide-password toggle aria label. */
    mobileHidePassword: string;
  };
  /** Track details modal — file metadata + server analysis. */
  details: {
    metadata: string;
    analysis: string;
    title: string;
    artist: string;
    album: string;
    albumArtist: string;
    year: string;
    trackNumber: string;
    genre: string;
    duration: string;
    format: string;
    bitrate: string;
    size: string;
    path: string;
    /** Badge shown when the server has analysed the track. */
    analyzed: string;
    /** Shown while the server hasn't analysed the track yet. */
    analyzing: string;
    bpm: string;
    key: string;
    /** Aria label for the per-row info button. */
    open: (title: string) => string;
  };
  /**
   * Auto-DJ UI surface. Keys map directly to the components under
   * `src/features/dj/` (DjToggle, CrossfadePreview, AnalysisStatus).
   * Interpolation placeholders are documented inline.
   */
  dj: {
    /** Section header in the navigation sidebar. */
    sectionTitle: string;
    toggle: {
      /** Static label rendered next to the toggle. */
      label: string;
      /** Aria label / state label when Auto-DJ is on. */
      on: string;
      /** Aria label / state label when Auto-DJ is off. */
      off: string;
    };
    crossfade: {
      /** Static label rendered next to the crossfade slider. */
      label: string;
      /** Live value, e.g. `10s`. Receives the seconds as a number. */
      value: (seconds: number) => string;
    };
    analysis: {
      /** Static label for the analysis status panel. */
      label: string;
      /** Queue length descriptor — receives the queue size. */
      queue: (n: number) => string;
      /** Processed count descriptor — receives the processed size. */
      processed: (n: number) => string;
      /** "Last analyzed" descriptor — receives track, bpm, key. */
      lastAnalyzed: (track: string, bpm: number, key: string) => string;
      /** Empty state copy when nothing has been analyzed yet. */
      idle: string;
    };
    /**
     * "Skip transition" button copy (PR-10). The button appears in the
     * `DjSidebarSection` only while Auto-DJ is enabled; clicking it
     * calls `playerController.cancelCurrentCrossfade()` to abort the
     * in-flight gain + EQ crossfade. The label is intentionally short
     * because the sidebar slot is narrow.
     */
    skipTransition: {
      /** Visible button label. */
      label: string;
      /** Aria label for the same button. */
      aria: string;
    };
  };
}
