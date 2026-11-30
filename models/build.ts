import { type Matrix3, Vector2 } from 'three';
import { foldedPositions } from '../src/fold/fold';
import { loadModel } from '../src/fold/load-model';
import type { Vec2, Vec3 } from '../src/fold/types';
import type { ModelEntry } from '../src/models/catalog';
import { arrange, type Crease, overlap } from './arrange';
import { crossings, tradesPlaces } from './check';
import { motionOrders, solvePaths } from './solve';

/** Keyframes on the homepage's all-at-once unfold: every crease travels far, so the solver needs small steps. */
const UNFOLD_KNOTS = 59;

/** A flat piece of paper at the end of a step: its outline in paper coordinates, where it lies in the view. */
type StackPiece = { outline: Vec2[]; toView: Matrix3; frontUp: boolean };

/**
 * A reverse fold that swings its flaps over one group of `layers` as one stack, but ends tucked in: between
 * the two groups (inside whatever lies beyond the group passed), the flaps turning one way and the other
 * swapping sides of each other. Outlines on the flat sheet; each pair holds the layers whose flaps go behind,
 * then those whose flaps come forward (`layers`: what stays of them).
 */
export type Tuck<T = Vec2[]> = { layers: [T[], T[]]; flaps: [T[], T[]] };

export type SourceStep = {
  en: string;
  pt: string;
  /** Crease name → fold angle in degrees from this step on (+valley, −mountain). Unlisted creases keep their angle. */
  fold?: Record<string, number>;
  /** Angles partway through the step (crease name → degrees, evenly spaced), e.g. a fold that opens again. */
  path?: Record<string, number>[];
  /** A point (flat-paper coordinates) inside the face that stays still. */
  hold?: Vec2;
  /** Whole-model rotation from this step on, Euler XYZ in degrees. */
  rotation?: Vec3;
  /** The pieces at the end of the step, bottom to top as the viewer sees them (written by foldSequence). */
  stack?: StackPiece[];
  /** Layers that change places as the step lands (a reverse fold that swings over; written by foldSequence). */
  tuck?: Tuck;
  /** A collapse whose creases are relabelled as it lands: the layers it moves settle into the order the checks pass. */
  settle?: boolean;
  /** Slit crease name → how far along the cut its `from` and `to` ends lie (written by foldSequence's `slit`). */
  cut?: Record<string, [number, number]>;
};

export type ModelSource = Omit<ModelEntry, 'thumbnail'> & {
  paperColor: string;
  /** Collapses: solve each tearing step's path, and read the layer order off the motion (models/solve.ts). */
  solve?: boolean;
  /** The sheet's width and height when it isn't the unit square. */
  size?: Vec2;
  creases: Record<string, Crease>;
  steps: SourceStep[];
};

/** Is p inside the polygon? (even-odd ray cast) */
export function inside(p: Vec2, poly: Vec2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * FOLD faceOrders for a stack: [f, g, s] for every two faces whose pieces overlap in the view, with
 * s = +1 when f lies on the side g's normal points to. Faces of one piece lie side by side, never stacked.
 */
function faceOrdersOf(stack: StackPiece[], vertices: Vec2[], faces: number[][]): [number, number, 1 | -1][] {
  const at = faces.map((face) => {
    const poly = face.map((v) => vertices[v]);
    const c: Vec2 = [
      poly.reduce((s, p) => s + p[0], 0) / poly.length,
      poly.reduce((s, p) => s + p[1], 0) / poly.length
    ];
    const layer = stack.findIndex((piece) => inside(c, piece.outline));
    const toView = stack[layer].toView;
    const view = poly.map(([x, y]): Vec2 => {
      const p = new Vector2(x, y).applyMatrix3(toView);
      return [p.x, p.y];
    });
    return { layer, view };
  });
  const orders: [number, number, 1 | -1][] = [];
  for (let f = 0; f < faces.length; f++) {
    for (let g = f + 1; g < faces.length; g++) {
      const [a, b] = [at[f], at[g]];
      if (a.layer === b.layer || overlap(a.view, b.view).area < 1e-9) continue;
      const above = a.layer > b.layer ? 1 : -1;
      orders.push([f, g, (above * (stack[b.layer].frontUp ? 1 : -1)) as 1 | -1]);
    }
  }
  return orders;
}

/** The FOLD file for `src`, in the shape `loadModel` reads. */
export function buildFold(src: ModelSource) {
  // only the solver reads a tuck's layer order off its motion (landedOrders); without it the layers end on the wrong
  // sides of their creases
  const tucked = src.steps.findIndex((st) => st.tuck || st.settle);
  if (tucked !== -1 && !src.solve) throw new Error(`${src.id} step ${tucked + 1} tucks, which needs solve: true.`);
  const { vertices, edges, assignments, edgeCrease, faces } = arrange(src.creases, src.size);
  const angles: Record<string, number> = {};
  let orders = '[]';
  const frames = src.steps.map((step, i) => {
    const before = { ...angles };
    for (const [name, angle] of Object.entries(step.fold ?? {})) {
      if (!src.creases[name]) throw new Error(`${src.id} step ${i + 1} folds ${name}, which is not a crease.`);
      angles[name] = angle;
    }
    const held =
      step.hold &&
      faces.findIndex((f) =>
        inside(
          step.hold as Vec2,
          f.map((v) => vertices[v])
        )
      );
    if (held === -1) throw new Error(`${src.id} step ${i + 1} holds a point outside the paper.`);
    // faceOrders only where the stacking changes; the loader carries it into later steps
    const path = (step.path ?? []).map((knot) => edgeCrease.map((name) => (name && (knot[name] ?? before[name])) || 0));
    const faceOrders = !src.solve && step.stack ? faceOrdersOf(step.stack, vertices, faces) : undefined;
    const changed = faceOrders !== undefined && JSON.stringify(faceOrders) !== orders;
    if (changed) orders = JSON.stringify(faceOrders);
    // each slit edge, with how far along the cut its two vertices lie (the player traces the cut that way)
    const cut = edges.flatMap(([a, b], e) => {
      const name = edgeCrease[e];
      const span = name ? step.cut?.[name] : undefined;
      if (!name || !span) return [];
      const c = src.creases[name];
      const [dx, dy] = [c.to[0] - c.from[0], c.to[1] - c.from[1]];
      const at = (v: number) => {
        const s = ((vertices[v][0] - c.from[0]) * dx + (vertices[v][1] - c.from[1]) * dy) / (dx * dx + dy * dy);
        return +Math.max(0, Math.min(1, span[0] + (span[1] - span[0]) * s)).toFixed(6);
      };
      return [[e, at(a), at(b)]];
    });
    return {
      edges_foldAngle: edgeCrease.map((name) => (name && angles[name]) || 0),
      'foldapp:instruction': { en: step.en, pt: step.pt },
      ...(held === undefined ? {} : { 'foldapp:fixedFace': held }),
      ...(step.rotation ? { 'foldapp:rotation': step.rotation } : {}),
      ...(path.length ? { 'foldapp:path': path } : {}),
      ...(cut.length ? { 'foldapp:cut': cut } : {}),
      ...(changed ? { faceOrders } : {})
    };
  });
  const fold = {
    file_spec: 1.2,
    file_creator: 'fold.ppconde.com',
    file_title: src.name.en,
    file_classes: ['singleModel'],
    frame_classes: ['creasePattern'],
    'foldapp:paperColor': src.paperColor,
    vertices_coords: vertices,
    edges_vertices: edges,
    edges_assignment: assignments,
    faces_vertices: faces,
    file_frames: frames
  };
  if (src.solve) {
    // a collapse that settles moves with its relabelled creases held (the same pose), solved like any other;
    // at 9/10 the paper has landed, and the creases take their new labels as the layers change places
    src.steps.forEach((st, i) => {
      if (!st.settle) return;
      const frame = frames[i] as { edges_foldAngle: number[]; 'foldapp:path'?: number[][] };
      const start = frames[i - 1].edges_foldAngle;
      const held = frame.edges_foldAngle.map((a, e) => (Math.abs(a) === 180 && start[e] === -a ? -a : a));
      // creases that open from ±180 swing the other way, over the stack rather than through it (the same pose)
      const over = start.map((a, e) => (Math.abs(a) === 180 && Math.abs(held[e]) !== 180 ? -a : a));
      // solved on the steps up to this one, so earlier cuts and paths hold (their solved paths are kept)
      const upTo = {
        ...fold,
        file_frames: [
          ...frames.slice(0, i - 1),
          { ...frames[i - 1], edges_foldAngle: over },
          { ...frame, edges_foldAngle: held }
        ]
      };
      solvePaths(upTo);
      const all = [over, ...(upTo.file_frames[i]['foldapp:path'] ?? []), held];
      const at = (u: number) => {
        const x = u * (all.length - 1);
        const j = Math.min(Math.floor(x), all.length - 2);
        return all[j].map((a, e) => a + (all[j + 1][e] - a) * (x - j));
      };
      const first = at(1 / 9).map((a, e) => (over[e] !== start[e] ? over[e] : a));
      frame['foldapp:path'] = [first, ...Array.from({ length: 7 }, (_, j) => at((j + 2) / 9)), held];
    });
    solvePaths(fold);
    // a collapse that tucks: the paper lands at 9/10 and holds still while the layers change places
    src.steps.forEach((st, i) => {
      const frame = frames[i] as { edges_foldAngle: number[]; 'foldapp:path'?: number[][] };
      if (!st.tuck || st.path) return;
      const start = i ? frames[i - 1].edges_foldAngle : frame.edges_foldAngle.map(() => 0);
      const end = frame.edges_foldAngle;
      const knots = frame['foldapp:path'] ?? [];
      // the motion as nine evenly spaced knots (the solver's own, resampled), then one where nothing moves
      const at = (u: number) => {
        const all = [start, ...knots, end];
        const x = u * (all.length - 1);
        const j = Math.min(Math.floor(x), all.length - 2);
        return all[j].map((a, e) => a + (all[j + 1][e] - a) * (x - j));
      };
      frame['foldapp:path'] = [...Array.from({ length: 8 }, (_, j) => at((j + 1) / 9)), end];
    });
    // a tuck's outlines as the faces inside them
    const facesIn = (outlines: Vec2[][]) =>
      faces.flatMap((f, i) => {
        const c: Vec2 = [0, 1].map((j) => f.reduce((s, v) => s + vertices[v][j], 0) / f.length) as Vec2;
        return outlines.some((o) => inside(c, o)) ? [i] : [];
      });
    const tucks = src.steps.map(
      (st) =>
        st.tuck && {
          layers: st.tuck.layers.map(facesIn),
          flaps: st.tuck.flaps.map(facesIn)
        }
    );
    motionOrders(
      fold,
      tucks as (Tuck<number> | undefined)[],
      src.steps.map((st) => !!st.settle)
    );
  }
  // the homepage opens the finished model out all at once; finely, so the paper stays joined
  // toward the angles as the swings of tucks left them (the same pose), then the tucks' last relabel
  const swung = frames.reduce((at: number[], frame, i) => {
    const knot = frame['foldapp:path']?.at(-1);
    return frame.edges_foldAngle.map((a, e) => {
      if ((src.steps[i].tuck || src.steps[i].settle) && knot && Math.abs(a) === 180 && knot[e] === -a) return knot[e];
      return i && a === frames[i - 1].edges_foldAngle[e] ? at[e] : a;
    });
  }, []);
  const end = frames[frames.length - 1].edges_foldAngle;
  const last: { edges_foldAngle: number[]; 'foldapp:path'?: number[][]; 'foldapp:cut'?: number[][] } = {
    ...frames[frames.length - 1],
    edges_foldAngle: swung,
    'foldapp:path': undefined,
    'foldapp:cut': undefined
  };
  // the sheet the model unfolds to has every slit cut already
  const cuts = frames.flatMap((frame) => frame['foldapp:cut'] ?? []);
  const cutFirst = { edges_foldAngle: end.map(() => 0), 'foldapp:instruction': 'Cut.', 'foldapp:cut': cuts };
  solvePaths({ ...fold, file_frames: cuts.length ? [cutFirst, last] : [last] }, UNFOLD_KNOTS);
  const knots = [...(last['foldapp:path'] ?? []), ...(swung.some((a, e) => a !== end[e]) ? [swung] : [])];
  const unfold = knots.map((knot) => knot.map((a) => Math.round(a * 100) / 100));
  return markPivots(unfold.length ? { ...fold, 'foldapp:unfold': unfold } : fold);
}

/**
 * Marks the steps whose flaps turn about the edges they wrap (foldapp:pivot), so they keep to their hinges: each
 * step that isn't a reverse fold or tuck where that changes the motion and no paper then passes through or
 * changes places with other paper, sampled as checkModel samples. Elsewhere flaps lift clear of what they pass.
 */
function markPivots<F extends Parameters<typeof loadModel>[0] & { file_frames: object[] }>(fold: F): F {
  const model = loadModel(fold);
  const ts = Array.from({ length: 10 }, (_, i) => (i + 1) / 10);
  for (let k = 1; k < model.steps.length; k++) {
    const step = model.steps[k];
    if (step.kind === 'reverse' || step.landedOrders) continue;
    const tried = { ...model, steps: model.steps.map((s, i) => (i === k ? { ...s, pivot: true } : s)) };
    const plain = foldedPositions(model, k, 0.5).flat(2);
    const changed = foldedPositions(tried, k, 0.5)
      .flat(2)
      .some((x, i) => Math.abs(x - plain[i]) > 1e-9);
    if (changed && ts.every((t) => !crossings(tried, k, t).length) && !tradesPlaces(tried, k, ts).length)
      Object.assign(fold.file_frames[k - 1], { 'foldapp:pivot': true });
  }
  return fold;
}

/** The library entry for `src`. */
export function entryOf(src: ModelSource): ModelEntry {
  const { id, name, japaneseName, category, difficulty, tags } = src;
  return {
    id,
    name,
    ...(japaneseName ? { japaneseName } : {}),
    category,
    difficulty,
    tags,
    thumbnail: `/models/${id}.svg`
  };
}
