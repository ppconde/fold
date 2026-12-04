import { describe, expect, it } from 'vitest';
import { foldedPositions, layerHeights } from '../src/fold/fold';
import { loadModel } from '../src/fold/load-model';
import type { Vec2 } from '../src/fold/types';
import { overlap } from './arrange';
import { buildFold, inside } from './build';
import { checkModel } from './check';
import { diamond, diamondSequence, foldSequence, has } from './sequence';

const entry = {
  id: 'test',
  name: { en: 'Test', pt: 'Teste' },
  category: 'bases',
  difficulty: 'easy',
  tags: [],
  paperColor: '#2E3A59'
} as const;
const text = { en: 'Fold.', pt: 'Dobra.' };

describe('foldSequence', () => {
  it('folds a sheet that is not square: a letter sheet halved, then its top corner to the middle', () => {
    const w = 8.5 / 11;
    const s = foldSequence([0, 0, 0], [w, 1]);
    s.crease('middle', [w / 2, 0], [w / 2, 1], { valley: true, hold: [0.75 * w, 0.5], ...text });
    s.fold('corner', [0, 1 - w / 2], [w / 2, 1], { valley: true, hold: [0.75 * w, 0.5], ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(src.size).toEqual([w, 1]);
    const model = loadModel(buildFold(src));
    expect(checkModel(model)).toEqual([]);
    // the corner lands on the middle line
    const corner = model.vertices.findIndex(([x, y]) => x === 0 && y === 1);
    const f = model.faces.findIndex((face) => face.includes(corner));
    const [cx, cy] = foldedPositions(model, model.steps.length - 1, 1)[f][model.faces[f].indexOf(corner)];
    expect(cx).toBeCloseTo(w / 2);
    expect(cy).toBeCloseTo(1 - w / 2);
  });

  it('turns one valley fold into one valley crease and a held point', () => {
    const s = foldSequence();
    s.fold('middle', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(src.creases).toEqual({ middle1: { from: [0.5, 0], to: [0.5, 1], assignment: 'V' } });
    expect(src.steps).toEqual([{ fold: { middle1: 180 }, hold: [0.75, 0.5], ...text, stack: expect.any(Array) }]);
  });

  it('holds the point it was given, not the middle of the piece under it (which a later crease may cross)', () => {
    const s = foldSequence();
    s.fold('middle', [0.5, 0], [0.5, 1], { valley: true, hold: [0.9, 0.2], ...text });
    expect(s.source({ ...entry, tags: [] }).steps[0].hold).toEqual([0.9, 0.2]);
  });

  it('creases both layers of a two-layer fold, valley on one and mountain on the flipped one', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.fold('quarter', [0, 0.5], [1, 0.5], { valley: true, ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(Object.values(s.angles('quarter')).sort()).toEqual([-180, 180]);
    expect(
      Object.keys(s.angles('quarter'))
        .map((k) => src.creases[k].assignment)
        .sort()
    ).toEqual(['M', 'V']);
    expect(checkModel(loadModel(buildFold(src)))).toEqual([]);
  });

  it('makes a fold toward the viewer a mountain crease once the paper is turned white side up', () => {
    const s = diamondSequence();
    s.fold('diagonal', diamond(2, 0), diamond(0, 0), { valley: true, hold: diamond(1, 0.5), ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(src.creases.diagonal1.assignment).toBe('M');
    expect(src.steps[0].rotation).toEqual([0, 180, 45]);
  });

  it('folds only the tagged pieces when asked', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, tag: 'flap', hold: [0.75, 0.5], ...text });
    s.fold('corner', [0.6, 1], [1, 0.6], { valley: true, only: (t) => t.includes('flap'), ...text });
    expect(Object.keys(s.angles('corner'))).toHaveLength(1);
  });

  it("names a fold's creases with the parts a later fold split off them", () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.split('half1', [0.5, 0.5]);
    expect(s.angles('half')).toEqual({ half1: 180, 'half1.2': 180 });
  });

  it('turns a flap over a crease it already has, like a page, and back the other way', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, tag: 'flap', hold: [0.75, 0.5], ...text });
    const flap = (t: string[]) => t.includes('flap');
    expect(() => s.fold('back', [0.5, 1], [0.5, 0], { valley: false, only: flap, ...text })).toThrow(
      'Fold back turns a flap through the paper at half1.'
    );
    s.fold('back', [0.5, 1], [0.5, 0], { valley: true, only: flap, ...text });
    s.fold('under', [0.5, 0], [0.5, 1], { valley: false, only: flap, ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(src.steps.map((st) => st.fold)).toEqual([{ half1: 180 }, { half1: 0 }, { half1: -180 }]);
    expect(checkModel(loadModel(buildFold(src)))).toEqual([]);
  });

  it('lets a reverse fold relabel the crease a pre-crease made, as if it had made it', () => {
    const build = (precrease: boolean) => {
      const s = foldSequence();
      s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
      if (precrease) s.crease('pre', [0.5, 0.6], [0.9, 1], { valley: true, hold: [0.75, 0.3], ...text });
      // inside reverse fold of the top corner: the layer nearer the viewer folds one way, the far one the other
      s.fold('tip', [0.5, 0.6], [0.9, 1], {
        valley: (_, [x]) => x > 0.5,
        over: true,
        tuck: true,
        hold: [0.75, 0.3],
        ...text
      });
      return s.source({ ...entry, tags: [] });
    };
    const senses = (src: ReturnType<typeof build>) =>
      Object.values(src.creases)
        .filter((c) => c.assignment !== 'F')
        .map((c) => `${c.from.map((v) => v.toFixed(3))}→${c.to.map((v) => v.toFixed(3))} ${c.assignment}`)
        .sort();
    const [plain, pre] = [build(false), build(true)];
    expect(Object.keys(pre.steps[2].fold ?? {}).every((k) => k.startsWith('pre') || k.startsWith('half'))).toBe(true);
    expect(senses(pre)).toEqual(senses(plain));
  });

  it('refuses a reverse fold that swings over without tucking in, and a tuck in a model the solver skips', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    const tip = { valley: (_: string[], [x]: Vec2) => x > 0.5, over: true, hold: [0.75, 0.3] as Vec2, ...text };
    expect(() => s.fold('tip', [0.5, 0.6], [0.9, 1], tip)).toThrow(/swings over \(over\) without tucking in/);
    s.fold('tip', [0.5, 0.6], [0.9, 1], { ...tip, tuck: true });
    expect(() => buildFold(s.source({ ...entry, tags: [] }))).toThrow(/test step 2 tucks, which needs solve: true/);
  });

  it('makes a reverse fold of a two-layer flap one the player knows (its new creases share a sign)', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.fold('tip', [0.5, 0.6], [0.9, 1], {
      valley: (_, [x]) => x > 0.5,
      over: true,
      tuck: true,
      hold: [0.75, 0.3],
      ...text
    });
    const model = loadModel(buildFold(s.source({ ...entry, tags: [], solve: true })));
    expect(Object.values(model.steps[2].angles).filter((a, e) => a && !model.steps[1].angles[e])).toEqual([180, 180]);
    expect([1, 2].map((k) => model.steps[k].kind === 'reverse')).toEqual([false, true]);
  });

  it('turns a two-layer flap back over both its hinges', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.fold('quarter', [0, 0.5], [1, 0.5], { valley: true, tag: 'flap', ...text });
    s.fold('back', [1, 0.5], [0, 0.5], { valley: true, only: (t) => t.includes('flap'), ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(Object.values(src.steps[2].fold ?? {})).toEqual([0, 0]);
    expect(checkModel(loadModel(buildFold(src)))).toEqual([]);
  });

  it('names the mistake for a fold that misses the paper or a hold on a moving piece', () => {
    const s = foldSequence();
    expect(() => s.fold('none', [2, 0], [2, 1], { valley: true, ...text })).toThrow("Fold none doesn't fold anything.");
    expect(() => s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.25, 0.5], ...text })).toThrow(
      'Fold half holds a point that is not on a piece that stays still.'
    );
  });

  it('stacks a valley fold on top of the held paper, and a mountain fold under it', () => {
    for (const valley of [true, false]) {
      const s = foldSequence();
      s.fold('half', [0.5, 0], [0.5, 1], { valley, hold: [0.75, 0.5], ...text });
      const model = loadModel(buildFold(s.source({ ...entry, tags: [] })));
      const held = model.steps[1].fixedFace;
      const flap = 1 - held;
      expect(layerHeights(model, 1)[flap]).toBe(valley ? 1 : 0);
      expect(layerHeights(model, 1)[held]).toBe(valley ? 0 : 1);
    }
  });

  it('turns a two-layer flap over as one, reversing it on top of the stack', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.25], ...text });
    s.fold('quarter', [0, 0.5], [1, 0.5], { valley: true, ...text });
    const model = loadModel(buildFold(s.source({ ...entry, tags: [] })));
    // four distinct layers, the held quarter at the bottom
    expect([...layerHeights(model, 2)].sort()).toEqual([0, 1, 2, 3]);
    expect(layerHeights(model, 2)[model.steps[2].fixedFace]).toBe(0);
    expect(checkModel(model)).toEqual([]);
  });

  it('keeps two tips that share no unmoved crease from passing through each other', () => {
    // fold in half, then fold the free corner through both layers (the old engine let the tips cross)
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.fold('corner', [0.7, 1], [1, 0.7], { valley: true, ...text });
    expect(checkModel(loadModel(buildFold(s.source({ ...entry, tags: [] }))))).toEqual([]);
  });

  it('writes faceOrders only where the stacking changes', () => {
    const s = foldSequence();
    s.fold('half', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    s.turn([0, 180, 0], text);
    const frames = buildFold(s.source({ ...entry, tags: [] })).file_frames;
    expect(frames[0].faceOrders).toHaveLength(1);
    expect(frames[1]).not.toHaveProperty('faceOrders');
  });

  it('carries a valley flap over the paper it lands on, even when a thicker stack lies elsewhere', () => {
    // a thick strip on the left, then a corner folded on the thin right side (once through one layer, once through two)
    for (const halved of [false, true]) {
      const s = foldSequence();
      if (halved) s.fold('half', [0, 0.5], [1, 0.5], { valley: true, hold: [0.8, 0.25], ...text });
      for (const x of [0.3, 0.45, 0.55])
        s.fold(`strip${x}`, [x, 0], [x, 1], { valley: true, hold: [0.8, 0.25], ...text });
      s.fold('corner', halved ? [1, 0.25] : [1, 0.2], halved ? [0.75, 0] : [0.8, 0], { valley: true, ...text });
      const model = loadModel(buildFold(s.source({ ...entry, tags: [] })));
      const last = model.steps.length - 1;
      for (const t of [0.1, 0.3, 0.5, 0.7, 0.85, 0.9]) {
        // no turn: the table is z = 0, and a valley fold only ever rises off it
        const lowest = Math.min(...foldedPositions(model, last, t).flatMap((face) => face.map((p) => p[2])));
        expect(lowest).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it('creases and unfolds in one step: the crease peaks short of flat and ends flat', () => {
    const s = foldSequence();
    s.crease('middle', [0.5, 0], [0.5, 1], { valley: true, hold: [0.75, 0.5], ...text });
    const src = s.source({ ...entry, tags: [] });
    expect(src.steps[0].fold).toEqual({ middle1: 0 });
    expect(src.steps[0].path?.[0].middle1).toBeGreaterThan(170);
    expect(checkModel(loadModel(buildFold(src)))).toEqual([]);
  });

  it('collapses fold-and-unfold creases into a square base that passes every check', () => {
    const s = foldSequence();
    for (const [name, p, q] of [
      ['d', [0, 0], [1, 1]],
      ['e', [1, 0], [0, 1]],
      ['v', [0.5, 0], [0.5, 1]],
      ['h', [0, 0.5], [1, 0.5]]
    ] as const)
      s.crease(name, [...p], [...q], { valley: name === 'd' || name === 'e', hold: [0.9, 0.2], ...text });
    s.collapse({ d1: 180, e1: 0, v1: -180, h1: -180 }, { hold: [0.6, 0.1], ...text });
    const src = s.source({ ...entry, tags: [], solve: true });
    const model = loadModel(buildFold(src));
    expect(model.steps[5].path.length).toBeGreaterThan(0);
    expect(checkModel(model)).toEqual([]);
  });

  it('marks creases without a step, flat, for a collapse to set', () => {
    const s = foldSequence();
    s.mark('m', [0.5, 0], [0.5, 1], { valley: true, ...text });
    expect(s.source({ ...entry, tags: [] }).steps).toEqual([]);
    expect(Object.keys(s.source({ ...entry, tags: [] }).creases)).toEqual(['m1']);
    s.collapse({ m1: 180 }, { hold: [0.75, 0.5], ...text });
    // a collapse's layer order comes from its motion (solve); unsolved, the flap's stack is arbitrary
    expect(checkModel(loadModel(buildFold(s.source({ ...entry, tags: [], solve: true }))))).toEqual([]);
  });

  it('orders faces that land exactly on each other through a many-layer fold', () => {
    const model = loadModel(buildFold(snailOpening().source({ ...entry, tags: [], solve: true })));
    expect(checkModel(model)).toEqual([]);
  });

  it('tucks the flaps a collapse swings outside in between the layers they passed, on either side', () => {
    // the Snail's square base: squash the front flap, turn over, then the back one (on rigid paper a corner
    // turned behind like a page, then the pocket opened). The back squash's flaps overshoot both ways: the corner's
    // bottom half lands below the layers behind, the rest over the outside layer; all of it belongs between them
    const s = snailOpening();
    s.collapse(
      { upright1: 0, 'across1.2.3': 0, 'across1.2.2': 0, mid3: -180, mid4: -180 },
      { hold: diamond(0.8, -0.6), ...text }
    );
    s.turn([0, 0, 45], text);
    s.collapse({ mid1: -180, mid2: 180 }, { hold: diamond(0.8, -0.6), ...text });
    const flaps = (_: string[], [x, y]: Vec2) => x > 0.5 && (y < 0.5 || x > y);
    const outside = (_: string[], [x, y]: Vec2) => x < 0.5 && y < 0.5;
    const behind = (_: string[], [x, y]: Vec2) => y > 0.5 && (x < 0.5 || y > x);
    s.collapse(
      { 'upright1.2': 0, across1: 0, 'across1.2': 0, mid1: -180, mid2: 180 },
      { hold: diamond(0.8, -0.6), ...text, tuck: { layers: [outside, behind], flaps: [flaps, () => false] } }
    );
    const model = loadModel(buildFold(s.source({ ...entry, tags: [], solve: true })));
    expect(checkModel(model)).toEqual([]);
    // the left corner's bottom half lies between the two halves of the bottom layer, as the front squash's does
    const face = (pick: (x: number, y: number) => boolean) => model.faceCentroids.findIndex(([x, y]) => pick(x, y));
    const corner = face((x, y) => x - y > 0.5 && x + y < 1);
    const [near, far] = [face((x, y) => x < 0.5 && x + y < 1), face((x, y) => x > 0.5 && x - y < 0.5 && x + y < 1)];
    const h = layerHeights(model, model.steps.length - 1);
    expect((h[corner] - h[near]) * (h[corner] - h[far])).toBeLessThan(0);
  });
});

/** The Snail's opening: corners to the middle, in half twice, then the squash's lines. */
function snailOpening() {
  const d = diamond;
  const flat = (x: number, y: number): Vec2 => [(2 - x + y) / 2, (x + y) / 2];
  const s = diamondSequence();
  s.crease('across', d(2, 0), d(0, 0), { valley: true, hold: d(1, 0.5), ...text });
  s.crease('upright', d(1, -1), d(1, 1), { valley: true, hold: d(1.5, 0), ...text });
  s.together(text, () => {
    s.fold('sideL', d(0.5, -0.5), d(0.5, 0.5), { valley: true, hold: d(1, 0), ...text });
    s.fold('sideR', d(1.5, 0.5), d(1.5, -0.5), { valley: true, ...text });
  });
  s.split('across1', flat(0.5, 0));
  s.split('across1.2', flat(1.5, 0));
  s.fold('half', d(0, 0), d(2, 0), { valley: true, hold: d(1, -0.5), ...text });
  s.split('upright1', flat(1, 0));
  s.fold('quarter', d(1, 0), d(1, -1), { valley: true, hold: d(0.75, -0.5), ...text });
  s.split('across1.2', flat(1, 0));
  s.mark('mid', d(0.5, -0.5), d(1, 0), { valley: true, ...text });
  return s;
}

describe('slit', () => {
  /** Slit the left half of the middle line, then fold the top-left corner over x = 0.25. */
  const slitThenFold = () => {
    const s = foldSequence();
    s.slit('cut', [0, 0.5], [0.5, 0.5], text);
    s.fold('corner', [0.25, 0], [0.25, 1], {
      valley: true,
      only: (_, at) => at[1] > 0.5,
      hold: [0.75, 0.25],
      ...text
    });
    return s.source({ ...entry, tags: [] });
  };

  it('cuts a slit crease and carries it on to the far edge as a flat line', () => {
    const src = slitThenFold();
    expect(src.creases.cut1).toEqual({ from: [0, 0.5], to: [0.5, 0.5], assignment: 'C' });
    expect(src.creases['cut-flat1']).toEqual({ from: [0.5, 0.5], to: [1, 0.5], assignment: 'F' });
    expect(src.steps[0]).toEqual({ cut: { cut1: [0, 1] }, ...text, stack: expect.any(Array) });
  });

  it('builds a model whose corner folds over without tearing the paper', () => {
    const model = loadModel(buildFold(slitThenFold()));
    // the fold's crease meets the slit at x = 0.25, splitting it in two edges
    expect(
      model.steps[1].cuts
        .flatMap((c) => [c.from, c.to])
        .map((x) => +x.toFixed(9))
        .sort()
    ).toEqual([0, 0.5, 0.5, 1]);
    expect(checkModel(model)).toEqual([]);
  });

  it('splits the cut with the slit when a reverse fold ends inside it', () => {
    const s = foldSequence();
    s.slit('cut', [0, 0.5], [0.5, 0.5], text);
    s.fold('corner', [0.125, 0], [0.125, 1], {
      valley: () => true,
      only: (_, at) => at[1] > 0.5,
      hold: [0.75, 0.25],
      ...text
    });
    const model = loadModel(buildFold(s.source({ ...entry, tags: [] })));
    const { cuts } = model.steps[1];
    expect(cuts).toHaveLength(2);
    // each half's span must match where its own vertices lie along the slit (0 to 0.5 across the paper)
    for (const c of cuts) {
      const [a, b] = model.edges[c.edge].map((v) => model.vertices[v][0] / 0.5);
      expect(c.from).toBeCloseTo(a, 9);
      expect(c.to).toBeCloseTo(b, 9);
    }
    expect(checkModel(model)).toEqual([]);
  });

  it("won't cut along a crease", () => {
    const s = foldSequence();
    s.crease('mid', [0, 0.5], [1, 0.5], { valley: true, ...text });
    expect(() => s.slit('cut', [0, 0.5], [0.5, 0.5], text)).toThrow(/Slit cut runs along crease mid1/);
  });

  it("won't cut partly along a crease", () => {
    const s = foldSequence();
    s.crease('mid', [0.25, 0.5], [1, 0.5], { valley: true, ...text });
    expect(() => s.slit('cut', [0, 0.5], [0.5, 0.5], text)).toThrow(/Slit cut runs along crease/);
  });

  it("won't cut a piece off", () => {
    const s = foldSequence();
    s.slit('cut', [0, 0.5], [1, 0.5], text);
    expect(() => loadModel(buildFold(s.source({ ...entry, tags: [] })))).toThrow(/separate pieces/);
  });
});

describe('under', () => {
  /**
   * A frame: each side strip folded in, mitred at the corners with short slits, each tucked under the strip before.
   * With `last` the top strip goes under the right one and over the left one: a pinwheel, the left strip split.
   */
  const frame = (last: 'none' | 'loop' | 'split') => {
    const s = foldSequence();
    const [w, h] = [0.2, 0.15];
    for (const [corner, tip] of [
      [
        [0, 0],
        [w, h]
      ],
      [
        [1, 0],
        [1 - w, h]
      ],
      [
        [1, 1],
        [1 - w, 1 - h]
      ],
      [
        [0, 1],
        [w, 1 - h]
      ]
    ] as [Vec2, Vec2][])
      s.slit('mitre', corner, tip, text);
    // the untagged paper within a strip, short of the corners
    const strip = (x0: number, y0: number, x1: number, y1: number) => (tags: string[], _: Vec2, o: Vec2[]) =>
      !tags.length &&
      overlap(o, [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1]
      ]).area > 1e-9;
    s.fold('l', [w, 0], [w, 1], { valley: true, tag: 'L', only: strip(0, h, w, 1 - h), hold: [0.5, 0.5], ...text });
    if (last === 'split') s.flat('lmid', [0, 0.5], [1, 0.5], has('L'));
    s.fold('b', [1, h], [0, h], { valley: true, tag: 'B', only: strip(w, 0, 1 - w, h), under: has('L'), ...text });
    s.fold('r', [1 - w, 1], [1 - w, 0], {
      valley: true,
      tag: 'R',
      only: strip(1 - w, h, 1, 1 - h),
      under: has('B'),
      ...text
    });
    if (last !== 'none')
      s.fold('t', [0, 1 - h], [1, 1 - h], { valley: true, only: strip(w, 1 - h, 1 - w, 1), under: has('R'), ...text });
    return loadModel(buildFold(s.source({ ...entry, tags: [] })));
  };
  /** Height at the end of the model of the face under paper point p. */
  const heightAt = (model: ReturnType<typeof loadModel>, p: Vec2) =>
    layerHeights(model, model.steps.length - 1)[
      model.faces.findIndex((f) =>
        inside(
          p,
          f.map((v) => model.vertices[v])
        )
      )
    ];

  it('tucks a flap under the pieces it picks, and over the rest', () => {
    const model = frame('none');
    expect(checkModel(model)).toEqual([]);
    const [l, b, r] = (
      [
        [0.1, 0.3],
        [0.5, 0.07],
        [0.9, 0.3]
      ] as Vec2[]
    ).map((p) => heightAt(model, p));
    expect(r).toBeLessThan(b);
    expect(b).toBeLessThan(l);
  });

  it('refuses layers that loop, and closes a pinwheel once a flat crease splits the flap it wraps', () => {
    expect(() => frame('loop')).toThrow(/loop; split a flap/);
    const model = frame('split');
    expect(checkModel(model)).toEqual([]);
    const [lTop, t, r, b, lBottom] = (
      [
        [0.1, 0.7],
        [0.5, 0.93],
        [0.9, 0.5],
        [0.5, 0.07],
        [0.1, 0.3]
      ] as Vec2[]
    ).map((p) => heightAt(model, p));
    expect([lTop < t, t < r, r < b, b < lBottom]).toEqual([true, true, true, true]);
  });
});
