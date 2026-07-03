import CrtFrame from './components/crt/CrtFrame';
import AppShell from './app/AppShell';
import NavigationSidebar from './components/navigation/NavigationSidebar';
import MainWorkspace from './app/MainWorkspace';
import LibraryWorkspace from './features/library/components/LibraryWorkspace';
import PlaylistWorkspace from './features/playlists/components/PlaylistWorkspace';
import QueuePanel from './features/queue/components/QueuePanel';
import NowPlayingBar from './features/player/components/NowPlayingBar';
import UpdateGate from './features/update/UpdateModal';
import { useAppController } from './app/useAppController';

/**
 * App — the top-level composition root.
 *
 * Per the spec ("App remains thin"), this component contains zero application
 * logic. It mounts `CrtFrame` (CRT visual layers), `AppShell` (CSS-grid layout),
 * and a single `useAppController` hook that builds every prop bag the children
 * consume. `useAppController` is the only place where stores, selectors, and the
 * `AudioEngine` binding meet the React tree — components stay pure.
 *
 * Layout (see `AppShell` for the grid definition):
 *
 *   ┌──────────────┬────────────────────────┬──────────────┐
 *   │ Navigation   │ MainWorkspace          │ QueuePanel   │
 *   │ Sidebar      │ (Library | Playlist)   │ (slide-in)   │
 *   ├──────────────┴────────────────────────┴──────────────┤
 *   │ VisualizerPanel + NowPlayingBar                      │
 *   └──────────────────────────────────────────────────────┘
 *
 * Optional fields (`sourceLabel`, `selectedTrackId`, `error`, `selectedPlaylist`,
 * `track`, `compatibilityMessage`) use the conditional-spread pattern so the
 * surface components' `exactOptionalPropertyTypes: true` prop signatures are
 * satisfied without widening them globally.
 */
function App() {
  const {
    navProps,
    libraryProps,
    playlistProps,
    queueProps,
    playerProps,
    visualizerProps,
    activeSection,
  } = useAppController();

  // Destructure the `T | undefined` optional fields out of each bag so we can
  // conditionally spread only when a value is present. Everything else flows
  // through via the `...rest` object.
  const {
    selectedTrackId: libSelectedTrackId,
    error: libError,
    ...libraryRest
  } = libraryProps;
  const { selectedPlaylist, ...playlistRest } = playlistProps;
  const { track, compatibilityMessage, ...playerRest } = playerProps;

  return (
    <CrtFrame>
      <UpdateGate />
      <AppShell
        sidebar={<NavigationSidebar {...navProps} />}
        main={
          <MainWorkspace
            activeSection={activeSection}
            libraryWorkspace={
              <LibraryWorkspace
                {...libraryRest}
                {...(libSelectedTrackId !== undefined
                  ? { selectedTrackId: libSelectedTrackId }
                  : {})}
                {...(libError !== undefined ? { error: libError } : {})}
              />
            }
            playlistWorkspace={
              <PlaylistWorkspace
                {...playlistRest}
                {...(selectedPlaylist !== undefined ? { selectedPlaylist } : {})}
              />
            }
          />
        }
        queue={
              queueProps.visible ? <QueuePanel {...queueProps} /> : null
            }
        player={
          // The audio visualizer is now overlaid on the now-playing artwork
          // inside NowPlayingBar (it only renders once a track is loaded and
          // only animates while playing), so the player slot no longer hosts a
          // separate full-width visualizer strip. We forward the analyser +
          // reduced-motion flag from `visualizerProps` into the bar.
          <NowPlayingBar
            {...playerRest}
            {...(track !== undefined ? { track } : {})}
            {...(compatibilityMessage !== undefined
              ? { compatibilityMessage }
              : {})}
            analyser={visualizerProps.analyser}
            reducedMotion={visualizerProps.reducedMotion}
          />
        }
      />
    </CrtFrame>
  );
}

export default App;