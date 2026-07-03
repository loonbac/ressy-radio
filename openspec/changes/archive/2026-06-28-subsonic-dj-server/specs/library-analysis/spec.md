# library-analysis Specification

## Purpose

Offline BPM and key analysis pipeline driven by an essentia.js WASM worker.
Covers WASM lifecycle, queue ordering, persistence, recency priority, dedupe,
manual override, and error isolation. Consumed by `auto-dj-engine`.

## Requirements

### Requirement: WASM Loader Lifecycle

The system MUST load the essentia.js WASM module exactly once per session and
cache it. Analysis requests SHALL wait until the module is ready.

#### Scenario: First analysis request
- GIVEN the WASM module is not yet initialized
- WHEN the first track is queued
- THEN the module initializes once and the track analyzes after init completes

#### Scenario: Module already loaded
- GIVEN a prior request initialized the module
- WHEN another track is queued
- THEN analysis begins immediately without re-initializing WASM

### Requirement: BPM and Key Extraction

The worker MUST compute BPM via `RhythmExtractor2013` and key via `KeyExtractor`.
Output SHALL be `{ bpm: float, key: camelotString }`.

#### Scenario: Typical electronic track
- GIVEN a 128 BPM track in A minor
- WHEN analysis runs
- THEN `bpm` is within ±2 of 128 and `key` is a valid Camelot code (e.g. `8A`)

#### Scenario: Ambiguous key
- GIVEN a track where `KeyExtractor` confidence is low
- WHEN analysis runs
- THEN the worker SHOULD return its best guess and flag it low-confidence

### Requirement: Persistent Results Cache

The system MUST persist results keyed by `filePath + mtimeHash`. v1 MAY use a
JSON file; SQLite is the recommended target.

#### Scenario: Re-analyze unchanged file
- GIVEN a file was analyzed and its mtime is unchanged
- WHEN the queue reaches it
- THEN the worker skips re-analysis and reuses the stored result

#### Scenario: File modified on disk
- GIVEN a file's mtime changed since last analysis
- WHEN the queue reaches it
- THEN the worker re-analyzes and overwrites the stored result

### Requirement: Queue Throughput

The queue MUST process at least 10 tracks per minute on a mid-range laptop, FIFO
within a recency-sorted batch.

#### Scenario: Steady-state throughput
- GIVEN 100 unanalyzed tracks on a mid-range laptop
- WHEN the queue runs
- THEN at least 10 tracks complete per minute averaged over the batch

#### Scenario: Slow outlier
- GIVEN one track takes 30s to analyze
- WHEN it reaches the front
- THEN throughput MAY dip for that item but the queue MUST continue afterward

### Requirement: Recency Priority

On startup the system SHALL order the pending queue by mtime descending so the
newest music is analyzed first.

#### Scenario: Fresh library scan
- GIVEN tracks with mtimes spanning a year
- WHEN the queue is built at startup
- THEN tracks added in the last week are scheduled before older tracks

#### Scenario: Tie on mtime
- GIVEN two tracks share an mtime
- WHEN ordering is applied
- THEN ties break deterministically (by path) for stable ordering

### Requirement: Manual Override Fields

Track metadata MAY carry `bpmOverride` and `keyOverride`. When present these MUST
win over detected values for display and Auto-DJ selection.

#### Scenario: Override present
- GIVEN a track with `bpmOverride: 128` and detected bpm 132
- WHEN Auto-DJ consumes the track
- THEN it uses 128 for compatibility scoring

#### Scenario: Override removed
- GIVEN a track whose override field is deleted
- WHEN Auto-DJ next reads it
- THEN it falls back to the detected value

### Requirement: Error Isolation

A track that fails to decode or analyze MUST NOT abort the queue. The failed
track SHALL be marked and the next track processed.

#### Scenario: Corrupt FLAC
- GIVEN a truncated FLAC file
- WHEN the worker attempts analysis
- THEN the failure is recorded and the next queued track begins in the same batch

#### Scenario: WASM throw
- GIVEN `RhythmExtractor2013` throws on a malformed buffer
- WHEN the worker catches the error
- THEN it MUST recover and continue serving later requests
