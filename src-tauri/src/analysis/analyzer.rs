// Real server-side audio analysis: BPM (tempo) + musical key → Camelot.
//
// Pure Rust so it cross-compiles to ARM (no ffmpeg/aubio/essentia C deps):
//   * `symphonia` decodes the FLAC to mono f32 PCM (capped at `MAX_SECS`).
//   * BPM: short-time energy → onset novelty → autocorrelation over the
//     [MIN_BPM, MAX_BPM] lag range, with octave folding.
//   * Key: chromagram (rustfft magnitude spectrum folded to 12 pitch classes)
//     correlated against the 24 Krumhansl–Schmuckler key profiles.
//
// The result feeds the existing SQLite `analysis` cache + Auto-DJ. `analyze_file`
// returns `Err` for anything it can't decode; the queue falls back to the
// synthetic extractor so a single bad file never stalls the pipeline.

use std::path::Path;

use rustfft::{num_complex::Complex, FftPlanner};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use super::queue::ExtractedAnalysis;

/// Analyse at most this many seconds — enough for a stable tempo/key estimate
/// while keeping per-track CPU on the ARM box bounded.
const MAX_SECS: usize = 120;
const MIN_BPM: f32 = 70.0;
const MAX_BPM: f32 = 180.0;

/// Decode + analyse a file. `Err` on any decode/format failure.
pub fn analyze_file(path: &Path) -> Result<ExtractedAnalysis, String> {
    let (samples, sr) = decode_mono(path)?;
    if samples.len() < sr as usize {
        return Err("too short to analyse".into());
    }
    let (bpm, beat_offset, intro_start) = estimate_rhythm(&samples, sr);
    let (key, camelot) = estimate_key(&samples, sr);
    let energy = estimate_energy(&samples);
    Ok(ExtractedAnalysis {
        bpm,
        key,
        camelot,
        beat_offset,
        intro_start,
        energy,
    })
}

/// Overall loudness in [0, 1] (RMS, scaled for relative comparison in the
/// Auto-DJ energy heuristic).
fn estimate_energy(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f64 = samples.iter().map(|&s| (s as f64) * (s as f64)).sum();
    let rms = (sum_sq / samples.len() as f64).sqrt() as f32;
    (rms * 4.0).clamp(0.0, 1.0)
}

// ---------------------------------------------------------------------------
// Decode
// ---------------------------------------------------------------------------

fn decode_mono(path: &Path) -> Result<(Vec<f32>, u32), String> {
    let file = std::fs::File::open(path).map_err(|e| format!("open: {e}"))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("probe: {e}"))?;
    let mut format = probed.format;

    let track = format
        .default_track()
        .ok_or_else(|| "no default track".to_string())?;
    let track_id = track.id;
    let sample_rate = track.codec_params.sample_rate.ok_or("no sample rate")?;

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("decoder: {e}"))?;

    let max_samples = MAX_SECS * sample_rate as usize;
    let mut mono: Vec<f32> = Vec::with_capacity(max_samples.min(1 << 22));
    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    while mono.len() < max_samples {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(_) => break, // EOF or read error → analyse what we have
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(_) => continue,
        };
        if sample_buf.is_none() {
            let spec = *decoded.spec();
            let dur = decoded.capacity() as u64;
            sample_buf = Some(SampleBuffer::<f32>::new(dur, spec));
        }
        if let Some(buf) = sample_buf.as_mut() {
            buf.copy_interleaved_ref(decoded);
            let ch = decoder.codec_params().channels.map(|c| c.count()).unwrap_or(1).max(1);
            for frame in buf.samples().chunks(ch) {
                let sum: f32 = frame.iter().copied().sum();
                mono.push(sum / ch as f32);
            }
        }
    }

    if mono.is_empty() {
        return Err("no audio decoded".into());
    }
    Ok((mono, sample_rate))
}

// ---------------------------------------------------------------------------
// BPM
// ---------------------------------------------------------------------------

/// Estimate `(bpm, beat_offset_sec, intro_start_sec)` from the audio.
///   * `bpm`          — tempo via onset-novelty autocorrelation, octave-folded.
///   * `beat_offset`  — phase of the beat grid (seconds to the first beat).
///   * `intro_start`  — seconds to the first loud beat (skips quiet intros).
fn estimate_rhythm(samples: &[f32], sr: u32) -> (f32, f32, f32) {
    // Decimate to ~11025 Hz mono (block-average to limit aliasing).
    let target_sr = 11025.0_f32;
    let factor = ((sr as f32) / target_sr).round().max(1.0) as usize;
    let ds_sr = sr as f32 / factor as f32;
    let mut ds: Vec<f32> = Vec::with_capacity(samples.len() / factor + 1);
    let mut i = 0;
    while i < samples.len() {
        let end = (i + factor).min(samples.len());
        let mut acc = 0.0;
        for &s in &samples[i..end] {
            acc += s;
        }
        ds.push(acc / (end - i) as f32);
        i += factor;
    }

    // Short-time energy per hop → onset novelty (half-wave rectified flux).
    let hop = 256usize;
    let frame_rate = ds_sr / hop as f32; // ~43 Hz
    let mut energy: Vec<f32> = Vec::with_capacity(ds.len() / hop + 1);
    let mut j = 0;
    while j + hop <= ds.len() {
        let mut e = 0.0;
        for &s in &ds[j..j + hop] {
            e += s * s;
        }
        energy.push(e);
        j += hop;
    }
    if energy.len() < 16 {
        return (120.0, 0.0, 0.0);
    }

    // Intro start: first frame whose energy exceeds 12% of the track's peak —
    // i.e. where the actual music kicks in past any quiet/spoken intro.
    let peak_energy = energy.iter().cloned().fold(0.0_f32, f32::max);
    let intro_thresh = peak_energy * 0.12;
    let mut intro_frame = 0usize;
    for (k, &e) in energy.iter().enumerate() {
        if e >= intro_thresh {
            intro_frame = k;
            break;
        }
    }
    let intro_start = intro_frame as f32 / frame_rate;

    let mut novelty: Vec<f32> = Vec::with_capacity(energy.len());
    novelty.push(0.0);
    for k in 1..energy.len() {
        novelty.push((energy[k] - energy[k - 1]).max(0.0));
    }
    // Remove DC so autocorrelation reflects periodicity, not offset.
    let mean = novelty.iter().sum::<f32>() / novelty.len() as f32;
    let novelty_centered: Vec<f32> = novelty.iter().map(|v| v - mean).collect();

    // Autocorrelate across the lag range implied by [MIN_BPM, MAX_BPM].
    let lag_min = (60.0 * frame_rate / MAX_BPM).floor().max(1.0) as usize;
    let lag_max = (60.0 * frame_rate / MIN_BPM).ceil() as usize;
    let mut best_lag = lag_min;
    let mut best_val = f32::MIN;
    for lag in lag_min..=lag_max.min(novelty_centered.len() - 1) {
        let mut sum = 0.0;
        for n in lag..novelty_centered.len() {
            sum += novelty_centered[n] * novelty_centered[n - lag];
        }
        if sum > best_val {
            best_val = sum;
            best_lag = lag;
        }
    }

    // Beat phase: the offset p in [0, best_lag) whose pulse train aligns best
    // with the (rectified) onset novelty — that's the first beat's position.
    let mut best_phase = 0usize;
    let mut best_phase_val = f32::MIN;
    for p in 0..best_lag {
        let mut sum = 0.0;
        let mut n = p;
        while n < novelty.len() {
            sum += novelty[n];
            n += best_lag;
        }
        if sum > best_phase_val {
            best_phase_val = sum;
            best_phase = p;
        }
    }
    let beat_offset = best_phase as f32 / frame_rate;

    let mut bpm = 60.0 * frame_rate / best_lag as f32;
    // Octave folding into a musical range.
    while bpm < 90.0 {
        bpm *= 2.0;
    }
    while bpm > MAX_BPM {
        bpm /= 2.0;
    }
    let bpm = (bpm * 10.0).round() / 10.0;
    (bpm, beat_offset, intro_start)
}

// ---------------------------------------------------------------------------
// Key
// ---------------------------------------------------------------------------

/// Krumhansl–Schmuckler major/minor key profiles (tonic-relative weights).
const MAJOR_PROFILE: [f32; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR_PROFILE: [f32; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

/// Pitch-class names (index 0 = C).
const NOTE_NAMES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];
/// Camelot code per pitch class for MAJOR keys (index 0 = C major = 8B).
const CAMELOT_MAJOR: [&str; 12] = [
    "8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B",
];
/// Camelot code per pitch class for MINOR keys (index 9 = A minor = 8A).
const CAMELOT_MINOR: [&str; 12] = [
    "5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A",
];

fn estimate_key(samples: &[f32], sr: u32) -> (String, String) {
    let n = 4096usize;
    let hop = 2048usize;
    if samples.len() < n {
        return ("C".into(), "8B".into());
    }

    // Hann window (precomputed).
    let window: Vec<f32> = (0..n)
        .map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / n as f32).cos())
        .collect();

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(n);

    // Precompute the pitch class of each FFT bin (or -1 to ignore).
    let sr_f = sr as f32;
    let mut bin_pc = vec![-1i32; n / 2];
    for (bin, slot) in bin_pc.iter_mut().enumerate().take(n / 2).skip(1) {
        let freq = bin as f32 * sr_f / n as f32;
        if freq < 55.0 || freq > 5000.0 {
            continue;
        }
        let midi = 69.0 + 12.0 * (freq / 440.0).log2();
        let pc = (midi.round() as i32).rem_euclid(12);
        *slot = pc;
    }

    let mut chroma = [0.0f32; 12];
    let mut buf: Vec<Complex<f32>> = vec![Complex::new(0.0, 0.0); n];
    let mut pos = 0;
    while pos + n <= samples.len() {
        for i in 0..n {
            buf[i].re = samples[pos + i] * window[i];
            buf[i].im = 0.0;
        }
        fft.process(&mut buf);
        for (bin, slot) in bin_pc.iter().enumerate().take(n / 2).skip(1) {
            if *slot >= 0 {
                let mag = buf[bin].norm();
                chroma[*slot as usize] += mag;
            }
        }
        pos += hop;
    }

    // Normalise the chroma vector.
    let total: f32 = chroma.iter().sum();
    if total <= 0.0 {
        return ("C".into(), "8B".into());
    }
    for c in chroma.iter_mut() {
        *c /= total;
    }

    // Correlate against all 24 rotated profiles; pick the best.
    let mut best = (0usize, true, f32::MIN); // (tonic, is_major, score)
    for tonic in 0..12usize {
        let maj = correlation(&chroma, &MAJOR_PROFILE, tonic);
        if maj > best.2 {
            best = (tonic, true, maj);
        }
        let min = correlation(&chroma, &MINOR_PROFILE, tonic);
        if min > best.2 {
            best = (tonic, false, min);
        }
    }

    let (tonic, is_major, _) = best;
    if is_major {
        (NOTE_NAMES[tonic].to_string(), CAMELOT_MAJOR[tonic].to_string())
    } else {
        (format!("{}m", NOTE_NAMES[tonic]), CAMELOT_MINOR[tonic].to_string())
    }
}

/// Pearson correlation between `chroma` and `profile` rotated so the tonic
/// aligns with `chroma[tonic]`.
fn correlation(chroma: &[f32; 12], profile: &[f32; 12], tonic: usize) -> f32 {
    let mut rotated = [0.0f32; 12];
    for i in 0..12 {
        rotated[i] = profile[(i + 12 - tonic) % 12];
    }
    let mean_c = chroma.iter().sum::<f32>() / 12.0;
    let mean_p = rotated.iter().sum::<f32>() / 12.0;
    let mut num = 0.0;
    let mut den_c = 0.0;
    let mut den_p = 0.0;
    for i in 0..12 {
        let dc = chroma[i] - mean_c;
        let dp = rotated[i] - mean_p;
        num += dc * dp;
        den_c += dc * dc;
        den_p += dp * dp;
    }
    let den = (den_c * den_p).sqrt();
    if den <= 0.0 {
        0.0
    } else {
        num / den
    }
}
