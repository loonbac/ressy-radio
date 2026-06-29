import CrtFrame from './components/crt/CrtFrame';
import AppShell from './app/AppShell';
import NavigationSidebar from './components/navigation/NavigationSidebar';
import DjSidebarSection from './features/dj/components/DjSidebarSection';
import MainWorkspace from './app/MainWorkspace';
import LibraryWorkspace from './features/library/components/LibraryWorkspace';
import PlaylistWorkspace from './features/playlists/components/PlaylistWorkspace';
import QueuePanel from './features/queue/components/QueuePanel';
import NowPlayingBar from './features/player/components/NowPlayingBar';
import VisualizerPanel from './features/player/components/VisualizerPanel';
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
  const { sourceLabel: navSourceLabel, ...navRest } = navProps;
  const {
    selectedTrackId: libSelectedTrackId,
    error: libError,
    sourceLabel: libSourceLabel,
    ...libraryRest
  } = libraryProps;
  const { selectedPlaylist, ...playlistRest } = playlistProps;
  const { track, compatibilityMessage, ...playerRest } = playerProps;

  return (
    <CrtFrame>
      <AppShell
        sidebar={
          <NavigationSidebar
            {...navRest}
            {...(navSourceLabel !== undefined ? { sourceLabel: navSourceLabel } : {})}
            djSection={<DjSidebarSection />}
          />
        }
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
                {...(libSourceLabel !== undefined ? { sourceLabel: libSourceLabel } : {})}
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
          <>
            <VisualizerPanel {...visualizerProps} />
            <NowPlayingBar
              {...playerRest}
              {...(track !== undefined ? { track } : {})}
              {...(compatibilityMessage !== undefined
                ? { compatibilityMessage }
                : {})}
            />
          </>
        }
      />
    </CrtFrame>
  );
}

export default App;