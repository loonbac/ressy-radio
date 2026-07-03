# dj-ui Specification

## Purpose

Defines the React UI surface for Auto-DJ: the toggle, server QR panel,
crossfade preview, and analysis status. Components live under
`src/features/dj/`, integrate with a `djStore` (Zustand), and follow the LOON
CRT aesthetic. Phone-side Auto-DJ toggle rides a custom Subsonic action handled
by `subsonic-server`.

## Requirements

### Requirement: DjToggle Component

The system MUST render a `DjToggle` button in the sidebar that flips
`djStore.autoDjEnabled`. It SHALL match the LOON CRT button styling.

#### Scenario: Enable Auto-DJ
- GIVEN Auto-DJ is off
- WHEN the user clicks `DjToggle`
- THEN `autoDjEnabled` becomes true and the button shows the active state

#### Scenario: Toggle disabled in Subsonic-only build
- GIVEN `VITE_ENABLE_AUTO_DJ=false`
- WHEN the sidebar renders
- THEN `DjToggle` is hidden or shown disabled

### Requirement: QrServerPanel Component

The system MUST render a `QrServerPanel` showing a QR code of the server URL and
the literal URL `http://<local-ip>:<port>` for manual entry. The QR MUST be
generated with the `qrcode` npm package as SVG.

#### Scenario: Server running
- GIVEN the Subsonic server resolved to `192.168.1.10:4533`
- WHEN `QrServerPanel` renders
- THEN it shows a scannable QR for `http://192.168.1.10:4533`
- AND the same URL as selectable text

#### Scenario: Server not yet bound
- GIVEN the Rust server has not announced a port
- WHEN `QrServerPanel` renders
- THEN it shows a "starting server..." state instead of a stale URL

### Requirement: CrossfadePreview Component

The system MUST render a `CrossfadePreview` with a duration slider (5s–20s) and
an EQ-swap toggle, both bound to `djStore`.

#### Scenario: Adjust duration
- GIVEN the slider sits at 10s
- WHEN the user drags to 7s
- THEN `djStore.crossfadeSeconds` updates to 7

#### Scenario: Out-of-range value
- GIVEN the user attempts to set 3s
- WHEN the value is clamped
- THEN the store receives 5s (the minimum) and the slider reflects it

### Requirement: AnalysisStatus Component

The system MUST render an `AnalysisStatus` showing queue length, processed
count, and the last analyzed track (title + artist).

#### Scenario: Mid-scan
- GIVEN 200 tracks queued, 42 processed, last track "X / Y"
- WHEN the panel renders
- THEN it shows `42 / 200` and "Last: X — Y"

#### Scenario: Queue empty
- GIVEN all tracks are analyzed
- WHEN the panel renders
- THEN it shows a completed/idle state with no spinner

### Requirement: LOON CRT Aesthetic Compliance

All DJ components MUST consume the existing LOON design tokens (`crt`, `red`,
`card_bg`, etc.) and match the typography and border style of the player UI.

#### Scenario: Token usage
- GIVEN a DJ component renders
- WHEN inspected
- THEN its colors come from LOON tokens, not hard-coded hex values

#### Scenario: Visual consistency check
- GIVEN the existing player panel and a DJ panel side by side
- WHEN a reviewer compares them
- THEN borders, fonts, and glow match within the established style

### Requirement: Phone Auto-DJ Toggle

The UI state MUST reflect a phone-initiated toggle received via the custom
Subsonic action. Toggling from the phone updates `djStore` exactly as a local
click would.

#### Scenario: Phone enables Auto-DJ
- GIVEN the phone sends the custom action with `enable=true`
- WHEN `subsonic-server` forwards the event
- THEN `DjToggle` flips to active on the desktop UI

#### Scenario: Local + phone conflict
- GIVEN the user disables Auto-DJ locally while the phone sends enable
- WHEN both events arrive
- THEN the engine MUST apply the latest event by timestamp and reconcile the store
