# musica — User Guide

This guide walks through connecting a phone client to your local
musica Subsonic server and using the Auto-DJ feature from the phone.

If anything here is out of date, the source of truth lives in the
project README and the SDD specs under
`openspec/changes/subsonic-dj-server/specs/`.

## 1. Start the server

You have two options for the host machine.

### Option A — Full Tauri desktop app (recommended for everyday use)

```bash
pnpm tauri dev
```

When the window opens, the dev console logs:

```
INFO Subsonic server ready on http://localhost:4533
```

The sidebar's **QR Server panel** shows a scannable QR code for the
LAN URL.

### Option B — Headless `musica-server` binary

Useful on a NAS, Raspberry Pi, or any box without a display:

```bash
cargo build --bin musica-server --manifest-path src-tauri/Cargo.toml
./src-tauri/target/debug/musica-server
```

Same axum server, no GUI. Logs `Subsonic server ready on
http://localhost:4533` once bound.

## 2. Find the URL

The server binds to port `4533` on the host machine. From the phone
you need the **LAN IP** of the host, not `localhost`:

```bash
# On Linux/macOS
hostname -I | awk '{print $1}'   # e.g. 192.168.1.42
```

The full URL the phone enters is `http://192.168.1.42:4533` (use your
own IP). The sidebar QR panel encodes this URL.

<!-- screenshot: musica sidebar QR panel showing 192.168.1.42:4533 -->

## 3. Find the password

Open `~/.config/musica/config.toml` on the host. The value of
`token_secret` is the password the phone client enters:

```toml
library_root = "/home/you/Music"
user = "musica"
token_secret = "change-me"     # ← this is the phone password
cors_origin = "*"
port = 4533
```

The `user` is always `musica` by default (Subsonic servers only support
one user in v1.0). Treat `token_secret` like a Wi-Fi password — anyone
on the LAN with it can stream your library.

> **Default dev secret.** The first time you run musica, the config file
> is created with `token_secret = "dev-secret-change-me"`. Change it
> before sharing the URL on a public Wi-Fi.

## 4. Install Symfonium on Android

<!-- screenshot: Play Store listing for Symfonium -->

1. Open the Play Store and install **Symfonium** (paid, one-time).
   Free alternatives: **DSub** (open-source), **Substreamer** (iOS).
2. Open Symfonium and grant it the media permissions it asks for.

## 5. Add musica as a server

<!-- screenshot: Symfonium "Add server" sheet with the URL/user/password fields filled -->

1. Tap the **+** / **Add server** icon in Symfonium.
2. **Server name**: `musica` (or any label you like).
3. **Server address**: `http://192.168.1.42:4533` — your LAN IP, port
   `4533`. **No trailing slash**, **no `/rest/` path** — Symfonium
   appends that itself.
4. **Username**: `musica`
5. **Password**: paste the `token_secret` value from
   `~/.config/musica/config.toml`.
6. Tap **Test connection**. Symfonium hits `ping.view` — you should see
   `Connection successful` and `1.16.1`.
7. Save.

> If "Test connection" fails:
> - The phone and host must be on the **same LAN** (same Wi-Fi SSID).
> - Some routers block peer-to-peer traffic between clients — try a
>   guest network or check "AP isolation" / "client isolation" settings.
> - A firewall on the host may be blocking port `4533`:
>   `sudo ufw allow from 192.168.1.0/24 to any port 4533`.

## 6. Browse and stream

<!-- screenshot: Symfonium artist list view -->

1. Open the **musica** server tab.
2. **Artists / Albums / Tracks** — navigate via the menu. The library
   comes from the `library_root` configured on the host.
3. Tap a track to start streaming. The first request hits
   `stream.view` over `Range: bytes=0-…` so playback starts
   immediately while the rest of the file pulls in the background.
4. **Seek** mid-track — Symfonium sends a fresh `Range` request and the
   server returns `206 Partial Content` with the new `Content-Range`.
   See `manual-e2e-evidence.md` for the curl-level proof.

## 7. Toggle Auto-DJ from the phone

Auto-DJ normally flips via the sidebar **DjToggle** on the host. To
make it phone-toggleable, add a Symfonium **Custom action** that hits
the `setAutoDj.view` endpoint:

<!-- screenshot: Symfonium "Custom actions" / "Buttons" config screen -->

1. In Symfonium, go to **Settings → Providers → musica → Custom
   actions** (path varies by Symfonium version — the relevant page is
   the one that lets you add HTTP shortcuts to the now-playing screen).
2. Add a new action:
   - **Label**: `Auto-DJ`
   - **URL**: `http://192.168.1.42:4533/rest/setAutoDj.view?enabled=true&u=musica&t={token}&s={salt}&v=1.16.1&c=symfonium`
     - Replace `{token}` with `md5(token_secret + {salt})`. The simplest
       way to fill these once is to do a `curl` from the host, see the
       curl smoke matrix in `manual-e2e-evidence.md` for the exact
       shape.
     - For a **toggle** action, Symfonium doesn't natively evaluate
       `md5(...)` — the cleanest pattern is two actions ("Auto-DJ on",
       "Auto-DJ off") each pre-baked with a different `salt` / `token`
       pair, OR a single action that hits a custom Symfonium plugin.
       If you only need on/off occasionally, hardcode the two
       endpoints; each is one curl line.
3. Save. The action appears as a button on the now-playing screen.

**On the host side**, the Rust handler updates the shared Auto-DJ
flag and emits the `dj:auto-dj-changed` event. The sidebar's
**DjToggle** re-renders to mirror the phone's tap within the next
event-loop tick.

> **Caveat:** Subsonic clients don't natively support computing
> `md5(secret + salt)` per request, so the "Custom action" pattern is
> a static-URL shortcut, not a fully reactive toggle. For a
> first-class toggle, you would proxy Symfonium through a tiny script
> that holds the secret and recomputes the token per request. musica
> doesn't ship that proxy in v1.0 — the desktop toggle is the
> canonical control, the phone action is a convenience for one-tap
> on/off.

## 8. Optional: cover art and scrobble

- **Cover art**: Symfonium fetches `getCoverArt.view?id=<album-id>`
  automatically. musica serves embedded art; if an album has none it
  returns a 1×1 transparent PNG (so Symfonium keeps rendering without
  a "broken image" placeholder).
- **Scrobble**: enable Symfonium's "Last.fm scrobbling" if you use
  Last.fm — musica's `scrobble.view` is internal and not forwarded to
  Last.fm in v1.0.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `Test connection` fails with timeout | Host firewall blocking `:4533` | `sudo ufw allow from 192.168.1.0/24 to any port 4533` |
| `Wrong username or password` | `token_secret` mismatch | Re-copy from `~/.config/musica/config.toml` |
| Phone sees empty library | `library_root` doesn't exist on the host | Update `library_root` and restart musica |
| Stream plays for 1 s then stops | Phone lost the LAN connection | Re-join Wi-Fi; musica doesn't auto-reconnect |
| Skip transition button missing in sidebar | Auto-DJ is off | Flip **DjToggle** to on |
| Cover art shows as gray box | Album has no embedded picture AND Symfonium doesn't accept the 1×1 fallback | Embed art on the host side (e.g. `ffmpeg -i in.flac -c copy -metadata "Cover Art" out.flac` won't work — use `metaflac` or `beets` to embed) |

## Files referenced from this guide

- `README.md` — full feature overview, scripts, project layout
- `manual-e2e-evidence.md` — curl-level proof that every endpoint works
  against a real TCP socket with a real FLAC
- `openspec/changes/subsonic-dj-server/specs/subsonic-server/spec.md` —
  the formal Subsonic-server specification
- `openspec/changes/subsonic-dj-server/specs/auto-dj-engine/spec.md` —
  the formal Auto-DJ specification (Camelot + BPM scoring rules)