// Find loop points for a sustained sample so notes can last longer than the
// recording (the MIDI.js soundfonts are ~3 s). The loop sits in the steady
// part of the sound, starts and ends on rising zero crossings, and the pair is
// chosen so the waveform around the end matches the waveform around the start,
// which keeps the seam from clicking.

const WINDOW = 1024;
const PRE = 256; // samples compared before the seam
const POST = 1024; // samples compared after the seam
const MAX_STARTS = 6;
const MAX_ENDS = 160;

function rms(data: Float32Array, from: number, len: number): number {
  let s = 0;
  const end = Math.min(data.length, from + len);
  for (let i = from; i < end; i++) s += data[i] * data[i];
  return Math.sqrt(s / Math.max(1, end - from));
}

function risingZeroCrossings(data: Float32Array, from: number, to: number): number[] {
  const out: number[] = [];
  const a = Math.max(PRE + 1, Math.floor(from));
  const b = Math.min(data.length - POST - 1, Math.floor(to));
  for (let i = a; i < b; i++) if (data[i - 1] < 0 && data[i] >= 0) out.push(i);
  return out;
}

/** Evenly thin a list down to at most `max` items. */
function thin(list: number[], max: number): number[] {
  if (list.length <= max) return list;
  const step = list.length / max;
  return Array.from({ length: max }, (_, i) => list[Math.floor(i * step)]);
}

function seamError(data: Float32Array, start: number, end: number): number {
  let err = 0;
  for (let i = -PRE; i < POST; i++) {
    const d = data[start + i] - data[end + i];
    err += d * d;
  }
  return err;
}

export function findLoop(buffer: AudioBuffer): [number, number] | null {
  // Analyse the mix of all channels: a seam that lines up on one channel but
  // not the other still clicks.
  const sr = buffer.sampleRate;
  const data = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < ch.length; i++) data[i] += ch[i] / buffer.numberOfChannels;
  }

  // Loudness envelope → the steady part between the attack and the release.
  const env: number[] = [];
  for (let i = 0; i + WINDOW <= data.length; i += WINDOW) env.push(rms(data, i, WINDOW));
  const peak = Math.max(...env);
  if (peak === 0) return null;

  const attackEnd = Math.max(0, env.findIndex((v) => v >= 0.5 * peak));
  let releaseStart = env.length - 1;
  while (releaseStart > 0 && env[releaseStart] < 0.3 * peak) releaseStart--;

  let startTarget = Math.max((attackEnd + 1) * WINDOW + 0.15 * sr, 0.5 * sr);
  let endTarget = Math.min(releaseStart * WINDOW, data.length - 0.3 * sr);
  if (endTarget - startTarget < 0.6 * sr) {
    // No clear steady part: fall back to a conservative middle region.
    startTarget = 0.5 * sr;
    endTarget = data.length - 0.4 * sr;
    if (endTarget - startTarget < 0.6 * sr) return null;
  }

  const starts = risingZeroCrossings(data, startTarget, startTarget + 0.1 * sr).slice(0, MAX_STARTS);
  const ends = thin(risingZeroCrossings(data, endTarget - 0.3 * sr, endTarget), MAX_ENDS);
  let best: [number, number] | null = null;
  let bestErr = Infinity;
  for (const s of starts) {
    for (const e of ends) {
      if (e - s < 0.4 * sr) continue;
      const err = seamError(data, s, e);
      if (err < bestErr) {
        bestErr = err;
        best = [s, e];
      }
    }
  }
  return best ? [best[0] / sr, best[1] / sr] : null;
}
