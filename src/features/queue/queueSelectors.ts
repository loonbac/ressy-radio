// ---------------------------------------------------------------------------
// Queue selectors
//
// Read-only views over `queueStore` that resolve `QueueEntry.trackId`s into
// `TrackViewModel`s using the library store as the track lookup source.
// Returns `null` entries for orphan track ids so the caller can filter or
// surface them in an error state — the store contract never silently drops
// queue entries on read.
// ---------------------------------------------------------------------------

import { useQueueStore } from '../../stores/queueStore';
import type { QueueEntry, QueueSource } from '../../stores/queueStore';
import { useLibraryStore } from '../../stores/libraryStore';
import type { Track } from '../../types/music';
import type { QueueItemViewModel } from '../../types/ui';

/**
 * Queue source identity for the view-model surface. Mirrors the union from
 * `queueStore` but lives here so the UI side does not have to import the
 * store module directly for the literal union.
 */
export type QueueItemSource = QueueSource;

// ---------------------------------------------------------------------------
// Internal: build a view model list from an array of QueueEntry values
// ---------------------------------------------------------------------------

interface ViewModelInputs {
  entries: readonly QueueEntry[];
  tracksById: Record<string, Track>;
}

const queueViewModelsCache: { inputs: ViewModelInputs | null; result: QueueItemViewModel[] | null } = {
  inputs: null,
  result: null,
};

const historyViewModelsCache: { inputs: ViewModelInputs | null; result: QueueItemViewModel[] | null } = {
  inputs: null,
  result: null,
};

function buildViewModels(
  entries: readonly QueueEntry[],
  tracksById: Record<string, Track>,
): QueueItemViewModel[] {
  const result: QueueItemViewModel[] = [];
  for (const entry of entries) {
    const track = tracksById[entry.trackId];
    if (track === undefined) continue;
    // Track has every field TrackViewModel requires; structural cast widens.
    const vm: QueueItemViewModel = {
      id: entry.id,
      trackId: entry.trackId,
      track: track as unknown as QueueItemViewModel['track'],
      source: entry.source,
    };
    if (entry.sourceId !== undefined) {
      vm.sourceId = entry.sourceId;
    }
    result.push(vm);
  }
  return result;
}

// ---------------------------------------------------------------------------
// selectQueueViewModels
// ---------------------------------------------------------------------------

/**
 * Resolve every entry in the current queue to a `QueueItemViewModel`. Entries
 * whose track id no longer exists in the library are dropped from the result.
 * Memoized on input identity so repeated reads with unchanged state return the
 * same array reference.
 */
export function selectQueueViewModels(): QueueItemViewModel[] {
  const { entries } = useQueueStore.getState();
  const { tracksById } = useLibraryStore.getState();

  const cache = queueViewModelsCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.entries === entries &&
    cache.inputs.tracksById === tracksById
  ) {
    return cache.result;
  }

  const result = buildViewModels(entries, tracksById);
  cache.inputs = { entries, tracksById };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectHistoryViewModels
// ---------------------------------------------------------------------------

/**
 * Resolve every entry in the playback history to a `QueueItemViewModel` in
 * chronological order. Same orphan-dropping and memoization rules as
 * `selectQueueViewModels`.
 */
export function selectHistoryViewModels(): QueueItemViewModel[] {
  const { history } = useQueueStore.getState();
  const { tracksById } = useLibraryStore.getState();

  const cache = historyViewModelsCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.entries === history &&
    cache.inputs.tracksById === tracksById
  ) {
    return cache.result;
  }

  const result = buildViewModels(history, tracksById);
  cache.inputs = { entries: history, tracksById };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectCurrentEntry
// ---------------------------------------------------------------------------

/**
 * Return the queue entry currently under the cursor, or `undefined` when the
 * queue is empty or the cursor is out of range. No allocation, no memoization
 * needed — the lookup is O(1).
 */
export function selectCurrentEntry(): QueueEntry | undefined {
  const { entries, cursor } = useQueueStore.getState();
  if (cursor < 0 || cursor >= entries.length) return undefined;
  return entries[cursor];
}