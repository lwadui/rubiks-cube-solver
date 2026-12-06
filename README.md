# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/lwadui/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/lwadui/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

An original implementation of Herbert Kociemba's two-phase algorithm for the
3×3×3 Rubik's Cube, entered in make.fun's **Build the best Rubik's Cube
solver, 6 December 2026** competition
(`rubiks-cube-solver-01-run-20261206`).

Phase 1 runs an IDA* search into the subgroup H (corners and edges oriented,
middle-slice edges in the middle layer), guided by BFS pruning tables over
the (twist, slice) and (flip, slice) coordinates. Phase 2 searches inside H
with only U/D quarter turns and R/L/F/B half turns, guided by pruning tables
over (corner permutation, slice permutation) and (UD-edge permutation, slice
permutation). Several phase-1 solutions are enumerated per depth and the
shortest total (phase 1 + phase 2) is kept. The search is cut off by a fixed
node budget only — never by wall time — so two runs write identical bytes.
All pruning tables are computed at start-up; nothing is read from disk except
the input cubes. The search, coordinate/move tables and pruning tables are
written from scratch for this entry.

Practice-set result (`grade-local`, kit's practice set): **663,744** of
1,000,000 — 10/10 instances answered, average solution **19.8 moves** — vs
**585,405** for make.fun's own two-phase 1.0.0 house baseline (+13.4%).
Two executions take ~15–16 s total (60 s wall budget for the whole set).

## Run it

```sh
node main.ts
```

Reads `/input/<id>/cube.txt` for every instance id and writes the solution
to `/output/<id>/solution.txt` (moves separated by spaces, half-turn
metric). Input/output directories can be overridden with
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`. Node 22, standard library only,
no network, deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=hg1vhawp&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
