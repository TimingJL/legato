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
  { id: 'choir', label: '合唱（啊）', sf: 'choir_aahs', gm: 52, group: '人聲' },
  { id: 'oohs', label: '人聲（喔）', sf: 'voice_oohs', gm: 53, group: '人聲' },
  { id: 'piano', label: '鋼琴', sf: 'acoustic_grand_piano', gm: 0, group: '鍵盤' },
  { id: 'organ', label: '管風琴', sf: 'church_organ', gm: 19, group: '鍵盤' },
  { id: 'violin', label: '小提琴', sf: 'violin', gm: 40, group: '弦樂' },
  { id: 'viola', label: '中提琴', sf: 'viola', gm: 41, group: '弦樂', clef: 'alto' },
  { id: 'cello', label: '大提琴', sf: 'cello', gm: 42, group: '弦樂', clef: 'bass' },
  { id: 'contrabass', label: '低音提琴', sf: 'contrabass', gm: 43, group: '弦樂', clef: 'bass' },
  { id: 'strings', label: '弦樂團', sf: 'string_ensemble_1', gm: 48, group: '弦樂' },
  { id: 'harp', label: '豎琴', sf: 'orchestral_harp', gm: 46, group: '弦樂' },
  { id: 'guitar', label: '木吉他', sf: 'acoustic_guitar_nylon', gm: 24, group: '弦樂' },
  { id: 'bass', label: '電貝斯', sf: 'electric_bass_finger', gm: 33, group: '弦樂', clef: 'bass' },
  { id: 'flute', label: '長笛', sf: 'flute', gm: 73, group: '木管' },
  { id: 'oboe', label: '雙簧管', sf: 'oboe', gm: 68, group: '木管' },
  { id: 'clarinet', label: '單簧管', sf: 'clarinet', gm: 71, group: '木管' },
  { id: 'bassoon', label: '低音管', sf: 'bassoon', gm: 70, group: '木管', clef: 'bass' },
  { id: 'altosax', label: '中音薩克斯風', sf: 'alto_sax', gm: 65, group: '木管' },
  { id: 'tenorsax', label: '次中音薩克斯風', sf: 'tenor_sax', gm: 66, group: '木管' },
  { id: 'trumpet', label: '小號', sf: 'trumpet', gm: 56, group: '銅管' },
  { id: 'horn', label: '法國號', sf: 'french_horn', gm: 60, group: '銅管' },
  { id: 'trombone', label: '長號', sf: 'trombone', gm: 57, group: '銅管', clef: 'bass' },
  { id: 'tuba', label: '低音號', sf: 'tuba', gm: 58, group: '銅管', clef: 'bass' },
  { id: 'drums', label: '爵士鼓', sf: '', gm: 0, group: '打擊', clef: 'perc' },
  { id: 'timpani', label: '定音鼓', sf: 'timpani', gm: 47, group: '打擊', clef: 'bass' },
  { id: 'xylophone', label: '木琴', sf: 'xylophone', gm: 13, group: '打擊' },
  { id: 'marimba', label: '馬林巴', sf: 'marimba', gm: 12, group: '打擊' },
  { id: 'glockenspiel', label: '鐵琴', sf: 'glockenspiel', gm: 9, group: '打擊' },
  { id: 'vibraphone', label: '顫音琴', sf: 'vibraphone', gm: 11, group: '打擊' },
];

export const DEFAULT_INSTRUMENT = 'piano';

export function findInstrument(id: string): Instrument | undefined {
  const key = id.trim().toLowerCase();
  return INSTRUMENTS.find((i) => i.id === key || i.label === id.trim());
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
