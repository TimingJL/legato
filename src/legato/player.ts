// Multi-voice player: one GainNode per voice so volume/mute/solo change live.
import type { TuneObject } from 'abcjs';
import { DrumMachine, Soundfont } from 'smplr';
import { isDrums, sampleForGm } from './drums';
import { DEFAULT_INSTRUMENT, findInstrument } from './instruments';
import { findLoop } from './loop';

// Sustained instruments need their ~3 s samples looped for long notes. smplr
// can load published loop points (goldst.dev), but those seams buzz audibly
// (a short loop repeats into a 16-22 kHz comb), so we compute our own loop
// points from the decoded samples for every sustained instrument. Struck and
// plucked instruments (piano, mallets, harp, guitar) simply decay: no loop.
const PUBLISHED_LOOPS = new Set<string>();
const COMPUTED_LOOPS = new Set([
  'choir_aahs', 'voice_oohs', 'string_ensemble_1', 'clarinet',
  'oboe', 'bassoon', 'alto_sax', 'tenor_sax', 'french_horn', 'trombone', 'tuba',
  'violin', 'viola', 'cello', 'contrabass', 'church_organ', 'flute', 'trumpet',
]);

type Loop = [number, number] | null;

/** smplr keeps decoded samples on a private player; reach them for loop analysis. */
function buffersOf(font: Soundfont): Record<string, AudioBuffer | undefined> {
  return (font as unknown as { player?: { buffers?: Record<string, AudioBuffer | undefined> } }).player?.buffers ?? {};
}

/** The sample that sounds for `midi`. */
function sampleBuffer(font: Soundfont, midi: number): AudioBuffer | undefined {
  const region = font.group.regions.find((r) => midi >= (r.midiLow ?? 0) && midi <= (r.midiHigh ?? 127));
  return region?.sampleName ? buffersOf(font)[region.sampleName] : undefined;
}

function peakOf(buf: AudioBuffer | undefined): number {
  let peak = 0;
  for (let c = 0; c < (buf?.numberOfChannels ?? 0); c++) {
    const ch = buf!.getChannelData(c);
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  }
  return peak;
}

/**
 * Some MusyngKite instruments ship silent or near-silent samples at the ends of
 * their range (bassoon above G5; oboe, horn and tenor sax above C7; "oohs"
 * above A6). Those notes borrow the nearest sample that sounds, pitch-shifted.
 */
function patchSilentSamples(font: Soundfont) {
  const buffers = buffersOf(font);
  const regions = font.group.regions;
  const peaks = regions.map((r) => peakOf(r.sampleName ? buffers[r.sampleName] : undefined));
  const sorted = peaks.filter((p) => p > 0).sort((a, b) => a - b);
  if (!sorted.length) return;
  const floor = sorted[Math.floor(sorted.length / 2)] * 0.2;
  const good = regions.filter((_, i) => peaks[i] >= floor);
  if (!good.length) return;
  regions.forEach((r, i) => {
    if (peaks[i] >= floor) return;
    const near = good.reduce((a, b) => (Math.abs(b.midiPitch - r.midiPitch) < Math.abs(a.midiPitch - r.midiPitch) ? b : a));
    r.sampleName = near.sampleName;
    r.midiPitch = near.midiPitch;
  });
}

export interface VoiceMix {
  instrument: string;
  volume: number; // 0..1
  muted: boolean;
  solo: boolean;
}

interface NoteEvent {
  pitch: number;
  start: number; // whole notes
  duration: number; // whole notes
  volume: number; // 0..127
}

const LEAD_IN = 0.15; // seconds between pressing play and the first note

interface ScheduleOptions {
  tune: TuneObject;
  mix: VoiceMix[];
  tempo: number; // quarter notes per minute, already multiplied by speed
  transpose: number;
  /** Per track: semitones the written part is above concert pitch. */
  writtenOffsets?: number[];
  fromWhole?: number;
  /** Stop here (whole notes); defaults to the end of the piece. */
  toWhole?: number;
  /** Ignore pp/ff/fp…: every note at one even loudness. */
  evenDynamics?: boolean;
}

/** Loudness used for every note when dynamics are evened out (about mf). */
const EVEN_VELOCITY = 85;

export class Player {
  private ctx: BaseAudioContext | null;
  /** Rendering to a file: no live scheduler, and silent voices are not loaded. */
  private offline: boolean;
  private gains: GainNode[] = [];
  private fonts = new Map<string, Promise<Soundfont | DrumMachine>>();
  private loops = new WeakMap<Soundfont, Map<number, Loop>>();
  private active: (Soundfont | DrumMachine)[] = [];
  private endTimer: number | undefined;
  private startedAt = 0;
  private secPerWhole = 1;
  private offsetWhole = 0;
  playing = false;
  /** Bumped by every play() and stop(), so a play() that finished loading late knows it was superseded. */
  private run = 0;

  constructor(offline?: OfflineAudioContext) {
    this.ctx = offline ?? null;
    this.offline = !!offline;
  }

  /** Silent loop started inside the tap, so iOS does not suspend while samples load. */
  private keepAlive: AudioBufferSourceNode | null = null;

  private context(): BaseAudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  /**
   * Open the speakers inside the tap, before any await. iOS drops a resume()
   * that happens later (after the samples load), and the ringer switch mutes
   * Web Audio unless this is a playback session. The silent loop stays running
   * through the load; a one-shot buffer would end and iOS would suspend again.
   */
  private prime(): BaseAudioContext {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const ctx = this.context();
    if (!(ctx instanceof AudioContext)) return ctx;
    void ctx.resume();
    if (!this.keepAlive) {
      const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate / 20)), ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(ctx.destination);
      src.start();
      this.keepAlive = src;
    }
    return ctx;
  }

  /** Stop one keepalive. A newer tap may already have replaced it. */
  private hush(node: AudioBufferSourceNode | null) {
    if (!node) return;
    try {
      node.stop();
    } catch {
      /* already stopped */
    }
    try {
      node.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this.keepAlive === node) this.keepAlive = null;
  }

  private async wake() {
    const ctx = this.prime();
    if (ctx instanceof AudioContext && ctx.state === 'suspended') await ctx.resume();
    return ctx;
  }

  /** Load (and cache) the soundfont for a voice; one instance per voice + instrument. */
  private font(voice: number, instrument: string): Promise<Soundfont | DrumMachine> {
    // smplr only types live contexts, but it works on an OfflineAudioContext too.
    const ctx = this.context() as AudioContext;
    const key = `${voice}:${instrument}`;
    let p = this.fonts.get(key);
    if (!p && isDrums(instrument)) {
      // Drum kit: LinnDrum (LM-2) samples, played by General MIDI drum number.
      p = new DrumMachine(ctx, {
        instrument: 'LM-2',
        destination: this.gain(voice),
        disableScheduler: this.offline,
      }).load;
      p.catch(() => this.fonts.delete(key));
      this.fonts.set(key, p);
    }
    if (!p) {
      const sf = findInstrument(instrument)?.sf ?? findInstrument(DEFAULT_INSTRUMENT)!.sf;
      const load = new Soundfont(ctx, {
        instrument: sf,
        destination: this.gain(voice),
        loadLoopData: PUBLISHED_LOOPS.has(sf),
        disableScheduler: this.offline,
      }).load.then((f) => (patchSilentSamples(f), f));
      p = COMPUTED_LOOPS.has(sf) ? load.then((f) => (this.loops.set(f, new Map()), f)) : load;
      p.catch(() => this.fonts.delete(key));
      this.fonts.set(key, p);
    }
    return p;
  }

  /** Computed loop points for one note of a sustained instrument (cached). */
  private loopFor(font: Soundfont, midi: number): Loop {
    const cache = this.loops.get(font);
    if (!cache) return null;
    if (!cache.has(midi)) {
      const buf = sampleBuffer(font, midi);
      cache.set(midi, buf ? findLoop(buf) : null);
    }
    return cache.get(midi) ?? null;
  }

  private gain(voice: number): GainNode {
    const ctx = this.context();
    while (this.gains.length <= voice) {
      const g = ctx.createGain();
      g.connect(ctx.destination);
      this.gains.push(g);
    }
    return this.gains[voice];
  }

  /** Preload instruments so the first play does not stall. */
  preload(mix: VoiceMix[]): Promise<unknown> {
    return Promise.all(mix.map((m, i) => this.font(i, m.instrument)));
  }

  setMix(mix: VoiceMix[]) {
    const anySolo = mix.some((m) => m.solo);
    mix.forEach((m, i) => {
      const audible = !m.muted && (!anySolo || m.solo);
      const g = this.gain(i);
      g.gain.setTargetAtTime(audible ? m.volume : 0, this.context().currentTime, 0.02);
    });
  }

  /**
   * Play `tune` starting `fromWhole` whole notes in.
   * Resolves once all instruments are loaded and notes are scheduled: true, or
   * false if it was stopped or played again meanwhile.
   */
  async play(opts: ScheduleOptions & { onEnd: () => void }): Promise<boolean> {
    this.stop();
    const run = ++this.run;
    const ctx = await this.wake();
    // The start time is taken once the instruments have loaded: taken before,
    // a slow first load would leave it in the past and every note due during
    // the load would sound at once.
    const { endWhole } = await this.schedule(opts, () => ctx.currentTime + LEAD_IN, () => run === this.run);
    // Stopped, or played again, while the instruments were loading.
    if (run !== this.run) return false;
    this.playing = true;
    const remaining = (endWhole - this.offsetWhole) * this.secPerWhole;
    this.endTimer = window.setTimeout(() => {
      this.playing = false;
      this.hush(this.keepAlive);
      opts.onEnd();
    }, (LEAD_IN + remaining) * 1000 + 50);
    return true;
  }

  /** Load the instruments and schedule every note, the first at `startAt` seconds. */
  async schedule(
    opts: ScheduleOptions,
    startAt: number | (() => number),
    /** Checked once loading is done: false skips scheduling (playback was cancelled). */
    current: () => boolean = () => true,
  ): Promise<{ endWhole: number }> {
    const audio = opts.tune.setUpAudio({});
    const tracks: NoteEvent[][] = audio.tracks.map((t) =>
      (t as unknown as Array<Record<string, number | string>>)
        .filter((e) => e.cmd === 'note')
        .map((e) => ({
          pitch: Number(e.pitch),
          start: Number(e.start),
          duration: Number(e.duration),
          volume: opts.evenDynamics ? EVEN_VELOCITY : Number(e.volume),
        })),
    );

    const anySolo = opts.mix.some((m) => m.solo);
    const silent = (m: VoiceMix) => m.muted || (anySolo && !m.solo) || m.volume <= 0;
    const fonts = await Promise.all(
      opts.mix.map((m, i) => (this.offline && silent(m) ? null : this.font(i, m.instrument))),
    );
    const endWhole = Math.min(opts.toWhole ?? Infinity, audio.totalDuration);
    if (!current()) return { endWhole };
    // Samples load after the tap. Resume again so notes are scheduled on a clock
    // that is actually running (a suspended clock never reaches them).
    const live = this.context();
    if (live instanceof AudioContext && live.state !== 'running') await live.resume();
    this.setMix(opts.mix);

    this.secPerWhole = 240 / opts.tempo;
    this.offsetWhole = opts.fromWhole ?? 0;
    this.startedAt = typeof startAt === 'number' ? startAt : startAt();
    this.active = fonts.filter((f) => f !== null);

    tracks.forEach((notes, i) => {
      const font = fonts[i];
      if (!font) return;
      const shift = opts.transpose - (opts.writtenOffsets?.[i] ?? 0);
      if (font instanceof DrumMachine) {
        // Drum tracks carry General MIDI drum numbers: never transposed, no lengths.
        for (const n of notes) {
          if (n.start < this.offsetWhole - 1e-9 || n.start >= endWhole - 1e-9) continue;
          const time = this.startedAt + (n.start - this.offsetWhole) * this.secPerWhole;
          font.start({ note: sampleForGm(n.pitch), velocity: n.volume, time });
        }
        return;
      }
      const sounded = new Set<string>();
      for (const n of notes) {
        if (n.start + n.duration <= this.offsetWhole || n.start >= endWhole - 1e-9) continue;
        const startWhole = Math.max(n.start, this.offsetWhole);
        const stopWhole = Math.min(n.start + n.duration, endWhole);
        const time = this.startedAt + (startWhole - this.offsetWhole) * this.secPerWhole;
        const note = n.pitch + shift;
        // One attack per key. A duplicated pitch in a chord would retrigger
        // the same sample and the chord would not sound.
        const once = `${note}@${n.start.toFixed(6)}`;
        if (sounded.has(once)) continue;
        sounded.add(once);
        const loop = this.loopFor(font, note);
        font.start({
          note,
          velocity: n.volume,
          time,
          duration: (stopWhole - startWhole) * this.secPerWhole * 0.95,
          ...(loop ? { loop: true, loopStart: loop[0], loopEnd: loop[1] } : {}),
        });
      }
    });
    return { endWhole };
  }

  /** Sound one note briefly (while typing notes on the staff). */
  async preview(voice: number, instrument: string, midi: number) {
    const ctx = await this.wake();
    const font = await this.font(voice, instrument);
    if (font instanceof DrumMachine) font.start({ note: sampleForGm(midi), velocity: 90, time: ctx.currentTime });
    else font.start({ note: midi, velocity: 90, time: ctx.currentTime, duration: 0.45 });
    const held = this.keepAlive;
    window.setTimeout(() => this.hush(held), 600);
  }

  /** Current playback position in whole notes. */
  position(): number {
    if (!this.playing || !this.ctx) return this.offsetWhole;
    return this.offsetWhole + Math.max(0, this.ctx.currentTime - this.startedAt) / this.secPerWhole;
  }

  /** Seconds from now until the first note sounds. */
  leadIn(): number {
    return this.ctx ? Math.max(0, this.startedAt - this.ctx.currentTime) : 0;
  }

  /** The live audio context, resumed. A metronome shares it so clicks stay in time. */
  async output(): Promise<AudioContext> {
    return (await this.wake()) as AudioContext;
  }

  /** Clock of the playback in progress, or null when nothing is playing. */
  timeline(): { ctx: AudioContext; startedAt: number; secPerWhole: number; offsetWhole: number } | null {
    if (!this.playing || !(this.ctx instanceof AudioContext)) return null;
    return {
      ctx: this.ctx,
      startedAt: this.startedAt,
      secPerWhole: this.secPerWhole,
      offsetWhole: this.offsetWhole,
    };
  }

  stop() {
    this.run++; // cancels a play() still waiting for its instruments
    window.clearTimeout(this.endTimer);
    for (const f of this.active) f.stop({});
    this.active = [];
    this.playing = false;
    this.hush(this.keepAlive);
  }
}

const RENDER_HEAD = 0.3; // seconds of silence before the first note
const RENDER_TAIL = 1.5; // let the last notes ring out

/** Play `tune` into an audio buffer (mono), faster than real time. */
export async function renderAudio(opts: ScheduleOptions & { sampleRate?: number }): Promise<AudioBuffer> {
  const rate = opts.sampleRate ?? 44100;
  const audio = opts.tune.setUpAudio({});
  const from = opts.fromWhole ?? 0;
  const end = Math.min(opts.toWhole ?? Infinity, audio.totalDuration);
  const seconds = RENDER_HEAD + Math.max(0, end - from) * (240 / opts.tempo) + RENDER_TAIL;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
  await new Player(ctx).schedule(opts, RENDER_HEAD);
  return ctx.startRendering();
}
