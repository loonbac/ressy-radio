// Library module — read-side cache of the user's music library.
//
// Public API:
//   * [`types`] — `Track`, `Album`, `Artist`, `LibraryCache`
//   * [`scan`]  — `scan_library` (cold scan), `load_or_scan` (cached),
//                 `load_or_scan_with_callback` (PR-7: per-track hook
//                 used by `analysis:enqueue` event emission)

pub mod scan;
pub mod types;

pub use scan::{load_or_scan, load_or_scan_with_callback};
pub use types::{Album, Artist, LibraryCache, Track};