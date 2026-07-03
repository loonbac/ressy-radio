# SDD Change Context: spotify-flac-player

**Project:** musica  
**Change Name:** spotify-flac-player  
**Created:** 2026-06-27  
**Artifact Store:** openspec/ + Engram (both)  
**Status:** initialized

---

## Change Overview

Build a Spotify clone that plays local FLAC music files with a retro-CRT aesthetic matching the LOON design system.

### Scope
- Local FLAC file playback (no streaming)
- Spotify-like UI: library, playlists, now-playing, queue
- Retro CRT visual effects (scanlines, glow, phosphor)

### Tech Stack
- Frontend: React + Vite
- Language: TypeScript
- Styling: CSS Modules + loon-design-tokens
- Packages: react, react-dom, typescript

---

## Design Tokens (from LOON)

| Token | Value |
|-------|-------|
| `--color-bg` | `#09080a` |
| `--color-red` | `#e22a3b` |
| `--color-taupe` | `#564f55` |
| `--color-beige` | `#d8cfcc` |
| `--color-cyan` | `#66ffcc` |
| `--color-crt` | `#00ff66` |
| `--color-yellow` | `#f1fa8c` |
| `--color-green` | `#50fa7b` |
| `--color-card-bg` | `#0e0c10` |
| `--color-card-hover-bg` | `#0f1614` |
| `--color-dark-cyan` | `#0a6650` |
| `--font-mono` | JetBrains Mono, ui-monospace |

### CRT Effects
- Scanline overlay
- Phosphor glow on active elements
- Subtle flicker (respects `prefers-reduced-motion`)
- Perspective-travel page transitions

---

## Project Structure (current)

```
musica/
├── openspec/
│   ├── config.yaml
│   └── changes/
│       └── spotify-flac-player/
│           └── change-context.md  ← this file
├── .atl/
│   └── skill-registry.md  (empty, no project skills yet)
├── .pi/
│   └── gentle-ai/
│       └── sdd-preflight.json
└── .gitignore
```

---

## SDD Configuration

| Setting | Value |
|---------|-------|
| `strict_tdd` | false |
| `review_budget_lines` | 400 |
| `execution_mode` | interactive |
| `chained_pr_strategy` | auto-forecast |

---

## Skill Registry Status

- Path: `.atl/skill-registry.md`
- Status: **Empty** — no project skills registered
- `skill_resolution`: `fallback-registry` (using system defaults only)

---

## Next Steps

1. Define detailed feature requirements (file scanning, metadata extraction, audio playback)
2. Create component architecture (Library, Player, Playlist, Queue)
3. Set up Vite + React + TypeScript scaffold
4. Implement CRT effect system
5. Integrate audio playback (Web Audio API / HTML5 Audio)

---

## Residual Risks

- No project skills registered — relies on system defaults
- Engram unavailable at init time — manual notes used for persistence
- FLAC parsing may require additional native dependencies