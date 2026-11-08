export const ODE_TO_JOY = `# 歡樂頌 Ode to Joy
composer: L. v. Beethoven
key: C
meter: 4/4
tempo: 96

// 四部合唱示範。每個「## 名稱」是一個聲部，
// 音符用 ABC 寫法：C D E 是一拍，E3/2 是一拍半，D/2 是半拍，D2 是兩拍。
// C 是中央 Do；加逗號低一個八度（C,），小寫高一個八度（c），c' 再高一個八度。
// 「>」開頭是上一行音符的歌詞，「|」是小節線，「|]」是結束線。

## Soprano {instrument: choir}
E E F G | G F E D | C C D E | E3/2 D/2 D2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,
E E F G | G F E D | C C D E | D3/2 C/2 C2 |]
> wir be-tre-ten feu-er-trun-ken, Himm-li-sche, dein Hei-lig-tum!

## Alto {instrument: choir}
C C C B, | B, B, C B, | G, G, B, C | C3/2 B,/2 B,2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,
C C C B, | B, B, C B, | G, G, B, C | B,3/2 A,/2 G,2 |]
> wir be-tre-ten feu-er-trun-ken, Himm-li-sche, dein Hei-lig-tum!

## Tenor {clef: bass, instrument: choir}
G, G, A, G, | D D G, G, | E E D C | G,3/2 G,/2 G,2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,
G, G, A, G, | D D G, G, | E E D C | G,3/2 F,/2 E,2 |]
> wir be-tre-ten feu-er-trun-ken, Himm-li-sche, dein Hei-lig-tum!

## Bass {clef: bass, instrument: choir}
C, C, F,, G,, | G,, G,, C, G,, | C, C, G,, C, | C,3/2 G,,/2 G,,2 |
> Freu-de, schö-ner Göt-ter-fun-ken, Toch-ter aus E-ly-si-um,
C, C, F,, G,, | G,, G,, C, G,, | C, C, G,, C, | G,,3/2 G,,/2 C,2 |]
> wir be-tre-ten feu-er-trun-ken, Himm-li-sche, dein Hei-lig-tum!
`;
