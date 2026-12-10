// Run every test in Chinese, whatever the machine's language: messages are
// compared word for word, and CI machines default to English.
const KEY = 'legato:lang';
const g = globalThis as { localStorage?: Storage };
if (g.localStorage) {
  g.localStorage.setItem(KEY, 'zh');
} else {
  const store = new Map<string, string>([[KEY, 'zh']]);
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}
