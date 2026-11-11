// Interface language. The Chinese text in the code is the key; other languages
// look it up in their dictionary (en.ts) and fall back to the Chinese.
//
//   t('分享這份譜')                       → "Share this score" in English
//   t('第 {n} 小節', { n: 3 })            → "Measure 3"
//
// The language is fixed for a page load (tables of labels are built when the
// app starts); changing it saves the choice and reloads.
import { en } from './en';

export type Lang = 'zh' | 'en';

const KEY = 'legato:lang';

// Browser globals, reached loosely so this file also typechecks in the Node
// build (the recognition server imports score checks, which import this).
const host = globalThis as typeof globalThis & {
  document?: { documentElement: { lang: string } };
  localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  navigator?: { languages?: readonly string[]; language?: string };
  location?: { reload(): void };
};

function detect(): Lang {
  try {
    const saved = host.localStorage?.getItem(KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {
    /* storage unavailable */
  }
  const nav = host.navigator;
  if (!nav) return 'zh';
  const prefs = nav.languages?.length ? nav.languages : [nav.language];
  return prefs.some((l) => /^zh\b/i.test(l ?? '')) ? 'zh' : 'en';
}

export const lang: Lang = detect();
if (host.document) host.document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';

const missing = new Set<string>();

export function t(key: string, vars?: Record<string, unknown>): string {
  let s = key;
  if (lang === 'en') {
    const hit = en[key];
    if (hit !== undefined) s = hit;
    else if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV && !missing.has(key)) {
      missing.add(key);
      console.warn('[i18n] no English for:', key);
    }
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

export function setLang(next: Lang) {
  try {
    host.localStorage?.setItem(KEY, next);
  } catch {
    /* storage unavailable */
  }
  if (next !== lang) host.location?.reload();
}
