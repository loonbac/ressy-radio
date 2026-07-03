# 🎵 Musica — Spotify FLAC Player

> Clon de Spotify para reproducción local de FLAC con estética LOON CRT.

## 📊 Estado del Proyecto

| Área | Estado |
|:-----|:------:|
| ⚙️ Scaffold (Vite + React + TS) | ✅ Completado |
| 🎨 Tokens LOON + CRT Effects | ✅ Completado |
| 🧩 Common Components (Button, Card, etc.) | ✅ Completado |
| 📦 Types + Utils | ✅ Completado |
| 🗄️ Stores (library, player, queue) | ✅ Completado |
| 🔍 Selectors | ✅ Completado |
| 📁 File Scanner (File System API) | ✅ Completado |
| 🏷️ Metadata Service (music-metadata) | ✅ Completado |
| 🖼️ Artwork Service | ✅ Completado |
| 🔊 AudioEngine (2-deck, crossfade) | ✅ Completado |
| 📚 Library UI (SourcePicker, SearchBar, Grids) | ✅ Completado |
| ▶️ Player UI (NowPlayingBar, TransportControls) | ✅ Completado |
| 🎛️ playerController + AudioEngine Bindings | ✅ Completado |
| 📋 Playlists UI | ✅ Completado |
| ⏭️ Queue UI | ✅ Completado |
| 📊 Visualizer (CAVA bars, 26 bars) | ✅ Completado |
| 🧭 Navigation + AppShell | ✅ Completado |
| 🔌 App Assembly (useAppController + App.tsx) | ✅ Completado |
| 📝 TRACKING.md + Integration Tests | ✅ Completado |

## 📐 Arquitectura

```
musica/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── TRACKING.md
├── openspec/                     # SDD artifacts
│   └── changes/spotify-flac-player/
│       ├── change-context.md
│       ├── proposal.md
│       ├── spec.md
│       ├── design.md
│       ├── tasks.md
│       ├── apply-progress.md
│       └── verify-report.md
└── src/
    ├── App.tsx                    # Composition root
    ├── main.tsx                   # Entry point
    ├── app/                       # App shell + controller
    ├── components/                # Shared (common, crt, navigation)
    ├── features/                  # Feature modules
    │   ├── library/               # Library browsing
    │   ├── player/                # Playback + visualizer
    │   ├── playlists/             # Playlist management
    │   └── queue/                 # Queue management
    ├── services/                  # AudioEngine, FileScanner, etc.
    ├── stores/                    # Zustand: library, player, queue
    ├── styles/                    # LOON tokens, CRT, layout
    ├── types/                     # TypeScript types
    └── utils/                     # format, ids, objectUrlRegistry
```

## ✅ Tests

- **Total tests:** ~408
- **Test files:** 38
- **Coverage:** Stores, services, selectors, components, integration
- **Runner:** Vitest + jsdom

## 🚀 Cómo usar

```bash
# Instalar
npm install

# Desarrollo
npm run dev

# Build
npm run build

# Tests
npm test --run
```

## ⚠️ Riesgos Conocidos

1. **FLAC playback browser support**: Chrome/Edge/Firefox soportan FLAC nativo. Safari requiere verificación.
2. **File System Access API**: Solo Chrome/Edge soportan `showDirectoryPicker`. Fallback a `<input webkitdirectory>` incluido.
3. **music-metadata bundling**: Verificar que Vite 7 bundlee correctamente music-metadata en producción.
4. **Grandes bibliotecas**: Sin virtual scrolling aún — bibliotecas >1000 tracks pueden experimentar lentitud.

## 🔮 Próximos Pasos

- [ ] Virtual scrolling para bibliotecas grandes
- [ ] IndexedDB persistence para library index
- [ ] Modo oscuro adicional (ya hay LOON dark)
- [ ] Atajos de teclado (espacio play/pause, flechas)
- [ ] Arrastrar y soltar archivos
- [ ] Soporte para más formatos (MP3, AAC)
