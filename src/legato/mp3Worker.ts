// Encode mono float samples to MP3 off the main thread.
import { Mp3Encoder } from '@breezystack/lamejs';

const BLOCK = 1152 * 20;

self.onmessage = (e: MessageEvent<{ samples: Float32Array; sampleRate: number; kbps: number }>) => {
  const { samples, sampleRate, kbps } = e.data;
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const chunks: Uint8Array[] = [];
  const pcm = new Int16Array(BLOCK);
  let lastReport = 0;
  for (let i = 0; i < samples.length; i += BLOCK) {
    const n = Math.min(BLOCK, samples.length - i);
    for (let j = 0; j < n; j++) {
      const s = Math.max(-1, Math.min(1, samples[i + j]));
      pcm[j] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const out = encoder.encodeBuffer(n === BLOCK ? pcm : pcm.subarray(0, n));
    if (out.length) chunks.push(out.slice());
    const progress = (i + n) / samples.length;
    if (progress - lastReport >= 0.1) {
      lastReport = progress;
      self.postMessage({ progress });
    }
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(tail.slice());
  self.postMessage({ chunks });
};
