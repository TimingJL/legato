// Export a practice recording (MP3): the score played with Legato's own
// instruments, rendered offline in the browser, then MP3-encoded in a worker.
import { audioSource } from './export';
import { renderAudio, type VoiceMix } from './player';
import { t as tr } from '../i18n';


export interface AudioOptions {
  /** Voice indices to feature; all voices when omitted. */
  voices?: number[];
  /** What the other voices do: left out, or kept quietly in the background. */
  others: 'none' | 'soft';
  /** First and last measure (1-based, inclusive). */
  from?: number;
  to?: number;
  /** Quarter notes per minute; the score's tempo when omitted. */
  tempo?: number;
}

const SOFT = 0.25;
const KBPS = 128;

/** Scale so the loudest moment sits just under full scale (never boost more than 4×). */
function normalize(samples: Float32Array) {
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (!peak) return;
  const gain = Math.min(0.89 / peak, 4);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
}

export async function toMp3(src: string, opts: AudioOptions, onProgress?: (stage: string) => void): Promise<Blob> {
  const { score, tune, fromWhole, toWhole } = audioSource(src, opts.from, opts.to);
  const featured = new Set(opts.voices ?? score.voices.map((_, i) => i));
  const mix: VoiceMix[] = score.voices.map((v, i) => ({
    instrument: v.instrument,
    volume: featured.has(i) ? 1 : SOFT,
    muted: !featured.has(i) && opts.others === 'none',
    solo: false,
  }));

  onProgress?.(tr("載入音色並演奏中…"));
  const buffer = await renderAudio({
    tune,
    mix,
    tempo: opts.tempo ?? score.tempo,
    transpose: 0,
    fromWhole,
    toWhole,
  });
  const samples = buffer.getChannelData(0).slice();
  normalize(samples);

  onProgress?.(tr("轉成 MP3…"));
  const worker = new Worker(new URL('./mp3Worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ chunks?: Uint8Array[]; progress?: number }>) => {
        if (e.data.progress !== undefined) onProgress?.(tr("轉成 MP3… {round}%", { round: Math.round(e.data.progress * 100) }));
        if (e.data.chunks) resolve(new Blob(e.data.chunks as BlobPart[], { type: 'audio/mpeg' }));
      };
      worker.onerror = (e) => reject(new Error(e.message || tr("MP3 編碼失敗")));
      worker.postMessage({ samples, sampleRate: buffer.sampleRate, kbps: KBPS }, [samples.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
