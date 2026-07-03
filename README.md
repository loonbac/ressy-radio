# 🎵 Ressy-Radio

> Plataforma privada de música en **FLAC** con servidor **Subsonic** embebido, login por **Discord**, análisis de audio del lado del servidor y un **Auto-DJ profesional** que mezcla como si fuera un DJ en vivo.

Ressy-Radio es una app de reproducción de música construida sobre un mismo código base que corre de dos formas:

- **App de escritorio** (Tauri + WebView), para uso local.
- **Web app auto-hospedada** (binario `musica-server` headless), que sirve el reproductor y un servidor Subsonic detrás de un login de Discord. En producción vive en **https://radio.loonbac-dev.moe**.

La estética es un CRT retro tipo "LOON" (verde fósforo, cyan, scanlines) y toda la interfaz está en español.

---

## ✨ Características

- **Streaming FLAC nativo** con HTTP Range (seek instantáneo), sin recompresión — siempre máxima calidad.
- **Servidor Subsonic embebido**: la biblioteca del servidor se expone por la API Subsonic (`/rest/*`), así que también funciona con clientes Subsonic de terceros (Symfonium, DSub, Substreamer…).
- **Login por Discord (OAuth2)** con verificación de pertenencia a un servidor (guild). Sin membresía, no hay acceso. Página de login con marca propia en vez de rebotar directo a Discord.
- **Auto-DJ profesional**: no solo encadena canciones, hace *beat-matching*, alineación de frases, arranque en el *drop*, *bass-swap*, barrido de filtro y cola de eco — suena como un remix en tiempo real.
- **Análisis de audio en el servidor** (DSP real en Rust): BPM, tonalidad musical (Camelot), fase del beat, inicio del *intro* y energía (RMS). Cacheado en SQLite.
- **Subida de música por usuarios + aprobación de admins**: cualquier usuario sube FLAC; quedan pendientes hasta que un administrador los apruebe (o los rechace con motivo).
- **Auto-ingesta**: las canciones nuevas se indexan y analizan solas al aparecer en la biblioteca, sin escaneo manual.
- **Auto-actualización**: el frontend detecta versiones nuevas y muestra un changelog flotante que recarga solo.
- **Preferencias por usuario persistentes** (Auto-DJ, zoom, volumen, etc.) guardadas en la base de datos por `user_id`.
- **Ecualizador de 3 bandas + filtros** (LPF, eco/delay) vía Web Audio API.
- **Bilingüe** (i18n es/en) con cambio de idioma en tiempo de ejecución.

---

## 🏗️ Arquitectura

```
┌──────────────────────────────────────────────────────────────────┐
│  Navegador / WebView  —  React 19 + Vite + TypeScript + Zustand    │
│                                                                    │
│   UI (CRT) · AudioEngine (Web Audio) · Auto-DJ (ejecución audio)   │
│   SubsonicClient · stores · i18n                                   │
└───────────────┬──────────────────────────────┬───────────────────┘
                │ HTTP (cookie de sesión JWT)   │
                ▼                              ▼
┌──────────────────────────────────────────────────────────────────┐
│  musica-server  —  Rust + axum                                     │
│                                                                    │
│   /rest/*         API Subsonic (biblioteca, stream, carátulas)     │
│   /auth/*         OAuth Discord + sesión JWT + gate de guild       │
│   /api/analysis   BPM/tonalidad/energía (DSP: symphonia + rustfft) │
│   /api/autodj/next  decisión del Auto-DJ (armonía+tempo+energía)   │
│   /api/uploads/*  subida FLAC + cola de aprobación de admins       │
│   /api/prefs      preferencias por usuario                         │
│   /api/library-version  señal de auto-refresco                     │
│                                                                    │
│   ArcSwap<LibraryCache>  ·  SQLite (análisis, prefs, uploads)      │
└──────────────────────────────────────────────────────────────────┘
                │
                ▼
        /srv/music/library   (archivos FLAC)
        /srv/music/pending   (staging de subidas)
```

**Reparto de responsabilidades:** el servidor renderiza/decide todo lo pesado (análisis DSP, elección de la siguiente pista del Auto-DJ); el navegador solo **reproduce** y ejecuta la mezcla de audio. Esto mantiene al cliente ligero y consistente entre dispositivos.

---

## 🧰 Stack tecnológico

**Frontend**
- React 19 · TypeScript (estricto: `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noUnusedLocals`)
- Vite 7 · Zustand (estado) · CSS Modules
- Web Audio API (EQ, filtros, crossfade, beat-match)
- Vitest + Testing Library
- Tauri v2 (`@tauri-apps/api`) para el shell de escritorio

**Backend (`src-tauri/`, binario `musica-server`)**
- Rust · axum 0.7 · tokio · tower-http
- `rusqlite` (SQLite *bundled*) para análisis / prefs / uploads
- `symphonia` (decodificación FLAC) + `rustfft` (chroma/tonalidad)
- `jsonwebtoken` (sesión HS256) · `reqwest` (OAuth Discord) · `axum-extra` (cookies)
- `arc-swap` (hot-swap sin locks del cache de biblioteca)
- `lofty` (metadatos) · `walkdir` (escaneo)

**Infra**
- Cross-compile a ARM con `cargo-zigbuild` + zig 0.13 (`armv7-unknown-linux-gnueabihf`)
- `systemd` + `cloudflared` (túnel Cloudflare) para publicar `radio.loonbac-dev.moe`

---

## 📁 Estructura del proyecto

```
src/                        # Frontend (React)
  app/                      # controlador de la app, workspace principal
  components/               # navegación, CRT, comunes
  features/
    player/                 # controlador de reproducción, visualizador, Auto-DJ (ejecución)
    dj/                     # panel DJ, análisis de pista, normalización
    library/                # tabla de pistas, grilla de álbumes, detalles
    uploads/                # panel de subida + cola de revisión de admins
    playlists/ queue/ settings/ update/
  services/                # AudioEngine, SubsonicClient, uploads, userPrefs, análisis
  stores/                  # Zustand (player, library)
  i18n/                    # traducciones es/en
  types/ utils/ styles/

src-tauri/                  # Backend (Rust)
  src/
    lib.rs                  # router web, auto-ingesta, pasadas de análisis
    auth/                   # OAuth Discord, gate de guild, is_admin, página de login
    subsonic/               # servidor Subsonic (state, auth, handlers)
    analysis/               # analyzer (DSP), db (SQLite), queue
    autodj.rs               # lógica de selección + plan de transición
    prefs.rs                # preferencias por usuario
    uploads.rs              # staging, validación FLAC, aprobar/rechazar
  Cargo.toml                # feature `tauri` (default) vs `--no-default-features` (server)

public/version.json         # fuente única de versión + changelog (auto-update)
openspec/                   # especificaciones de cambios
```

---

## 🎧 El Auto-DJ

El Auto-DJ está diseñado para que las transiciones suenen a un DJ real, no a un simple *fade*. La **decisión** vive en el backend (`autodj.rs`, `GET /api/autodj/next`) y la **ejecución de audio** en el navegador (`AudioEngine.crossfadeTo`).

- **Selección armónica**: usa la rueda de Camelot para elegir la siguiente canción compatible en tonalidad, más cercanía de BPM y de energía (evita saltos bruscos).
- **Beat-matching**: ajusta `playbackRate` (±10 %, con *octave-fold* para tempos lejanos) para calzar los beats.
- **Alineación de frase / *downbeat***: mezcla con retardo hasta el *downbeat* saliente y arranca la entrante en el *downbeat* de su *intro*.
- **Bass-swap**: intercambia los graves para que no compitan durante la mezcla.
- **Barrido de filtro (LPF sweep)** + **cola de eco** en la salida para transiciones limpias.

Los campos de análisis (`bpm`, `key`/`camelot`, `beat_offset`, `intro_start`, `energy`) los calcula el servidor. Al cambiar la salida del analizador, se sube `ANALYZER_VERSION` en `lib.rs` para forzar el re-análisis.

---

## 🔐 Autenticación y permisos

- **OAuth2 de Discord** (scopes `identify` + `guilds`). Tras el callback se emite una **sesión JWT** (HS256) en cookie.
- **Gate de guild**: solo miembros del servidor de Discord configurado pueden entrar; el resto ve la página de login.
- **Cookies cross-subdominio** (`Domain=.loonbac-dev.moe`) para que la sesión emitida en `oauth.*` valga en `radio.*`.
- **Admins**: definidos por IDs de Discord vía la variable `ADMIN_DISCORD_IDS`. `/auth/me` devuelve `isAdmin`, que habilita la cola de revisión de subidas.
- **Puente web para Subsonic**: `require_auth` acepta la cookie de sesión de Discord, así el SPA llega a `/rest/*` sin credenciales Subsonic aparte.

---

## 📤 Subidas y aprobación

1. Cualquier usuario logueado sube archivos **FLAC** (multipart, validación por *magic bytes* `fLaC`) → quedan en *staging* (`/srv/music/pending`).
2. Un **admin** ve la cola (`GET /api/uploads`) y puede **aprobar** (mueve el archivo a la biblioteca → se indexa y analiza solo) o **rechazar** (`?reason=`, se le muestra el motivo al usuario).
3. El usuario sigue el estado de sus propias subidas (pendiente / aprobada / rechazada + motivo) en "Mis subidas".

Los archivos se guardan **tal cual**, sin transcodificar, para no perder calidad.

---

## 🚀 Desarrollo

Requisitos: **Node ≥ 20**, **pnpm ≥ 9** (npm no está soportado), **Rust** (estable, 1.70+). Para el shell de escritorio: dependencias de Tauri (WebKitGTK/GTK en Linux).

```bash
# instalar dependencias del frontend
pnpm install

# frontend en modo dev (Vite, http://localhost:5173)
pnpm dev

# type-check + build de producción del frontend → dist/
pnpm build

# tests del frontend
pnpm test
```

**Backend / servidor headless** (sin Tauri, para web/ARM):

```bash
cd src-tauri
# ejecutar el servidor web (sin WebKit/GTK)
cargo run --no-default-features --bin musica-server
# tests de Rust
cargo test --no-default-features
```

**App de escritorio (Tauri):**

```bash
pnpm tauri dev      # o: cargo tauri dev
pnpm tauri build    # binario nativo
```

---

## 📦 Despliegue (web, ARM)

El servidor de producción es un equipo ARM que corre el binario `musica-server` bajo `systemd`, publicado por un túnel de Cloudflare.

1. **Cross-compile** a ARM:
   ```bash
   cargo zigbuild --release --no-default-features --bin musica-server \
     --target armv7-unknown-linux-gnueabihf.2.31
   ```
2. **Build del frontend**: `pnpm build` → carpeta `dist/` que el servidor sirve estáticamente.
3. **systemd**: el servicio arranca `musica-server` con un `EnvironmentFile` (ver variables abajo), escucha en `:8096`, sirve `dist/` y lee la biblioteca de `/srv/music/library`.
4. **cloudflared**: túnel con ingress `radio.*` (reproductor) y `oauth.*` (callback OAuth) → ambos al puerto del servicio.
5. **Auto-update**: sube la versión en `public/version.json` en cada despliegue.

### Variables de entorno

Se cargan desde un archivo de entorno **fuera del repo** (nunca commitear secretos):

| Variable | Descripción |
|---|---|
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Credenciales de la app de Discord |
| `DISCORD_GUILD_ID` | Guild cuyos miembros tienen acceso |
| `SESSION_SECRET` | Clave HS256 para firmar la sesión JWT |
| `COOKIE_DOMAIN` | Dominio de la cookie (ej. `.loonbac-dev.moe`) |
| `ADMIN_DISCORD_IDS` | IDs de Discord (coma-separados) con rol admin |
| `OAUTH_REDIRECT_URL` | URL de callback registrada en Discord |
| `LIBRARY_DIR` | Ruta de la biblioteca (ej. `/srv/music/library`) |
| `WEB_DIR` | Carpeta `dist/` del frontend |

> ⚠️ **Seguridad:** los secretos (client secret de Discord, `SESSION_SECRET`, etc.) viven solo en el `EnvironmentFile` del servidor. El `.gitignore` excluye `.env`, artefactos de build y estado local; este repositorio no contiene ninguna credencial.

---

## 🌐 API Subsonic (clientes de terceros)

Además del reproductor web, el servidor expone la API **Subsonic REST 1.16.1** bajo `/rest/*.view`, así que puedes usar clientes como **Symfonium** (Android), **DSub**, **Substreamer** (iOS) o **play:Sub**. Endpoints principales: `ping`, `getArtists`, `getArtist`, `getAlbum`, `getMusicDirectory`, `getSong`, `getCoverArt`, `stream` (con soporte `Range`).

---

## 🧪 Calidad

- Frontend: **Vitest** + Testing Library (componentes, stores, controladores, AudioEngine).
- Backend: `cargo test` (análisis, uploads, autodj, auth, Subsonic).
- TypeScript estricto y `tsc --noEmit` en el `build`.

---

## 📝 Licencia

Proyecto personal. Todos los derechos reservados salvo indicación contraria.

---

<p align="center"><em>Hecho con ♥ y mucho FLAC — Ressy-Radio</em></p>
