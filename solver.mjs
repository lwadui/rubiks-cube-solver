// solver.mjs — Original implementation of Herbert Kociemba's two-phase algorithm
// for the 3x3x3 Rubik's Cube, half-turn metric.
//
// Method (from Kociemba's published description of the two-phase algorithm):
//   Phase 1: IDA* search into the subgroup H (corners and edges oriented, and
//   the four middle-slice edges inside the middle layer), guided by BFS pruning
//   tables over the (twist, slice) and (flip, slice) coordinate pairs.
//   Phase 2: IDA* inside H using only U/D quarter turns and R/L/F/B half turns,
//   guided by BFS pruning tables over (corner permutation, slice permutation)
//   and (UD-edge permutation, slice permutation).
//   Several phase-1 solutions are enumerated per depth and the shortest total
//   (phase 1 + phase 2) is kept. Search is cut off by a fixed node budget only,
//   never by wall time, so two runs write identical bytes. All pruning tables
//   are computed at start-up; nothing is read from disk except the input cubes.
//
// The 54-character facelet order (Kociemba order U,R,F,D,L,B) and the six
// quarter-turn definitions are the ones in the kit's generator/subject/cube.mjs.
// The search, the coordinate/move tables and the pruning tables below are
// written from scratch for this entry.

const FACES = 'URFDLB';
export const MOVE_NAMES = [
  'U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];

// The six face quarter-turns (cube.mjs's BASIC): cp/co for the 8 corners,
// ep/eo for the 12 edges. A move number is face * 3 + power, power 0 = quarter,
// 1 = half, 2 = counter-quarter.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Phase-2 moves: U/D quarter turns and R/L/F/B half turns (move numbers).
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
// Slice coordinate of the solved cube (slice edges in slots 8..11).
const SLICE_SOLVED = 494;

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// ---------------------------------------------------------------------------
// Cubie state
// ---------------------------------------------------------------------------

function freshState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneState(s) {
  return { cp: s.cp.slice(), co: s.co.slice(), ep: s.ep.slice(), eo: s.eo.slice() };
}

// Apply one quarter turn of `face` to the state, in place (cube.mjs's
// cornerMultiply/edgeMultiply convention: new[to] comes from old[m[to]]).
function applyQuarter(s, face) {
  const M = BASIC[face];
  const { cp, co, ep, eo } = s;
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = M.cp[to];
    ncp[to] = cp[from];
    nco[to] = (co[from] + M.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = M.ep[to];
    nep[to] = ep[from];
    neo[to] = (eo[from] + M.eo[to]) % 2;
  }
  s.cp = ncp; s.co = nco; s.ep = nep; s.eo = neo;
}

// Apply move number m (face * 3 + power) to the state, in place.
function applyMove(s, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyQuarter(s, face);
}

function isSolvedState(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Facelet string <-> cubie state (facelet layout of cube.mjs)
// ---------------------------------------------------------------------------

const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function fromFacelets(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const c = freshState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = str[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === str[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]];
    const b = str[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------

function twistFromCo(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}

function coFromTwist(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = t % 3;
    t = (t / 3) | 0;
    sum += co[i];
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

function flipFromEo(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}

function eoFromFlip(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = f % 2;
    f = (f / 2) | 0;
    sum += eo[i];
  }
  // Edge orientations sum to an even number on any real cube.
  eo[11] = sum % 2;
  return eo;
}

// Slice coordinate: combination index of the 4 slots holding the slice edges
// (edge values 8..11) among the 12 edge slots.
function sliceFromEp(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return binom(pos[3], 4) + binom(pos[2], 3) + binom(pos[1], 2) + binom(pos[0], 1);
}

function epFromSlice(s) {
  const ep = new Array(12);
  const pos = new Array(4);
  let rem = s, p = 11;
  for (let k = 4; k >= 1; k--) {
    while (binom(p, k) > rem) p--;
    pos[k - 1] = p;
    rem -= binom(p, k);
    p--;
  }
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let ri = 0;
  const sliceSet = new Set(pos);
  for (let i = 0; i < 12; i++) {
    if (sliceSet.has(i)) ep[i] = 8 + pos.indexOf(i);
    else ep[i] = rest[ri++];
  }
  return ep;
}

function permToCode(p) {
  const n = p.length;
  let code = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    code += c * FACT[n - 1 - i];
  }
  return code;
}

function codeToPerm(code, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (code / f) | 0;
    code %= f;
    p[i] = avail.splice(idx, 1)[0];
  }
  return p;
}

// ---------------------------------------------------------------------------
// Tables (built once per process)
// ---------------------------------------------------------------------------

let TABLES = null;

function buildPruneTable(sizeA, sizeB, moveA, moveB, nMoves, startA, startB) {
  const n = sizeA * sizeB;
  const depth = new Int8Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const start = startA * sizeB + startB;
  depth[start] = 0;
  queue[tail++] = start;
  let maxDepth = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = depth[s];
    const a = (s / sizeB) | 0;
    const b = s - a * sizeB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const ni = moveA[baseA + m] * sizeB + moveB[baseB + m];
      if (depth[ni] === -1) {
        depth[ni] = d + 1;
        if (d + 1 > maxDepth) maxDepth = d + 1;
        queue[tail++] = ni;
      }
    }
  }
  return { depth, maxDepth, filled: tail };
}

function buildTables() {
  // --- move tables ---------------------------------------------------------
  const twistMove = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const base = freshState();
    base.co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const s = cloneState(base);
      applyMove(s, m);
      twistMove[t * 18 + m] = twistFromCo(s.co);
    }
  }
  const flipMove = new Uint16Array(2048 * 18);
  for (let fl = 0; fl < 2048; fl++) {
    const base = freshState();
    base.eo = eoFromFlip(fl);
    for (let m = 0; m < 18; m++) {
      const s = cloneState(base);
      applyMove(s, m);
      flipMove[fl * 18 + m] = flipFromEo(s.eo);
    }
  }
  const sliceMove = new Uint16Array(495 * 18);
  for (let sl = 0; sl < 495; sl++) {
    const base = freshState();
    base.ep = epFromSlice(sl);
    for (let m = 0; m < 18; m++) {
      const s = cloneState(base);
      applyMove(s, m);
      sliceMove[sl * 18 + m] = sliceFromEp(s.ep);
    }
  }
  const cpMove = new Uint16Array(40320 * 10);
  const epMove = new Uint16Array(40320 * 10);
  const spMove = new Uint16Array(24 * 10);
  for (let c = 0; c < 40320; c++) {
    const base = freshState();
    base.cp = codeToPerm(c, 8);
    for (let mi = 0; mi < 10; mi++) {
      const s = cloneState(base);
      applyMove(s, PHASE2_MOVES[mi]);
      cpMove[c * 10 + mi] = permToCode(s.cp);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const base = freshState();
    const perm = codeToPerm(e, 8);
    for (let i = 0; i < 8; i++) base.ep[i] = perm[i];
    for (let mi = 0; mi < 10; mi++) {
      const s = cloneState(base);
      applyMove(s, PHASE2_MOVES[mi]);
      epMove[e * 10 + mi] = permToCode(s.ep.slice(0, 8));
    }
  }
  for (let sp = 0; sp < 24; sp++) {
    const base = freshState();
    const perm = codeToPerm(sp, 4);
    for (let i = 0; i < 4; i++) base.ep[8 + i] = 8 + perm[i];
    for (let mi = 0; mi < 10; mi++) {
      const s = cloneState(base);
      applyMove(s, PHASE2_MOVES[mi]);
      spMove[sp * 10 + mi] = permToCode(s.ep.slice(8, 12).map((x) => x - 8));
    }
  }

  // --- pruning tables (BFS from the solved coordinates) --------------------
  const twistSlice = buildPruneTable(2187, 495, twistMove, sliceMove, 18, 0, SLICE_SOLVED);
  const flipSlice = buildPruneTable(2048, 495, flipMove, sliceMove, 18, 0, SLICE_SOLVED);
  const cpSlice = buildPruneTable(40320, 24, cpMove, spMove, 10, 0, 0);
  const epSlice = buildPruneTable(40320, 24, epMove, spMove, 10, 0, 0);

  return {
    twistMove, flipMove, sliceMove, cpMove, epMove, spMove,
    twistSlice: twistSlice.depth, flipSlice: flipSlice.depth,
    cpSlice: cpSlice.depth, epSlice: epSlice.depth,
    stats: {
      twistSliceMax: twistSlice.maxDepth, twistSliceFilled: twistSlice.filled,
      flipSliceMax: flipSlice.maxDepth, flipSliceFilled: flipSlice.filled,
      cpSliceMax: cpSlice.maxDepth, cpSliceFilled: cpSlice.filled,
      epSliceMax: epSlice.maxDepth, epSliceFilled: epSlice.filled,
    },
  };
}

export function getTables() {
  if (!TABLES) TABLES = buildTables();
  return TABLES;
}

// ---------------------------------------------------------------------------
// Solver
// ---------------------------------------------------------------------------

export const DEFAULT_NODE_BUDGET = 100000000;

// Strategy (deterministic: cut off by node budget only, never by wall time):
//   1. Enumerate EVERY phase-1 solution of length lo1..12 (lo1 = the phase-1
//      lower bound). There are only a handful at depth <= 11 but tens of
//      thousands at depth 12, and the shortest phase-2 completions hide
//      among them. The first solution found also seeds `best` through an
//      optimal phase-2 search, so a valid answer exists even if the node
//      budget runs out mid-way.
//   2. Probe phase 2 by increasing TOTAL length: for total = lo1, lo1+1, ...
//      and each phase-1 depth d1, ask whether some enumerated solution has
//      a phase-2 completion of exactly total - d1 moves (single-depth DFS).
//      The first hit is a shortest-possible total, because every smaller
//      total was already probed and missed. Cheap probes first: within one
//      total, deeper d1 (smaller phase-2 limit) is probed first.
export function solveCube(facelets, opts = {}) {
  const T = getTables();
  const budget = opts.nodeBudget ?? DEFAULT_NODE_BUDGET;
  const start = fromFacelets(facelets);
  if (!start) return null;

  const tw0 = twistFromCo(start.co);
  const fl0 = flipFromEo(start.eo);
  const sl0 = sliceFromEp(start.ep);

  const twistSlice = T.twistSlice, flipSlice = T.flipSlice;
  const cpSlice = T.cpSlice, epSlice = T.epSlice;
  const twistMove = T.twistMove, flipMove = T.flipMove, sliceMove = T.sliceMove;
  const cpMove = T.cpMove, epMove = T.epMove, spMove = T.spMove;

  let nodes = 0;
  let best = null;
  let bestLen = Infinity;
  let stopAll = false;
  const p1path = new Array(14);
  const p2path = new Array(19);

  // Phase-2 DFS at one exact depth; returns true when a completion of
  // exactly maxDepth moves exists (path left in p2path).
  function dfs2(depth, maxDepth, cp, ep, sp, lastFace, lastAxis, secondLastAxis) {
    if (++nodes > budget) { stopAll = true; return false; }
    const h1 = cpSlice[cp * 24 + sp];
    const h2 = epSlice[ep * 24 + sp];
    if (depth + (h1 > h2 ? h1 : h2) > maxDepth) return false;
    if (depth === maxDepth) return cp === 0 && ep === 0 && sp === 0;
    for (let mi = 0; mi < 10; mi++) {
      const m = PHASE2_MOVES[mi];
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      const axis = face % 3;
      if (axis === lastAxis && axis === secondLastAxis) continue;
      p2path[depth] = m;
      if (dfs2(depth + 1, maxDepth, cpMove[cp * 10 + mi], epMove[ep * 10 + mi], spMove[sp * 10 + mi], face, axis, lastAxis)) return true;
      if (stopAll) return false;
    }
    return false;
  }

  // Shortest phase-2 completion (iterative deepening), or -1.
  function searchPhase2Optimal(cp, ep, sp, limit) {
    const h1 = cpSlice[cp * 24 + sp];
    const h2 = epSlice[ep * 24 + sp];
    const lo = h1 > h2 ? h1 : h2;
    for (let d = lo; d <= limit; d++) {
      if (dfs2(0, d, cp, ep, sp, -1, -1, -1)) return d;
      if (stopAll) return -1;
    }
    return -1;
  }

  function phase2CoordsOf(p1) {
    const s2 = cloneState(start);
    for (const m of p1) applyMove(s2, m);
    return {
      cp: permToCode(s2.cp),
      ep: permToCode(s2.ep.slice(0, 8)),
      sp: permToCode(s2.ep.slice(8, 12).map((x) => x - 8)),
    };
  }

  const lo1 = Math.max(twistSlice[tw0 * 495 + sl0], flipSlice[fl0 * 495 + sl0]);
  const candsByD1 = []; // candsByD1[d1] = [{p1, cp, ep, sp, h}]
  let seededBest = false;
  // Per-enumeration-call caps (used to bound the d1=12 enumeration).
  let enumSolCap = Infinity;
  let enumSolCount = 0;
  let stopEnum = false;

  function dfs1(depth, maxDepth, tw, fl, sl, lastFace, lastAxis, secondLastAxis, firstMove = -1) {
    if (stopAll || stopEnum) return;
    if (++nodes > budget) { stopAll = true; return; }
    const h1 = twistSlice[tw * 495 + sl];
    const h2 = flipSlice[fl * 495 + sl];
    if (depth + (h1 > h2 ? h1 : h2) > maxDepth) return;
    if (depth === maxDepth) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
        const p1 = p1path.slice(0, depth);
        const c = phase2CoordsOf(p1);
        c.p1 = p1;
        c.h = Math.max(cpSlice[c.cp * 24 + c.sp], epSlice[c.ep * 24 + c.sp]);
        (candsByD1[depth] ??= []).push(c);
        enumSolCount++;
        if (enumSolCount >= enumSolCap) stopEnum = true;
        if (!seededBest) {
          seededBest = true;
          const d2 = searchPhase2Optimal(c.cp, c.ep, c.sp, 18);
          if (d2 >= 0) {
            bestLen = depth + d2;
            best = p1.concat(p2path.slice(0, d2));
          }
        }
      }
      return;
    }
    for (let m = 0; m < 18; m++) {
      if (depth === 0 && firstMove >= 0 && m !== firstMove) continue;
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      const axis = face % 3;
      if (axis === lastAxis && axis === secondLastAxis) continue;
      p1path[depth] = m;
      dfs1(depth + 1, maxDepth, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], face, axis, lastAxis, firstMove);
      if (stopAll || stopEnum) return;
    }
  }

  // Step 1: enumerate all phase-1 solutions up to depth 12.
  // Depth 12 is enumerated per first move with a cap: it holds tens of
  // thousands of solutions, and the cap keeps the cost bounded while
  // spreading the sample over all first moves.
  const d12Cap = opts.d12PerBranchCap ?? 2500;
  for (let d1 = lo1; d1 <= 12 && !stopAll; d1++) {
    if (d1 < 12) {
      enumSolCap = Infinity; enumSolCount = 0; stopEnum = false;
      dfs1(0, d1, tw0, fl0, sl0, -1, -1, -1);
    } else {
      for (let m0 = 0; m0 < 18 && !stopAll; m0++) {
        enumSolCap = d12Cap; enumSolCount = 0; stopEnum = false;
        dfs1(0, 12, tw0, fl0, sl0, -1, -1, -1, m0);
      }
    }
    if (opts.debug) console.error(`[debug] enum d1=${d1} nodes=${nodes} cands=${(candsByD1[d1] ?? []).length} bestLen=${bestLen}`);
  }
  if (opts.debug) console.error(`[debug] enum done nodes=${nodes} totalCands=${candsByD1.reduce((a, c) => a + (c ? c.length : 0), 0)} bestLen=${bestLen}`);

  // Step 2: probe by increasing total length. First hit is optimal.
  if (!stopAll) {
    for (let total = lo1; total < bestLen && total <= 30; total++) {
      const nodesBefore = nodes;
      for (let d1 = 12; d1 >= lo1; d1--) {
        const limit = total - d1;
        if (limit < 0 || limit > 18) continue;
        const cands = candsByD1[d1];
        if (!cands) continue;
        for (const c of cands) {
          if (c.h > limit) continue;
          if (dfs2(0, limit, c.cp, c.ep, c.sp, -1, -1, -1)) {
            if (opts.debug) console.error(`[debug] probe hit total=${total} d1=${d1} limit=${limit} nodes=${nodes}`);
            return { moves: c.p1.concat(p2path.slice(0, limit)), nodes };
          }
          if (stopAll) return best ? { moves: best, nodes } : null;
        }
      }
      if (opts.debug) console.error(`[debug] probe total=${total} miss nodes=${nodes} (+${nodes - nodesBefore})`);
    }
  }

  if (best) return { moves: best, nodes };
  // Last resort (budget exhausted before any solution): unbounded re-run.
  return solveCubeUnbounded(facelets, T, start, tw0, fl0, sl0);
}

// Unbounded-budget fallback: same two-phase search, no node cap.
function solveCubeUnbounded(facelets, T, start, tw0, fl0, sl0) {
  let best = null;
  let bestLen = Infinity;
  const p1path = new Array(14);
  const p2path = new Array(19);

  function dfs2(depth, maxDepth, cp, ep, sp, lastFace, lastAxis, secondLastAxis) {
    const h1 = T.cpSlice[cp * 24 + sp];
    const h2 = T.epSlice[ep * 24 + sp];
    if (depth + (h1 > h2 ? h1 : h2) > maxDepth) return false;
    if (depth === maxDepth) return cp === 0 && ep === 0 && sp === 0;
    for (let mi = 0; mi < 10; mi++) {
      const m = PHASE2_MOVES[mi];
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      const axis = face % 3;
      if (axis === lastAxis && axis === secondLastAxis) continue;
      p2path[depth] = m;
      if (dfs2(depth + 1, maxDepth, T.cpMove[cp * 10 + mi], T.epMove[ep * 10 + mi], T.spMove[sp * 10 + mi], face, axis, lastAxis)) return true;
    }
    return false;
  }

  function searchPhase2(cp, ep, sp, limit) {
    const h1 = T.cpSlice[cp * 24 + sp];
    const h2 = T.epSlice[ep * 24 + sp];
    const lo = h1 > h2 ? h1 : h2;
    for (let d = lo; d <= limit; d++) {
      if (dfs2(0, d, cp, ep, sp, -1, -1, -1)) return d;
    }
    return -1;
  }

  function dfs1(depth, maxDepth, tw, fl, sl, lastFace, lastAxis, secondLastAxis) {
    const h1 = T.twistSlice[tw * 495 + sl];
    const h2 = T.flipSlice[fl * 495 + sl];
    if (depth + (h1 > h2 ? h1 : h2) > maxDepth) return;
    if (depth === maxDepth) {
      if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
        const p1 = p1path.slice(0, depth);
        const s2 = cloneState(start);
        for (const m of p1) applyMove(s2, m);
        const cp = permToCode(s2.cp);
        const ep = permToCode(s2.ep.slice(0, 8));
        const sp = permToCode(s2.ep.slice(8, 12).map((x) => x - 8));
        const limit2 = Math.min(bestLen - depth - 1, 18);
        if (limit2 >= 0) {
          const d2 = searchPhase2(cp, ep, sp, limit2);
          if (d2 >= 0) {
            bestLen = depth + d2;
            best = p1.concat(p2path.slice(0, d2));
          }
        }
      }
      return;
    }
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      const axis = face % 3;
      if (axis === lastAxis && axis === secondLastAxis) continue;
      p1path[depth] = m;
      dfs1(depth + 1, maxDepth, T.twistMove[tw * 18 + m], T.flipMove[fl * 18 + m], T.sliceMove[sl * 18 + m], face, axis, lastAxis);
      if (bestLen <= maxDepth + 1) return;
    }
  }

  const lo1 = Math.max(T.twistSlice[tw0 * 495 + sl0], T.flipSlice[fl0 * 495 + sl0]);
  for (let d1 = lo1; d1 <= 12; d1++) {
    if (d1 >= bestLen) break;
    dfs1(0, d1, tw0, fl0, sl0, -1, -1, -1);
    if (best) break;
  }
  return best ? { moves: best, nodes: -1 } : null;
}

// Test/debug hooks (not used by main.ts).
export const _internals = {
  twistFromCo, flipFromEo, sliceFromEp, permToCode, codeToPerm,
  fromFacelets, applyMove, cloneState, freshState, PHASE2_MOVES, MOVE_NAMES,
};

export function solveToString(facelets, opts) {
  const r = solveCube(facelets, opts);
  if (!r) return null;
  return { text: r.moves.map((m) => MOVE_NAMES[m]).join(' '), moves: r.moves, nodes: r.nodes };
}
