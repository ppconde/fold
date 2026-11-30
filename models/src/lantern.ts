import type { Vec2 } from '../../src/fold/types';
import { inside } from '../build';
import { kannonBase } from './bases';

const s = kannonBase();

/** The corner triangles' legs and the strips folded behind, as a fraction of the sheet (the book draws ~3/4 of a flap). */
const A = 3 / 16;

s.together({ en: 'Fold the four outer corners in.', pt: 'Dobra os quatro cantos de fora para dentro.' }, () => {
  s.fold('corner', [0.25, 1 - A], [0.25 + A, 1], { valley: true, en: '', pt: '' });
  s.fold('corner', [0.75 - A, 1], [0.75, 1 - A], { valley: true, en: '', pt: '' });
  s.fold('corner', [0.75, A], [0.75 - A, 0], { valley: true, en: '', pt: '' });
  s.fold('corner', [0.25 + A, 0], [0.25, A], { valley: true, en: '', pt: '' });
});
s.together({ en: 'Fold the top and bottom behind.', pt: 'Dobra o topo e a base para trás.' }, () => {
  s.fold('edge', [0.25, 1 - A], [0.75, 1 - A], { valley: false, en: '', pt: '' });
  s.fold('edge', [0.75, A], [0.25, A], { valley: false, en: '', pt: '' });
});
s.together({ en: 'Fold the four corners in.', pt: 'Dobra os quatro cantos para dentro.' }, () => {
  s.fold('side', [0.25, 1 - 2 * A], [0.25 + A, 1 - A], { valley: true, en: '', pt: '' });
  s.fold('side', [0.75 - A, 1 - A], [0.75, 1 - 2 * A], { valley: true, en: '', pt: '' });
  s.fold('side', [0.75, 2 * A], [0.75 - A, A], { valley: true, en: '', pt: '' });
  s.fold('side', [0.25 + A, A], [0.25, 2 * A], { valley: true, en: '', pt: '' });
});
s.turn([0, 0, 0], { en: 'Turn the paper over.', pt: 'Vira o papel.' });

// the squash, found by searching the flat-folded states on a 1/32 grid: the strip folded behind in step 2 folds in
// half along the dash-dot line, then each corner pocket opens: its outer triangle comes off the strip and turns out
// over the slanted edge into the cap's corner. Points are in 64ths of the sheet as first seen (white side up).
const creases = s.source({} as never).creases;
const near = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
/** The crease from a to b, split off a longer one that starts at a. */
const segment = (a: Vec2, b: Vec2) => {
  const k = Object.keys(creases).find((n) => {
    const c = creases[n];
    const [from, to] = near(c.from, a) ? [c.from, c.to] : [c.to, c.from];
    const along = (to[0] - from[0]) * (b[1] - from[1]) - (to[1] - from[1]) * (b[0] - from[0]);
    return (
      near(from, a) && Math.abs(along) < 1e-9 && (b[0] - a[0]) * (to[0] - b[0]) + (b[1] - a[1]) * (to[1] - b[1]) > -1e-9
    );
  });
  if (!k) throw new Error(`No crease runs from ${a} to ${b}.`);
  const c = creases[k];
  if (!near(c.from, b) && !near(c.to, b)) s.split(k, b);
  return Object.keys(creases).find((n) =>
    [creases[n].from, creases[n].to].every((v) => near(v, a) || near(v, b))
  ) as string;
};
/** The top (k = 0) or bottom (k = 1) cap. */
const cap = (k: number, fold: { en: string; pt: string }, squashes: { en: string; pt: string }[]) => {
  /** A point in 64ths of the sheet as first seen, the bottom's turned half way round, in flat-paper coordinates. */
  const P = (x: number, y: number): Vec2 => (k ? [x / 64, 1 - y / 64] : [1 - x / 64, y / 64]);
  // the strip's layers that step 3 turned over stay with the body
  const turned = [
    [
      [16, 52],
      [28, 52],
      [22, 58],
      [16, 64]
    ],
    [
      [16, 52],
      [4, 52],
      [10, 58],
      [16, 64]
    ],
    [
      [48, 52],
      [36, 52],
      [42, 58],
      [48, 64]
    ],
    [
      [48, 52],
      [60, 52],
      [54, 58],
      [48, 64]
    ]
  ].map((q) => q.map(([x, y]) => P(x, y)));
  const y = k ? 18 / 64 : 46 / 64;
  // each cap's own name, so its squashes set only its creases
  const name = k ? 'bottom' : 'top';
  s.fold(name, k ? [0, y] : [1, y], k ? [1, y] : [0, y], {
    valley: true,
    only: (_, at) => (k ? at[1] < 12 / 64 : at[1] > 52 / 64) && !turned.some((q) => inside(at, q)),
    ...fold
  });
  // then each side's pocket opens, its flap and panel halves together
  const open = (
    [
      [
        [4, 64],
        [10, 58]
      ],
      [
        [16, 64],
        [10, 58]
      ],
      [
        [16, 64],
        [22, 58]
      ],
      [
        [28, 64],
        [22, 58]
      ]
    ] as [number, number][][]
  ).flatMap(([a, b]) => [segment(P(a[0], a[1]), P(b[0], b[1])), segment(P(64 - a[0], a[1]), P(64 - b[0], b[1]))]);
  const angles = s.angles(name);
  // the dash-dot line through each triangle that comes off the strip turns over with it: valley becomes mountain
  const flip = (n: string) =>
    [10, 22, 42, 54].some((x) => near([creases[n].from[0], creases[n].to[0]], [P(x, 64)[0], P(x, 64)[0]])) ? -1 : 1;
  squashes.forEach((text, i) => {
    const side = (n: string) => creases[n].from[0] + creases[n].to[0] < 1 === (i === 0);
    s.collapse(
      {
        ...Object.fromEntries(open.filter(side).map((n) => [n, 0])),
        ...Object.fromEntries(
          Object.keys(angles)
            .filter(side)
            .map((n) => [n, angles[n] * flip(n)])
        )
      },
      { hold: [0.4, 0.4], ...text }
    );
  });
};
cap(0, { en: 'Fold the bottom half of the top strip up.', pt: 'Dobra para cima a metade de baixo da tira de cima.' }, [
  {
    en: 'Pull the strip out from the slit and squash the pocket into a rectangle.',
    pt: 'Puxa a tira para fora a partir da fenda e espalma a bolsa num retângulo.'
  },
  { en: 'Squash the other pocket the same way.', pt: 'Espalma a outra bolsa da mesma forma.' }
]);
cap(
  1,
  { en: 'Fold the top half of the bottom strip down.', pt: 'Dobra para baixo a metade de cima da tira de baixo.' },
  [
    {
      en: 'Squash the two pockets at the bottom the same way.',
      pt: 'Espalma as duas bolsas de baixo da mesma forma.'
    },
    { en: 'And the last one. Your lantern is done.', pt: 'E a última. A tua lanterna está pronta.' }
  ]
);

export default s.source({
  id: 'lantern',
  name: { en: 'Paper lantern', pt: 'Lanterna de papel' },
  japaneseName: 'Chochin',
  category: 'objects',
  difficulty: 'easy',
  tags: ['lantern', 'chochin', 'kannon'],
  paperColor: '#C8102E',
  solve: true
});
