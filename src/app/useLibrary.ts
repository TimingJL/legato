// This browser's library: save it, follow other tabs, and open a score from a share link.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { t as tr } from '../i18n';
import { actions, ensureCurrent, findShared, loadLibrary, saveLibrary, type Library } from '../legato/library';
import { hasSharedScore, scoreFromLocation, scoreFromShortLink, sharedScoreId } from '../legato/share';
import { applyTheme, type ThemeChoice } from '../legato/theme';
import type { ShareChoice } from '../components/dialogs/ShareChoiceDialog';
import type { BarNumbers } from '../legato/format';
import { BARS_KEY, LAYOUT_KEY, ZOOM_KEY, type Layout } from './preferences';
import { toast } from './uiStore';

export function useLibrary(opts: {
  lib: Library;
  setLib: Dispatch<SetStateAction<Library>>;
  theme: ThemeChoice;
  zoom: number;
  barNumbers: BarNumbers;
  layout: Layout;
  setSystemDark: (dark: boolean) => void;
}) {
  const { lib, setLib, theme, zoom, barNumbers, layout, setSystemDark } = opts;
  // Persist the library; drop a shared-link hash once it has been imported.
  const fromOtherTab = useRef(false);
  useEffect(() => {
    // Don't echo another tab's change back; with different open scores the tabs would ping-pong.
    if (fromOtherTab.current) fromOtherTab.current = false;
    else saveLibrary(lib);
  }, [lib]);
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    try {
      localStorage.setItem(ZOOM_KEY, String(zoom));
    } catch {
      /* storage unavailable */
    }
  }, [zoom]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(BARS_KEY, barNumbers);
    } catch {
      /* storage unavailable */
    }
  }, [barNumbers]);
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, String(layout));
    } catch {
      /* storage unavailable */
    }
  }, [layout]);
  // Another tab changed the library: take its data, keep this tab's open score.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'legato:library' || !e.newValue) return;
      fromOtherTab.current = true;
      setLib((mine) => {
        const theirs = loadLibrary();
        return ensureCurrent({ ...theirs, current: mine.current });
      });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  // A shared score that matches one already in the library by title: ask what to do.
  const [shareChoice, setShareChoice] = useState<ShareChoice | null>(null);
  const libRef = useRef(lib);
  libRef.current = lib;
  /** A score from a share link: add it, open the copy already here, or ask. */
  const receiveShared = (shared: string) => {
    const match = findShared(libRef.current, shared);
    if (!match) {
      setLib((l) => actions.addScore(l, l.current.projectId, shared));
      toast(tr("已把分享的譜加到你的譜庫"));
    } else if (match.same) {
      setLib((l) => actions.open(l, match.projectId, match.scoreId));
      toast(tr("這份譜已經在你的譜庫裡了，直接幫你打開"));
    } else setShareChoice({ src: shared, match });
  };
  const receiveSharedRef = useRef(receiveShared);
  receiveSharedRef.current = receiveShared;

  useEffect(() => {
    const clearHash = () =>
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    // Opening a shared link, or pasting one into an already-open tab (which only changes the hash).
    const onHash = () => {
      if (!hasSharedScore()) return;
      const reading = scoreFromLocation();
      clearHash();
      void reading.then((shared) => {
        if (shared) receiveSharedRef.current(shared);
        else toast(tr("這個分享連結打不開，可能被截斷了。請對方改傳檔案。"));
      });
    };
    onHash();
    // A short link (/s/<id>): fetch the stored score, then go back to the plain address.
    const id = sharedScoreId();
    if (id) {
      window.history.replaceState(null, '', '/' + window.location.search);
      scoreFromShortLink(id)
        .then((shared) => receiveSharedRef.current(shared))
        .catch((e: Error) => toast(tr(e.message)));
    }
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return { shareChoice, setShareChoice };
}
