// Subsonic endpoint handlers.
//
// PR-2 ships the four "read" endpoints:
//   - ping           (no auth)
//   - getLicense     (no auth)
//   - getMusicFolders (auth)
//   - getArtists     (auth)
//
// PR-3 adds four more endpoints with Range-aware streaming:
//   - getArtist       (auth)
//   - getAlbum        (auth)
//   - getMusicDirectory (auth)
//   - stream          (auth; raw audio, Range)
//
// PR-4 closes out the Subsonic 10-endpoint MVP plus one custom action:
//   - getSong         (auth; single track detail)
//   - getCoverArt     (auth; binary image bytes; cache + 1x1 PNG fallback)
//   - scrobble        (auth; POST; idempotent in-memory buffer)
//   - setAutoDj       (auth; POST; **non-Subsonic** DD7 custom action
//                      so a phone client can toggle Auto-DJ)

pub mod get_album;
pub mod get_artist;
pub mod get_artists;
pub mod get_cover_art;
pub mod get_license;
pub mod get_music_directory;
pub mod get_music_folders;
pub mod get_song;
pub mod ping;
pub mod scrobble;
pub mod set_auto_dj;
pub mod stream;

pub use get_album::get_album;
pub use get_artist::get_artist;
pub use get_artists::get_artists;
pub use get_cover_art::get_cover_art;
pub use get_license::get_license;
pub use get_music_directory::get_music_directory;
pub use get_music_folders::get_music_folders;
pub use get_song::get_song;
pub use ping::ping;
pub use scrobble::scrobble;
pub use set_auto_dj::set_auto_dj;
pub use stream::stream;