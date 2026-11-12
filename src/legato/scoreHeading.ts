// Title and composer sit in the header, before the first voice. The share
// link and the LINE preview both read them from here.

export function scoreHeading(src: string): { title: string; composer: string } {
  const head = src.split(/^\s*## /m)[0] ?? '';
  const title = head.match(/^\s*#\s+(.+)$/m)?.[1]?.trim() ?? '';
  const composer = head.match(/^\s*composer\s*:\s*(.+)$/im)?.[1]?.trim() ?? '';
  return { title, composer };
}
