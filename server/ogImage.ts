// The picture LINE shows above a shared score: the title, and the composer
// when the score has one. 1200×630, with the words in the middle, because
// LINE crops the edges.
import { Resvg } from '@resvg/resvg-js';
import { createElement as h, type ReactElement } from 'react';
import satori from 'satori';
import { loadFont } from './ogFont.js';

export async function ogImage(title: string, composer: string): Promise<Response> {
  const shown = title || 'Legato';
  const font = await loadFont(`LEGATO${shown}${composer}`);
  const size = shown.length > 18 ? 56 : shown.length > 10 ? 72 : 88;
  const line = (style: Record<string, string | number>, text: string) =>
    h('div', { style: { display: 'flex', width: '960px', justifyContent: 'center', textAlign: 'center', ...style } }, text);
  const lines: ReactElement[] = [
    line({ fontSize: 22, letterSpacing: 8, color: '#28c8c8' }, 'LEGATO'),
    line({ fontSize: size, lineHeight: 1.25, marginTop: 28 }, shown),
  ];
  if (composer) lines.push(line({ fontSize: 28, lineHeight: 1.4, marginTop: 22, color: '#a19b91' }, composer));
  const svg = await satori(
    h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          height: '100%',
          background: '#171614',
          color: '#fbfaf7',
          fontFamily: 'Noto Sans TC',
          fontWeight: 600,
        },
      },
      ...lines,
    ),
    {
      width: 1200,
      height: 630,
      fonts: [{ name: 'Noto Sans TC', data: font, weight: 600, style: 'normal' }],
    },
  );
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
}
