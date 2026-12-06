// main.ts — entry point for the make.fun Rubik's Cube solver (plain JavaScript;
// Node 22 runs .ts files by type-stripping, so no type syntax is used here).
// Reads /input/<id>/cube.txt for every instance id and writes the solution to
// /output/<id>/solution.txt. Input/output directories can be overridden with
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR (as the kit's starter does).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solveCube, MOVE_NAMES } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const result = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(
    join(O, id, 'solution.txt'),
    result ? result.moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n' : '\n',
  );
}
