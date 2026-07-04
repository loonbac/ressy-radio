import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { hydratePrefsFromServer } from './services/userPrefs';
import { fetchSession } from './services/session';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

/**
 * Boot sequence.
 *
 * 1. `hydratePrefsFromServer()` seeds `localStorage` from the signed-in user's
 *    server-saved config BEFORE the app (and its Zustand stores / preference
 *    hooks) are imported — they read `localStorage` at init, so this guarantees
 *    every preference (Auto-DJ, crossfade, normalizer, zoom, theme, accent,
 *    volume…) starts at the user's saved value. Best-effort: a failure/offline
 *    just falls through to whatever is already in `localStorage`.
 * 2. The app + native (Tauri) bootstraps are dynamically imported AFTER
 *    hydration so nothing touches the stores too early.
 */
async function boot(): Promise<void> {
  // Warm the session cache in parallel so Settings (and any session-aware
  // surface) renders instantly on first open instead of waiting a round-trip.
  void fetchSession();
  await hydratePrefsFromServer();

  const [{ default: App }, { I18nProvider }, native] = await Promise.all([
    import('./App'),
    import('./i18n/I18nProvider'),
    import('./bootstrapNative'),
  ]);

  native.bootstrapNative();

  createRoot(rootElement as HTMLElement).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  );
}

void boot();
