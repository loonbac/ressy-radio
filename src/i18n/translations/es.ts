import type { Translations } from './types';

/**
 * Spanish (es) translations — the secondary locale for the app.
 *
 * Keys mirror `Translations` exactly. Any new key added to `types.ts` MUST be
 * filled in here (and in `en.ts`) or TypeScript will fail the build.
 *
 * Locale conventions:
 * - Dates/numbers stay as raw values; we only translate surrounding copy.
 * - The scan-progress label keeps the slash separator because Spanish reads
 *   "X / Y" the same way English does and the slash is more scannable than a
 *   localized "de / Y" word.
 * - Spanish uses the inverted exclamation/question mark for emphasis only
 *   inside titles; we keep the literal "Loon — Reproductor FLAC" style of the
 *   English default for consistency.
 */
export const es: Translations = {
  app: { brand: 'Loon', subtitle: 'Reproductor FLAC' },
  documentTitle: (brand, subtitle) => `${brand} — ${subtitle}`,
  nav: {
    library: 'Biblioteca',
    artists: 'Artistas',
    albums: 'Álbumes',
    playlists: 'Listas',
  },
  navAria: { sections: 'Secciones', navigation: 'Navegación' },
  scan: {
    idle: 'Inactivo',
    selecting: 'Seleccionando…',
    scanning: 'Escaneando…',
    complete: 'Completo',
    empty: 'Vacío',
    error: 'Error',
    librarySource: 'Fuente de Biblioteca',
    noFolderSelected: 'Sin carpeta seleccionada',
    selectSource: 'Seleccionar Carpeta',
    rescan: 'Re-escanear',
    rescanAria: 'Re-escanear fuente de biblioteca',
    selectSourceAria: 'Seleccionar carpeta de biblioteca',
    newPlaylist: '+ Nueva Lista',
    noPlaylistsYet: 'Sin listas todavía',
    playlistsCount: (n) => `${n}`,
    scanProgress: (discovered, parsed) =>
      `${parsed} / ${discovered} pistas procesadas`,
    scanningFolder: 'Escaneando carpeta…',
    scannedCount: (n) => `Escaneados ${n} archivo${n === 1 ? '' : 's'}.`,
    scanningLive: (discovered, parsed) =>
      `Escaneando — descubiertos ${discovered}, procesados ${parsed}…`,
    choosingFolder: 'Eligiendo carpeta…',
    scanComplete: 'Escaneo completo',
    noFlacFiles: 'No se encontraron archivos FLAC',
    scanFailed: 'Falló el escaneo',
  },
  library: {
    sectionTitle: {
      library: 'Biblioteca',
      artists: 'Artistas',
      albums: 'Álbumes',
      tracks: 'Pistas',
      search: 'Resultados de búsqueda',
      playlists: 'Listas',
    },
    search: {
      placeholder: 'Buscar en tu biblioteca…',
      ariaLabel: 'Buscar en biblioteca',
      clearAria: 'Limpiar búsqueda',
    },
    filter: {
      title: 'Filtros',
      clear: 'Limpiar filtros',
      empty: 'Sin filtros activos',
      fieldGenre: 'Género',
      fieldArtist: 'Artista',
      fieldAlbum: 'Álbum',
      fieldYear: 'Año',
      removeAria: (label) => `Quitar filtro de ${label}`,
    },
    empty: {
      folderEmptyTitle: 'No se encontraron archivos FLAC',
      folderEmptyHint: 'Prueba con otra carpeta que contenga archivos .flac.',
      selectingTitle: 'Elige una carpeta',
      selectingHint: 'Elige la carpeta donde guardas tu biblioteca FLAC.',
      idleTitle: 'Selecciona una carpeta para empezar',
      idleHint: 'Elige la carpeta donde guardas tu biblioteca FLAC.',
      playlistsPlaceholderTitle: 'Las listas viven aquí (Fase 6)',
      playlistsPlaceholderHint: 'El workspace de listas se conectará en un PR posterior.',
    },
    error: {
      fallback: 'No se pudo escanear la carpeta seleccionada.',
      retryAction: 'Reintentar escaneo',
    },
  },
  empty: {
    title: 'Selecciona una carpeta para empezar',
    hint: 'Elige la carpeta donde guardas tu biblioteca FLAC.',
    action: 'Seleccionar Carpeta',
    noResults: 'Sin resultados',
    noTracks: 'Aún no hay pistas',
    pickPlaylist: 'Elige una lista',
    pickPlaylistHint:
      'Selecciona una lista del panel lateral o crea una nueva para empezar a organizar tus pistas.',
    noArtists: 'Sin artistas todavía',
    noAlbums: 'Sin álbumes todavía',
    artistsHint: 'Escanea una fuente FLAC para llenar tu biblioteca.',
    albumsHint: 'Escanea una fuente FLAC para llenar tu biblioteca.',
  },
  player: {
    noTrackSelected: 'Sin pista seleccionada',
    previous: 'Pista anterior',
    next: 'Siguiente pista',
    play: 'Reproducir',
    pause: 'Pausar',
    shuffle: 'Aleatorio',
    shuffleOn: 'Desactivar aleatorio',
    shuffleOff: 'Activar aleatorio',
    repeatOff: 'Sin repetir',
    repeatAll: 'Repetir todo',
    repeatOne: 'Repetir una',
    mute: 'Silenciar',
    unmute: 'Activar sonido',
    volumeMute: 'Volumen silenciado',
    volumeLow: 'Volumen bajo',
    volumeMedium: 'Volumen medio',
    volumeHigh: 'Volumen alto',
    crossfade: 'Crossfade',
    crossfadeOff: 'Apagado',
    playbackRate: 'Velocidad',
    seek: 'Posición',
    transportControls: 'Controles de reproducción',
    queue: 'Cola',
    queueToggle: 'Mostrar/ocultar cola',
    queueToggleTitle: 'Mostrar/ocultar cola',
    regionAria: 'Reproduciendo ahora',
    compatibilityFlac: 'Tu navegador no soporta reproducción FLAC.',
    compatibilityWebAudio: 'Web Audio API no está disponible.',
    compatibilityDirectory: 'La selección de carpetas no está disponible.',
  },
  queue: {
    title: 'Cola',
    clear: 'Vaciar',
    clearAria: 'Vaciar cola',
    closeAria: 'Cerrar cola',
    closeTitle: 'Cerrar cola',
    empty: 'La cola está vacía',
    emptyHint: 'Elige una pista de la biblioteca o de una lista para empezar a armar la cola.',
    upcoming: 'A continuación',
    history: 'Historial',
    fromPlaylist: 'De lista',
    fromLibrary: 'De biblioteca',
    fromManual: 'Cola manual',
    shuffleOn: 'Aleatorio activado',
    shuffleOff: 'Aleatorio desactivado',
    rowPlayAria: (title, artist) => `Reproducir ${title} de ${artist}`,
    rowRemoveAria: (title) => `Quitar ${title} de la cola`,
    rowMoveUpAria: (title) => `Subir ${title}`,
    rowMoveDownAria: (title) => `Bajar ${title}`,
  },
  playlist: {
    createPlaceholder: 'Nueva Lista',
    rename: 'Renombrar',
    renameCancel: 'Cancelar',
    delete: 'Eliminar',
    deleteConfirm: 'Confirmar eliminación',
    deleteCancel: 'Cancelar',
    play: 'Reproducir',
    empty: 'Esta lista está vacía',
    emptyHint: 'Agrega pistas desde la biblioteca para empezar a armar esta lista.',
    createTitle: 'Crear lista',
    createInputPlaceholder: 'Nombre de la lista',
    createButton: 'Crear',
    openAria: (name) => `Abrir lista ${name}`,
    trackCount: (n) => `${n} pista${n === 1 ? '' : 's'}`,
    trackDurationMeta: (trackLabel, duration) => `${trackLabel} · ${duration}`,
    rowRemoveAria: (title) => `Quitar ${title} de la lista`,
    rowMoveUpAria: (title) => `Subir ${title}`,
    rowMoveDownAria: (title) => `Bajar ${title}`,
  },
  track: {
    unknownArtist: 'Artista desconocido',
    playAria: (title, artist) => `Reproducir ${title} de ${artist}`,
    queueAria: (title) => `Encolar ${title}`,
    selectAlbumAria: (title, artist) => `Seleccionar álbum ${title} de ${artist}`,
    selectArtistAria: (name) => `Seleccionar artista ${name}`,
    artworkAria: {
      artist: (name) => `Arte de ${name}`,
      album: (title) => `Arte de ${title}`,
    },
  },
  grid: {
    artistCounts: (albums, tracks) =>
      `${albums} álbum${albums === 1 ? '' : 'es'} · ${tracks} pista${tracks === 1 ? '' : 's'}`,
    albumTrackCount: (n) => `${n} pista${n === 1 ? '' : 's'}`,
  },
  status: {
    info: 'Información',
    loading: 'Cargando…',
    empty: 'Nada que mostrar',
    error: 'Algo salió mal',
    unsupported: 'No soportado',
    success: 'Listo',
  },
  shell: {
    aria: 'Reproductor Loon FLAC',
  },
  visualizer: {
    aria: 'visualizador de audio',
  },
  language: {
    label: 'Idioma',
    en: 'Inglés',
    es: 'Español',
  },
  dj: {
    sectionTitle: 'Modo DJ',
    serverTitle: 'Servidor Auto-DJ',
    toggle: {
      label: 'Auto-DJ',
      on: 'Auto-DJ activado',
      off: 'Auto-DJ desactivado',
    },
    crossfade: {
      label: 'Crossfade',
      value: (seconds) => `${seconds}s`,
    },
    analysis: {
      label: 'Análisis',
      queue: (n) => `${n} en cola`,
      processed: (n) => `${n} analizados`,
      lastAnalyzed: (track, bpm, key) =>
        `Último: ${track} — ${bpm} BPM / ${key}`,
      idle: 'Aún no se analizaron pistas',
    },
    skipTransition: {
      label: 'Saltar transición',
      aria: 'Saltar la transición de crossfade actual',
    },
    server: {
      title: 'Servidor Auto-DJ',
      url: (url) => url,
      copyButton: 'Copiar URL',
      copyAria: (url) => `Copiar URL del servidor ${url} al portapapeles`,
      instructions:
        'Escaneá desde Symfonium (o cualquier cliente Subsonic) para agregar este servidor. También podés escribir la URL manualmente.',
      dismiss: 'Cerrar',
      open: 'Mostrar QR del servidor',
      openAria: 'Mostrar código QR del servidor',
      starting: 'Iniciando servidor…',
    },
  },
};
