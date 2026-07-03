# auto-dj-engine Specification

## Purpose

The pure-logic Auto-DJ engine: Camelot compatibility scoring, BPM filtering,
next-track selection with heuristic fallback, crossfade, and 3-band EQ swap.
Inputs come from `library-analysis` and the play queue; output drives the Web
Audio graph. UI controls live in `dj-ui`.

## Requirements

### Requirement: Camelot Compatibility Scoring

The engine MUST score candidates on the Camelot wheel: same key perfect, ±1 step
good, ±2 ok, beyond ±2 rejected.

| Relation | Score | Verdict |
|----------|-------|---------|
| Same (8A→8A) | perfect | accept |
| Relative major/minor (8A↔8B) | perfect | accept |
| ±1 step (8A→7A/9A) | good | accept |
| ±2 steps (8A→6A/10A) | ok | accept |
| >2 steps | reject | exclude |

#### Scenario: Perfect match
- GIVEN current key `8A`
- WHEN a candidate with key `8A` is scored
- THEN it receives the perfect score and is preferred

#### Scenario: Out of wheel
- GIVEN current key `8A`
- WHEN a candidate with key `3A` is scored
- THEN it is rejected (>2 steps)

### Requirement: BPM Delta Thresholds

The engine MUST reject candidates whose BPM differs from the current track by
more than 20%. Candidates within ±10% are preferred.

#### Scenario: Within tolerance
- GIVEN current bpm 128
- WHEN a candidate at 132 is considered
- THEN it is accepted (3% delta) and preferred

#### Scenario: Beyond tolerance
- GIVEN current bpm 128
- WHEN a candidate at 165 is considered
- THEN it is rejected (29% delta)

### Requirement: Next-Track Selection

Given a candidate pool the engine MUST filter by compatibility, sort by combined
key + BPM score, and return the top N. Zero matches trigger the fallback.

#### Scenario: Healthy pool
- GIVEN 30 candidates, 5 compatible
- WHEN selection runs for N=1
- THEN the highest-scored compatible track is returned

#### Scenario: Fallback after no matches
- GIVEN 5 candidates, none compatible on key within ±2
- WHEN selection runs
- THEN the engine returns the candidate with closest BPM regardless of key

### Requirement: Silent Skip on Incompatibility

When the current track is incompatible with all remaining candidates the engine
MUST skip to the next best compatible track silently — no warning, no fallback
crossfade.

#### Scenario: Silent skip
- GIVEN the current track and a queue with no compatible candidates
- WHEN the engine advances
- THEN playback jumps to the next best track with no audible crossfade and no user warning

### Requirement: Crossfade Controller

The engine MUST crossfade using two linearly-ramped `GainNode`s. Default duration
is 10s and configurable.

#### Scenario: Default crossfade
- GIVEN crossfade duration unset
- WHEN a transition begins
- THEN track A ramps 1→0 and track B ramps 0→1 over 10s

#### Scenario: Custom duration
- GIVEN the user sets crossfade to 7s
- WHEN a transition begins
- THEN both ramps complete in 7s

### Requirement: Three-Band EQ Swap

The engine MUST ramp low/mid/high gains from track A's profile to track B's over
the last 4 seconds of A using `BiquadFilterNode`s.

#### Scenario: Standard EQ swap
- GIVEN track A profile `{low:+2, mid:0, high:-1}` and B `{low:0, mid:+1, high:+2}`
- WHEN the last 4s of A begin
- THEN each band ramps from A's gain to B's gain over 4s

#### Scenario: EQ swap disabled
- GIVEN the user disables EQ swap
- WHEN a transition runs
- THEN gains stay flat and only the crossfade applies

### Requirement: Auto-DJ Mode Toggle

`enableAutoDj(true|false)` MUST switch between Auto-DJ selection and the manual
queue order. Disabling restores the user's queue verbatim.

#### Scenario: Enable
- GIVEN Auto-DJ is off
- WHEN `enableAutoDj(true)` is called
- THEN the next selection uses Camelot scoring

#### Scenario: Disable mid-playback
- GIVEN Auto-DJ is on and has reordered the queue
- WHEN `enableAutoDj(false)` is called
- THEN the queue reverts to the user's original order on the next track