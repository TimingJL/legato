// Instruments available for playback. `sf` is the General MIDI soundfont name
// used by smplr (gleitz/midi-js-soundfonts).
export interface Instrument {
  id: string;
  label: string;
  sf: string;
  /** Section, for grouping in menus. */
  group: string;
  /** Usual clef when a new part is added. */
  clef?: string;
}

export const INSTRUMENTS: Instrument[] = [
  { id: 'choir', label: '合唱（啊）', sf: 'choir_aahs', group: '人聲' },
  { id: 'oohs', label: '人聲（喔）', sf: 'voice_oohs', group: '人聲' },
  { id: 'piano', label: '鋼琴', sf: 'acoustic_grand_piano', group: '鍵盤' },
  { id: 'organ', label: '管風琴', sf: 'church_organ', group: '鍵盤' },
  { id: 'violin', label: '小提琴', sf: 'violin', group: '弦樂' },
  { id: 'viola', label: '中提琴', sf: 'viola', group: '弦樂', clef: 'alto' },
  { id: 'cello', label: '大提琴', sf: 'cello', group: '弦樂', clef: 'bass' },
  { id: 'contrabass', label: '低音提琴', sf: 'contrabass', group: '弦樂', clef: 'bass' },
  { id: 'strings', label: '弦樂團', sf: 'string_ensemble_1', group: '弦樂' },
  { id: 'harp', label: '豎琴', sf: 'orchestral_harp', group: '弦樂' },
  { id: 'guitar', label: '木吉他', sf: 'acoustic_guitar_nylon', group: '弦樂' },
  { id: 'bass', label: '電貝斯', sf: 'electric_bass_finger', group: '弦樂', clef: 'bass' },
  { id: 'flute', label: '長笛', sf: 'flute', group: '木管' },
  { id: 'oboe', label: '雙簧管', sf: 'oboe', group: '木管' },
  { id: 'clarinet', label: '單簧管', sf: 'clarinet', group: '木管' },
  { id: 'bassoon', label: '低音管', sf: 'bassoon', group: '木管', clef: 'bass' },
  { id: 'altosax', label: '中音薩克斯風', sf: 'alto_sax', group: '木管' },
  { id: 'tenorsax', label: '次中音薩克斯風', sf: 'tenor_sax', group: '木管' },
  { id: 'trumpet', label: '小號', sf: 'trumpet', group: '銅管' },
  { id: 'horn', label: '法國號', sf: 'french_horn', group: '銅管' },
  { id: 'trombone', label: '長號', sf: 'trombone', group: '銅管', clef: 'bass' },
  { id: 'tuba', label: '低音號', sf: 'tuba', group: '銅管', clef: 'bass' },
  { id: 'drums', label: '爵士鼓', sf: '', group: '打擊', clef: 'perc' },
  { id: 'timpani', label: '定音鼓', sf: 'timpani', group: '打擊', clef: 'bass' },
  { id: 'xylophone', label: '木琴', sf: 'xylophone', group: '打擊' },
  { id: 'marimba', label: '馬林巴', sf: 'marimba', group: '打擊' },
  { id: 'glockenspiel', label: '鐵琴', sf: 'glockenspiel', group: '打擊' },
  { id: 'vibraphone', label: '顫音琴', sf: 'vibraphone', group: '打擊' },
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
