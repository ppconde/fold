import { MathUtils, type Matrix4, Vector3 } from 'three';
import { movedCreases } from '../src/fold/creases';
import { cornerKeys } from '../src/fold/cuts';
import { endsOpen, movingFaces, pathAngles, rootTransforms, treeEdges } from '../src/fold/fold';
import { loadModel } from '../src/fold/load-model';
import type { FaceOrder, Model, Vec2 } from '../src/fold/types';
import { overlap } from './arrange';
import type { Tuck } from './build';
import { crossings, interleaved, wrongSides } from './check';

type Frame = {
  edges_foldAngle: number[];
  'foldapp:path'?: number[][];
  faceOrders?: FaceOrder[];
  'foldapp:landedOrders'?: FaceOrder[];
};
type Fold = { faces_vertices: number[][]; file_frames: Frame[] };

const DEG = MathUtils.DEG2RAD;
/** Keyframes solved inside a step that moves creases which don't fold as one line. */
const KNOTS = 9;
/** Weight of staying near the straight path, against keeping the paper joined (radians vs paper units). */
const STRAIGHT = 0.02;
/** A vertex gap halfway between two knots that bridged() fills in. */
const BRIDGE = 0.01;

/** Where every vertex copy lands (3 numbers per face corner), relative to face 0. */
function corners(model: Model, T: Matrix4[]): number[] {
  const p = new Vector3();
  return model.faces.flatMap((face, f) =>
    face.flatMap((v) => p.set(model.vertices[v][0], model.vertices[v][1], 0).applyMatrix4(T[f]).toArray())
  );
}

/** Gaps between copies of each vertex: zero when the paper is joined everywhere. */
function gaps(model: Model, T: Matrix4[], step: number): number[] {
  const at = corners(model, T);
  const keys = cornerKeys(model, step);
  const first = new Map<number, number>();
  const out: number[] = [];
  let i = 0;
  model.faces.forEach((face, f) => {
    face.forEach((_, c) => {
      const j = first.get(keys[f][c]);
      if (j === undefined) first.set(keys[f][c], i);
      else for (let d = 0; d < 3; d++) out.push(at[i + d] - at[j + d]);
      i += 3;
    });
  });
  return out;
}

/** Solve A x = b (A symmetric positive definite, small) by Gaussian elimination with pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[best][c])) best = r;
    [M[c], M[best]] = [M[best], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * The angles nearest `straight` (in the moving creases `vars`) that keep the paper joined, from `guess`.
 * Levenberg–Marquardt on the vertex gaps plus a pull toward the straight path.
 */
function project(model: Model, step: number, vars: number[], straight: number[], guess: number[]): number[] {
  // only creases on the engine's tree place faces; every crease's angle is read off the folded paper
  const tree = treeEdges(model, step);
  const free = vars.filter((e) => tree.has(e));
  const residual = (a: number[]) => {
    const T = rootTransforms(model, a, step);
    return [
      ...gaps(model, T, step),
      ...vars.map((e) => {
        const angle = tree.has(e) || model.edgeFaces[e].length < 2 ? a[e] : measure(model, T, e, straight[e]);
        return STRAIGHT * (angle - straight[e]) * DEG;
      })
    ];
  };
  const cost = (r: number[]) => r.reduce((s, x) => s + x * x, 0);
  let angles = [...guess];
  let r = residual(angles);
  let damping = 1e-3;
  for (let it = 0; it < 60; it++) {
    const h = 1e-4;
    const J = free.map((e) => {
      const a = [...angles];
      a[e] += h;
      return residual(a).map((x, i) => (x - r[i]) / (h * DEG));
    });
    const JTJ = free.map((_, i) => free.map((_, j) => J[i].reduce((s, x, k) => s + x * J[j][k], 0)));
    const JTr = free.map((_, i) => J[i].reduce((s, x, k) => s + x * r[k], 0));
    // a crease flat at ±180 that the descent would push further out stays put: left in, its clamped step
    // undoes the rest of the step, and the solve crawls without settling
    const open = free.flatMap((e, i) =>
      (angles[e] >= 180 && JTr[i] < 0) || (angles[e] <= -180 && JTr[i] > 0) ? [] : [i]
    );
    let improved = false;
    while (damping < 1e6) {
      const A = open.map((i) => open.map((j) => (i === j ? JTJ[i][j] * (1 + damping) + 1e-12 : JTJ[i][j])));
      const dx = solveLinear(
        A,
        open.map((i) => -JTr[i])
      );
      const next = [...angles];
      open.forEach((i, k) => {
        const e = free[i];
        next[e] = Math.max(-180, Math.min(180, next[e] + dx[k] / DEG));
      });
      const nr = residual(next);
      if (cost(nr) < cost(r)) {
        const done = cost(r) - cost(nr) < 1e-14;
        angles = next;
        r = nr;
        damping = Math.max(1e-9, damping / 3);
        improved = !done;
        break;
      }
      damping *= 4;
    }
    if (!improved) break;
  }
  return angles;
}

/** The angle crease e makes between its faces, signed as the engine folds it, nearest `hint`. */
function measure(model: Model, T: Matrix4[], e: number, hint: number): number {
  const [f, g] = model.edgeFaces[e];
  const [a, b] = model.edges[e].map((v) => new Vector3(...model.vertices[v], 0));
  const u = b.clone().sub(a).normalize();
  const [cx, cy] = model.faceCentroids[g];
  const p = new Vector3(cx, cy, 0);
  const rel = T[f].clone().invert().multiply(T[g]);
  const w0 = p.clone().sub(a);
  w0.sub(u.clone().multiplyScalar(w0.dot(u)));
  const w1 = p.clone().applyMatrix4(rel).sub(a);
  w1.sub(u.clone().multiplyScalar(w1.dot(u)));
  const phi = Math.atan2(u.dot(w0.clone().cross(w1)), w0.dot(w1)) / DEG;
  const side = u.x * (cy - a.y) - u.y * (cx - a.x) > 0 ? 1 : -1;
  let angle = side * phi;
  while (angle - hint > 180) angle -= 360;
  while (hint - angle > 180) angle += 360;
  return Math.max(-180, Math.min(180, angle));
}

/** Largest vertex gap at angles `a` in `step`. */
const worstGap = (model: Model, a: number[], step: number) => {
  const g = gaps(model, rootTransforms(model, a, step), step);
  let worst = 0;
  for (let i = 0; i < g.length; i += 3) worst = Math.max(worst, Math.hypot(g[i], g[i + 1], g[i + 2]));
  return worst;
};

/** Give every step whose straight path tears the paper a solved path (foldapp:path). Edits `fold`. */
export function solvePaths(fold: Fold, knots = KNOTS): void {
  const model = loadModel(fold);
  for (let k = 1; k < model.steps.length; k++) {
    const frame = fold.file_frames[k - 1];
    if (frame['foldapp:path']) continue;
    const prev = model.steps[k - 1].angles;
    const end = model.steps[k].angles;
    const lerp = (s: number) => prev.map((a, e) => a + (end[e] - a) * s);
    if ([0.25, 0.5, 0.75].every((s) => worstGap(model, lerp(s), k) < 1e-9)) continue;
    // only the creases the step changes move; the rest of the paper stays as it was
    const vars = [...movedCreases(model, k)];
    const path: number[][] = [];
    let guess = prev;
    for (let i = 1; i <= knots; i++) {
      const s = i / (knots + 1);
      const shift = lerp(s).map((a, e) => a - lerp((i - 1) / (knots + 1))[e]);
      const solved = project(
        model,
        k,
        vars,
        lerp(s),
        guess.map((a, e) => a + shift[e])
      );
      // angles only matter along the spanning tree; read the rest off the folded paper, so any tree agrees
      const T = rootTransforms(model, solved, k);
      const knot = solved.map((a, e) =>
        model.assignments[e] === 'B' || model.assignments[e] === 'C'
          ? 0
          : model.edgeFaces[e].length === 2
            ? measure(model, T, e, a)
            : a
      );
      // creases that don't move stay exactly where they were, so the step highlights only what moves
      path.push(knot.map((a, e) => (end[e] === prev[e] ? prev[e] : a)));
      guess = solved;
    }
    // knots the solver couldn't join are dropped, and bridged over from the joined ones either side
    const joined = path.filter((knot) => worstGap(model, knot, k) < BRIDGE);
    frame['foldapp:path'] = bridged(model, k, vars, [prev, ...joined, end]).slice(1, -1);
  }
}

/**
 * `knots` with knots added between any two the paper tears between: where the solver jumped from one way of
 * folding to another, bisected (up to `depth` times) along the joined poses nearest the straight line.
 */
function bridged(model: Model, k: number, vars: number[], knots: number[][], depth = 6): number[][] {
  const out = [knots[0]];
  for (let i = 1; i < knots.length; i++) {
    const [a, b] = [knots[i - 1], knots[i]];
    const mid = a.map((x, e) => (x + b[e]) / 2);
    if (depth && worstGap(model, mid, k) > BRIDGE) {
      const m = project(model, k, vars, mid, mid);
      const T = rootTransforms(model, m, k);
      const knot = m.map((x, e) =>
        vars.includes(e) && model.edgeFaces[e].length === 2 ? measure(model, T, e, x) : mid[e]
      );
      out.push(...bridged(model, k, vars, [a, knot, b], depth - 1).slice(1));
    } else out.push(b);
  }
  return out;
}

const asList = (m: Map<string, 1 | -1>): FaceOrder[] =>
  [...m].flatMap(([key, s]) => {
    const [f, g] = key.split(',').map(Number);
    return f < g ? [[f, g, s] as FaceOrder] : [];
  });

/**
 * FOLD faceOrders for every step, read off the motion: two faces that lie on each other at the end of a
 * step keep their order if they moved as one; otherwise the side one approaches the other from, just before
 * the step lands, is the side it ends on; a tuck (`tucks[k - 1]` for step k) then moves its flaps inside.
 * Written only where the stacking changes. Edits `fold`.
 */
export function motionOrders(fold: Fold, tucks: (Tuck<number> | undefined)[] = [], settles: boolean[] = []): void {
  const model = loadModel(fold);
  const near = (a: Matrix4, b: Matrix4) => a.elements.every((x, i) => Math.abs(x - b.elements[i]) < 1e-7);
  let before: Matrix4[] = rootTransforms(model, model.steps[0].angles, 0);
  let orders = new Map<string, 1 | -1>();
  let last = '[]';
  for (let k = 1; k < model.steps.length; k++) {
    const E = rootTransforms(model, model.steps[k].angles, k);
    // a step that doesn't end flat (opening out) keeps the order it was given
    if (endsOpen(model, k)) {
      delete fold.file_frames[k - 1].faceOrders;
      before = E;
      continue;
    }
    // just before landing; a tuck's last stretch only relabels its creases, so just before that
    const landing = tucks[k - 1] || settles[k - 1] ? 1 - 1 / (model.steps[k].path.length + 1) : 1;
    const soon = rootTransforms(model, pathAngles(model, k, landing - 1e-3), k);
    // turns of +180° and −180° end alike: a pair only keeps its order if it also moved together on the way
    const half = rootTransforms(model, pathAngles(model, k, 0.5), k);
    const next = new Map<string, 1 | -1>();
    const p = new Vector3();
    for (let g = 0; g < model.faces.length; g++) {
      const toG = E[g].clone().invert();
      const G = model.faces[g].map((v) => model.vertices[v]);
      for (let f = 0; f < model.faces.length; f++) {
        if (f === g) continue;
        const rel = toG.clone().multiply(E[f]);
        const F = model.faces[f].map((v): [number, number, number] => {
          p.set(model.vertices[v][0], model.vertices[v][1], 0).applyMatrix4(rel);
          return [p.x, p.y, p.z];
        });
        if (F.some((v) => Math.abs(v[2]) > 1e-6)) continue;
        const { area, centre } = overlap(
          F.map((v): Vec2 => [v[0], v[1]]),
          G
        );
        if (area < 1e-9) continue;
        const key = `${f},${g}`;
        const kept = orders.get(key);
        const same =
          near(before[g].clone().invert().multiply(before[f]), rel) &&
          near(half[g].clone().invert().multiply(half[f]), rel);
        if (same && kept) {
          next.set(key, kept);
          continue;
        }
        // the shared point on each face, just before landing
        const onG = new Vector3(centre[0], centre[1], 0);
        const onF = onG.clone().applyMatrix4(rel.clone().invert());
        const pf = onF.applyMatrix4(soon[f]);
        const pg = onG.clone().applyMatrix4(soon[g]);
        const normal = new Vector3(0, 0, 1).transformDirection(soon[g]);
        const d = pf.sub(pg).dot(normal);
        if (!(Math.abs(d) >= 1e-9)) {
          throw new Error(
            `Step ${k}: faces ${f} and ${g} (at ${model.faceCentroids[f].map((x) => x.toFixed(3))} and ${model.faceCentroids[g].map((x) => x.toFixed(3))}) land together; their order is unknown.`
          );
        }
        next.set(key, d > 0 ? 1 : -1);
      }
    }
    const tuck = tucks[k - 1];
    if (tuck || settles[k - 1]) {
      // the stack as the paper lands, before the layers change places (the player blends through it)
      fold.file_frames[k - 1]['foldapp:landedOrders'] = asList(next);
      if (tuck) tuckIn(next, tuck, orders, before, E);
      // the faces it moves, and those either side of a crease it only relabels
      else {
        const [a, b] = [model.steps[k - 1].angles, model.steps[k].angles];
        const relabelled = a.flatMap((x, e) => (Math.abs(x) === 180 && b[e] === -x ? model.edgeFaces[e] : []));
        settle(fold, k, next, new Set([...movingFaces(model, k), ...relabelled]));
      }
    }
    orders = next;
    before = E;
    const list = asList(next);
    const json = JSON.stringify(list);
    if (json !== last) fold.file_frames[k - 1].faceOrders = list;
    else delete fold.file_frames[k - 1].faceOrders;
    last = json;
  }
}

/** Pairs a settling step may reorder: the search below tries every order, so it stays small. */
const SETTLE_PAIRS = 12;

/**
 * Settle a collapse's moving faces into the stacking that passes the checks: each pair with a moving face
 * takes the order that leaves no layers crossing, no fold on its wrong side and no faces through each other,
 * trying every combination (the first found wins). Edits `orders`.
 */
function settle(fold: Fold, k: number, orders: Map<string, 1 | -1>, moving: ReadonlySet<number>): void {
  const keys = [...orders.keys()].filter((key) => {
    const [f, g] = key.split(',').map(Number);
    return f < g && (moving.has(f) || moving.has(g));
  });
  if (keys.length > SETTLE_PAIRS)
    throw new Error(
      `Step ${k} settles ${keys.length} pairs of faces; more than ${SETTLE_PAIRS} is too many to search.`
    );
  const frame = fold.file_frames[k - 1];
  const landed = keys.map((key) => orders.get(key) as 1 | -1);
  const set = (mask: number) =>
    keys.forEach((key, i) => {
      const [f, g] = key.split(',');
      const s = (((mask >> i) & 1 ? -1 : 1) * landed[i]) as 1 | -1;
      // the order read against the other face flips with it
      const back = orders.get(`${g},${f}`);
      if (back) orders.set(`${g},${f}`, (back * s * (orders.get(key) as number)) as 1 | -1);
      orders.set(key, s);
    });
  for (let mask = 0; mask < 1 << keys.length; mask++) {
    set(mask);
    frame.faceOrders = asList(orders);
    try {
      const m = loadModel(fold);
      if (!interleaved(m, k).length && !wrongSides(m, k).length && !crossings(m, k, 1).length) return;
    } catch {
      // the orders contradict each other: not a stacking
    }
  }
  throw new Error(`Step ${k}: no stacking of the faces it moves passes the checks.`);
}

/**
 * Move a tuck's flaps inside, between its two groups of `layers` (see `Tuck`): each flap face ends below every
 * still face it lands on that lay above the groups' middle when the step began, and above the rest, as a
 * reverse fold's point goes up between the layers of the body. Flaps that turn opposite ways swap sides of each
 * other. `before`/`was`: the previous step's orders and face transforms; `now`: this step's. Edits `orders`.
 */
function tuckIn(
  orders: Map<string, 1 | -1>,
  { layers, flaps }: Tuck<number>,
  before: Map<string, 1 | -1>,
  was: Matrix4[],
  now: Matrix4[]
): void {
  // an order is relative to the face it is read against; turn it into "f above g" with that face's facing
  const facing = (T: Matrix4) => Math.sign(T.elements[10]);
  // where each face lay in the stack as the step began: the longest chains of faces over and under it, as the
  // share of the stack above it (a face over another always has the smaller share)
  const over = new Map<number, number[]>();
  const under = new Map<number, number[]>();
  for (const [key, s] of before) {
    const [f, g] = key.split(',').map(Number);
    if (s * facing(was[g]) > 0) {
      over.set(g, [...(over.get(g) ?? []), f]);
      under.set(f, [...(under.get(f) ?? []), g]);
    }
  }
  const chain = (next: Map<number, number[]>) => {
    const memo = new Map<number, number>();
    const length = (g: number, seen = new Set<number>()): number => {
      if (memo.has(g)) return memo.get(g) as number;
      if (seen.has(g)) return 0;
      seen.add(g);
      const n = Math.max(-1, ...(next.get(g) ?? []).map((f) => length(f, seen))) + 1;
      memo.set(g, n);
      return n;
    };
    return length;
  };
  const [overs, unders] = [chain(over), chain(under)];
  const share = (g: number) => overs(g) / (overs(g) + unders(g) || 1);
  // the middle: in the gap between the higher group's deepest face and the lower group's shallowest
  const mean = (G: number[]) => G.reduce((a, g) => a + share(g), 0) / G.length;
  const [high, low] = mean(layers[0]) < mean(layers[1]) ? layers : [layers[1], layers[0]];
  const [deepest, shallowest] = [Math.max(...high.map(share)), Math.min(...low.map(share))];
  const middle = deepest < shallowest ? (deepest + shallowest) / 2 : (mean(high) + mean(low)) / 2;
  const moved = flaps.flat();
  for (const [key] of orders) {
    const [x, g] = key.split(',').map(Number);
    if (!moved.includes(x) || moved.includes(g)) continue;
    const onTop = share(g) > middle;
    orders.set(`${x},${g}`, ((onTop ? 1 : -1) * facing(now[g])) as 1 | -1);
    orders.set(`${g},${x}`, ((onTop ? -1 : 1) * facing(now[x])) as 1 | -1);
  }
  const flip = (f: number, g: number) => {
    for (const key of [`${f},${g}`, `${g},${f}`]) {
      const s = orders.get(key);
      if (s) orders.set(key, -s as 1 | -1);
    }
  };
  for (const a of flaps[0]) for (const b of flaps[1]) flip(a, b);
}
