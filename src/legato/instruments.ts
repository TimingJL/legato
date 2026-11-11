import { t as tr } from '../i18n';
// Instruments available for playback. `sf` is the General MIDI soundfont name
// used by smplr (gleitz/midi-js-soundfonts).
export interface Instrument {
  id: string;
  label: string;
  sf: string;
  /** General MIDI program number (0–127), for MIDI and MusicXML export. */
  gm: number;
  /** Section, for grouping in menus. */
  group: string;
  /** Usual clef when a new part is added. */
  clef?: string;
}

export const INSTRUMENTS: Instrument[] = [
  { id: 'choir', label: tr("合唱（啊）"), sf: 'choir_aahs', gm: 52, group: tr("人聲") },
  { id: 'oohs', label: tr("人聲（喔）"), sf: 'voice_oohs', gm: 53, group: tr("人聲") },
  { id: 'piano', label: tr("鋼琴"), sf: 'acoustic_grand_piano', gm: 0, group: tr("鍵盤") },
  { id: 'organ', label: tr("管風琴"), sf: 'church_organ', gm: 19, group: tr("鍵盤") },
  { id: 'violin', label: tr("小提琴"), sf: 'violin', gm: 40, group: tr("弦樂") },
  { id: 'viola', label: tr("中提琴"), sf: 'viola', gm: 41, group: tr("弦樂"), clef: 'alto' },
  { id: 'cello', label: tr("大提琴"), sf: 'cello', gm: 42, group: tr("弦樂"), clef: 'bass' },
  { id: 'contrabass', label: tr("低音提琴"), sf: 'contrabass', gm: 43, group: tr("弦樂"), clef: 'bass' },
  { id: 'strings', label: tr("弦樂團"), sf: 'string_ensemble_1', gm: 48, group: tr("弦樂") },
  { id: 'harp', label: tr("豎琴"), sf: 'orchestral_harp', gm: 46, group: tr("弦樂") },
  { id: 'guitar', label: tr("木吉他"), sf: 'acoustic_guitar_nylon', gm: 24, group: tr("弦樂") },
  { id: 'bass', label: tr("電貝斯"), sf: 'electric_bass_finger', gm: 33, group: tr("弦樂"), clef: 'bass' },
  { id: 'flute', label: tr("長笛"), sf: 'flute', gm: 73, group: tr("木管") },
  { id: 'oboe', label: tr("雙簧管"), sf: 'oboe', gm: 68, group: tr("木管") },
  { id: 'clarinet', label: tr("單簧管"), sf: 'clarinet', gm: 71, group: tr("木管") },
  { id: 'bassoon', label: tr("低音管"), sf: 'bassoon', gm: 70, group: tr("木管"), clef: 'bass' },
  { id: 'altosax', label: tr("中音薩克斯風"), sf: 'alto_sax', gm: 65, group: tr("木管") },
  { id: 'tenorsax', label: tr("次中音薩克斯風"), sf: 'tenor_sax', gm: 66, group: tr("木管") },
  { id: 'trumpet', label: tr("小號"), sf: 'trumpet', gm: 56, group: tr("銅管") },
  { id: 'horn', label: tr("法國號"), sf: 'french_horn', gm: 60, group: tr("銅管") },
  { id: 'trombone', label: tr("長號"), sf: 'trombone', gm: 57, group: tr("銅管"), clef: 'bass' },
  { id: 'tuba', label: tr("低音號"), sf: 'tuba', gm: 58, group: tr("銅管"), clef: 'bass' },
  { id: 'drums', label: tr("爵士鼓"), sf: '', gm: 0, group: tr("打擊"), clef: 'perc' },
  { id: 'timpani', label: tr("定音鼓"), sf: 'timpani', gm: 47, group: tr("打擊"), clef: 'bass' },
  { id: 'xylophone', label: tr("木琴"), sf: 'xylophone', gm: 13, group: tr("打擊") },
  { id: 'marimba', label: tr("馬林巴"), sf: 'marimba', gm: 12, group: tr("打擊") },
  { id: 'glockenspiel', label: tr("鐵琴"), sf: 'glockenspiel', gm: 9, group: tr("打擊") },
  { id: 'vibraphone', label: tr("顫音琴"), sf: 'vibraphone', gm: 11, group: tr("打擊") },
];

export const DEFAULT_INSTRUMENT = 'piano';

export function findInstrument(id: string): Instrument | undefined {
  const key = id.trim().toLowerCase();
  return INSTRUMENTS.find((i) => i.id === key || i.label === id.trim() || i.label === tr(id.trim()));
}

/** Instruments grouped by section, in list order. */
export function instrumentGroups(): [string, Instrument[]][] {
  const out = new Map<string, Instrument[]>();
  for (const i of INSTRUMENTS) {
    if (!out.has(i.group)) out.set(i.group, []);
    out.get(i.group)!.push(i);
  }
  return [...out];
}
