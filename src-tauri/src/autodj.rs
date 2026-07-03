// Auto-DJ decision engine — moved server-side so the selection algorithm and the
// transition plan can be tuned with a backend deploy, no frontend reload. The
// browser only EXECUTES the returned plan via Web Audio (the audio can't leave
// the browser). The frontend posts the current track + live position; the server
// picks the next track (harmonic + tempo + energy) and returns the full plan:
// which track, beat-match rate, intro start, downbeat delay, and fade length.

use serde::{Deserialize, Serialize};

/// A candidate track with its analysis (built from the library + analysis DB).
#[derive(Debug, Clone)]
pub struct AnalyzedTrack {
    pub id: String,
    pub bpm: f32,
    pub camelot: String,
    pub beat_offset: f32,
    pub intro_start: f32,
    pub energy: f32,
}

/// Request body for `POST /api/autodj/next`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NextRequest {
    pub current_id: String,
    #[serde(default)]
    pub position_sec: f32,
    #[serde(default)]
    pub remaining_sec: f32,
    #[serde(default = "default_crossfade")]
    pub crossfade_sec: f32,
    #[serde(default)]
    pub recent: Vec<String>,
}

fn default_crossfade() -> f32 {
    10.0
}

/// The transition plan the frontend executes.
#[derive(Debug, Serialize)]
pub struct Plan {
    pub next_track_id: String,
    pub playback_rate: f32,
    pub start_at_sec: f32,
    pub delay_sec: f32,
    pub fade_sec: f32,
}

const BPM_TOLERANCE_MAX: f32 = 0.20;

/// Parse a Camelot code like `8A` → `(8, 'A')`.
fn parse_camelot(code: &str) -> Option<(u8, char)> {
    let letter = code.chars().last()?;
    if letter != 'A' && letter != 'B' {
        return None;
    }
    let num: u8 = code[..code.len() - 1].parse().ok()?;
    if (1..=12).contains(&num) {
        Some((num, letter))
    } else {
        None
    }
}

/// Circular distance on the 1..12 Camelot wheel.
fn circular_distance(a: u8, b: u8) -> u8 {
    let d = (a as i8 - b as i8).unsigned_abs();
    d.min(12 - d)
}

/// Discrete Camelot compatibility (0 clash … 3 identical) — mirrors the frontend.
fn camelot_compat(a: &str, b: &str) -> u8 {
    let (Some((an, al)), Some((bn, bl))) = (parse_camelot(a), parse_camelot(b)) else {
        return 0;
    };
    if a == b {
        return 3;
    }
    if an == bn {
        return 2; // relative major/minor
    }
    if al != bl {
        return 0; // different letter + number = clash
    }
    if circular_distance(an, bn) == 1 {
        1
    } else {
        0
    }
}

/// Normalised harmonic score in [0, 1]: 3→1.0, 2→0.8, 1→0.5, 0→0.0.
fn camelot_score(a: &str, b: &str) -> f32 {
    match camelot_compat(a, b) {
        3 => 1.0,
        2 => 0.8,
        1 => 0.5,
        _ => 0.0,
    }
}

/// Relative BPM delta `|a-b| / max(a,b)`.
fn bpm_delta(a: f32, b: f32) -> f32 {
    let m = a.max(b);
    if m <= 0.0 {
        0.0
    } else {
        (a - b).abs() / m
    }
}

/// Combined score. Camelot dominates; BPM and energy refine.
fn combined_score(current: &AnalyzedTrack, cand: &AnalyzedTrack) -> f32 {
    let cam = camelot_score(&current.camelot, &cand.camelot);
    let bpm_axis = 1.0 - bpm_delta(current.bpm, cand.bpm);
    let energy_score = 1.0 - (cand.energy - current.energy).abs().min(1.0) * 2.0;
    0.5 * cam + 0.3 * bpm_axis + 0.2 * energy_score.max(0.0)
}

/// Select the next track and build the full transition plan. `None` when there
/// is no eligible candidate.
pub fn select_and_plan(
    pool: &[AnalyzedTrack],
    current: &AnalyzedTrack,
    req: &NextRequest,
) -> Option<Plan> {
    // Eligible: not the current track, valid analysis, not recently played.
    let is_eligible = |t: &&AnalyzedTrack, use_recent: bool| -> bool {
        t.id != current.id
            && t.bpm > 0.0
            && parse_camelot(&t.camelot).is_some()
            && (!use_recent || !req.recent.iter().any(|r| r == &t.id))
    };
    let mut eligible: Vec<&AnalyzedTrack> = pool.iter().filter(|t| is_eligible(t, true)).collect();
    if eligible.is_empty() {
        // Everything was recently played — fall back to the full set so we
        // never stall.
        eligible = pool.iter().filter(|t| is_eligible(t, false)).collect();
    }
    if eligible.is_empty() {
        return None;
    }

    // Harmonically compatible set (perfect / relative / adjacent) within tempo
    // tolerance. Otherwise fall back to the closest-BPM track.
    let mut compatible: Vec<&&AnalyzedTrack> = eligible
        .iter()
        .filter(|t| {
            camelot_score(&current.camelot, &t.camelot) >= 0.5
                && bpm_delta(current.bpm, t.bpm) <= BPM_TOLERANCE_MAX
        })
        .collect();

    let next: &AnalyzedTrack = if !compatible.is_empty() {
        compatible.sort_by(|a, b| {
            let sa = combined_score(current, a);
            let sb = combined_score(current, b);
            sb.partial_cmp(&sa)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| {
                    bpm_delta(current.bpm, a.bpm)
                        .partial_cmp(&bpm_delta(current.bpm, b.bpm))
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .then_with(|| a.id.cmp(&b.id))
        });
        compatible[0]
    } else {
        eligible
            .iter()
            .min_by(|a, b| {
                bpm_delta(current.bpm, a.bpm)
                    .partial_cmp(&bpm_delta(current.bpm, b.bpm))
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| a.id.cmp(&b.id))
            })
            .copied()?
    };

    Some(build_plan(current, next, req))
}

/// Compute the beat-match rate, downbeat delay, intro start and fade length.
fn build_plan(current: &AnalyzedTrack, next: &AnalyzedTrack, req: &NextRequest) -> Plan {
    // Beat-match (octave-folded, ±10%).
    let mut rate = 1.0f32;
    if current.bpm > 0.0 && next.bpm > 0.0 {
        let mut ratio = current.bpm / next.bpm;
        if ratio < 0.75 {
            ratio *= 2.0;
        } else if ratio > 1.5 {
            ratio /= 2.0;
        }
        rate = ratio.clamp(0.9, 1.1);
    }

    // Delay the blend to the outgoing track's next downbeat (bar).
    let mut delay_sec = 0.0f32;
    if current.bpm > 0.0 {
        let bar = (60.0 / current.bpm) * 4.0;
        let pos = req.position_sec;
        let next_bar =
            current.beat_offset + ((pos - current.beat_offset) / bar).ceil() * bar;
        let d = next_bar - pos;
        if d > 0.02 && d < bar + 0.05 && d < req.remaining_sec - 1.0 {
            delay_sec = d;
        }
    }

    // Incoming start: intro snapped up to a bar boundary (enters on beat 1).
    let mut start_at_sec = next.intro_start.max(0.0);
    if next.bpm > 0.0 {
        let bar_in = (60.0 / next.bpm) * 4.0;
        let since = next.intro_start - next.beat_offset;
        start_at_sec = next.beat_offset + (since / bar_in).ceil().max(0.0) * bar_in;
    }

    let fade_sec = (req.remaining_sec - delay_sec)
        .min(req.crossfade_sec)
        .max(0.5);

    Plan {
        next_track_id: next.id.clone(),
        playback_rate: rate,
        start_at_sec,
        delay_sec,
        fade_sec,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(id: &str, bpm: f32, cam: &str, energy: f32) -> AnalyzedTrack {
        AnalyzedTrack {
            id: id.into(),
            bpm,
            camelot: cam.into(),
            beat_offset: 0.0,
            intro_start: 0.0,
            energy,
        }
    }

    #[test]
    fn camelot_rules() {
        assert_eq!(camelot_compat("8A", "8A"), 3);
        assert_eq!(camelot_compat("8A", "8B"), 2);
        assert_eq!(camelot_compat("8A", "9A"), 1);
        assert_eq!(camelot_compat("8A", "3A"), 0);
        assert_eq!(camelot_compat("12A", "1A"), 1); // wheel wrap
    }

    #[test]
    fn picks_harmonic_close_bpm() {
        let cur = t("cur", 128.0, "8A", 0.7);
        let pool = vec![
            t("clash", 128.0, "3A", 0.7),
            t("harmonic", 129.0, "9A", 0.7),
            t("far", 128.0, "8B", 0.1),
        ];
        let req = NextRequest {
            current_id: "cur".into(),
            position_sec: 0.0,
            remaining_sec: 10.0,
            crossfade_sec: 8.0,
            recent: vec![],
        };
        let plan = select_and_plan(&pool, &cur, &req).unwrap();
        // 9A (adjacent, close bpm, same energy) beats the 3A clash.
        assert_eq!(plan.next_track_id, "harmonic");
        assert!(plan.fade_sec > 0.0);
    }

    #[test]
    fn excludes_recent() {
        let cur = t("cur", 128.0, "8A", 0.7);
        let pool = vec![t("a", 129.0, "9A", 0.7), t("b", 130.0, "9A", 0.7)];
        let req = NextRequest {
            current_id: "cur".into(),
            position_sec: 0.0,
            remaining_sec: 10.0,
            crossfade_sec: 8.0,
            recent: vec!["a".into()],
        };
        let plan = select_and_plan(&pool, &cur, &req).unwrap();
        assert_eq!(plan.next_track_id, "b");
    }
}
