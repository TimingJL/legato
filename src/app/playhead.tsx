// Beat position while the score or the metronome is running.
// Kept out of App so a new beat re-renders only the components that show it.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export type Playhead = { measure: number; beat: number };

const PlayheadContext = createContext<Playhead | null>(null);

export function PlayheadProvider({
  active,
  read,
  children,
}: {
  active: boolean;
  read: () => Playhead | null;
  children: ReactNode;
}) {
  const readRef = useRef(read);
  readRef.current = read;
  const [place, setPlace] = useState<Playhead | null>(null);
  useEffect(() => {
    if (!active) {
      setPlace(null);
      return;
    }
    let frame = 0;
    const tick = () => {
      const next = readRef.current();
      // A null reading (the audio clock is not ready yet) keeps the last beat.
      if (next) setPlace((prev) => (prev && prev.measure === next.measure && prev.beat === next.beat ? prev : next));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return <PlayheadContext.Provider value={place}>{children}</PlayheadContext.Provider>;
}

export function usePlayhead(): Playhead | null {
  return useContext(PlayheadContext);
}
