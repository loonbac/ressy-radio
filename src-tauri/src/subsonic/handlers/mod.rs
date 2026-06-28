// Subsonic endpoint handlers.
//
// PR-2 ships the four "read" endpoints:
//   - ping           (no auth)
//   - getLicense     (no auth)
//   - getMusicFolders (auth)
//   - getArtists     (auth)
//
// PR-3+ adds the rest.

pub mod get_artists;
pub mod get_license;
pub mod get_music_folders;
pub mod ping;

pub use get_artists::get_artists;
pub use get_license::get_license;
pub use get_music_folders::get_music_folders;
pub use ping::ping;