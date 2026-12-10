// The open score, parsed: what the text means (voices, key, tempo, the ABC
// to draw) for the way it is shown. Parsed once per change of the text or of
// concert pitch / bar numbers, and read by any component that needs it.
import { create } from 'zustand';
import { parseLegato, setTranspose, type ParseResult } from '../legato/format';
import { transposeTo, type KeyInfo } from '../legato/keys';
import { getSrc, setSrc, useLibrary } from './library';
import { useView } from './view';

interface ScoreState {
  src: string;
  parsed: ParseResult;
}

function parse(): ScoreState {
  const src = getSrc();
  const { concert, barNumbers } = useView.getState();
  return { src, parsed: parseLegato(src, { concert, barNumbers }) };
}

export const useScore = create<ScoreState>()(() => parse());

/** Parse again whenever the text or the way it is shown changes. Call once at start-up. */
export function connectScore(): () => void {
  const refresh = () => {
    const { src } = useScore.getState();
    const view = useView.getState();
    const prevView = lastView;
    lastView = view;
    if (getSrc() === src && prevView.concert === view.concert && prevView.barNumbers === view.barNumbers) return;
    useScore.setState(parse());
  };
  let lastView = useView.getState();
  useScore.setState(parse());
  const offLibrary = useLibrary.subscribe(refresh);
  const offView = useView.subscribe(refresh);
  return () => {
    offLibrary();
    offView();
  };
}

/** Move the score by semitones from its written key, within an octave either way. */
export function transposeBy(d: number): void {
  const current = useScore.getState().parsed.score.transpose;
  const next = Math.max(-12, Math.min(12, current + d));
  setSrc((s) => setTranspose(s, next));
}

/** Transpose the score to the key with pitch class `targetPc`. */
export function transposeToKey(origKey: KeyInfo, targetPc: number): void {
  setSrc((s) => setTranspose(s, transposeTo(origKey.pc, targetPc)));
}
