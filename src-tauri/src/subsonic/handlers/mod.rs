// Subsonic endpoint handlers.
//
// PR-2 ships the four "read" endpoints:
//   - ping           (no auth)
//   - getLicense     (no auth)
//   - getMusicFolders (auth)
//   - getArtists     (auth)
//
// PR-3 adds five more endpoints with Range-aware streaming:
//   - getArtist       (auth)
//   - getAlbum        (auth)
//   - getMusicDirectory (auth)
//   - stream          (auth; raw audio, Range)
//   - (stream Range unsupported routes return code 70 via the router's
//      `.fallback()`, see PR-2 carry-forward warning W2)
//
// PR-4 covers getCoverArt, getSong, scrobble, setAutoDj.

pub mod get_album;
pub mod get_artist;
pub mod get_artists;
pub mod get_license;
pub mod get_music_directory;
pub mod get_music_folders;
pub mod ping;
pub mod stream;

pub use get_album::get_album;
pub use get_artist::get_artist;
pub use get_artists::get_artists;
pub use get_license::get_license;
pub use get_music_directory::get_music_directory;
pub use get_music_folders::get_music_folders;
pub use ping::ping;
pub use stream::stream;