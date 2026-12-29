/** Paired exact-output comparison of the old shift FIFO and native moving average.
 * Run with: npx tsx benchmarks/moving-average.ts
 * Timing is informational, never a machine-dependent CI gate.
 */
import { performance } from "node:perf_hooks";
import { RelationalTable, WindowFunctions } from "../packages/relational/src/index.js";
import { coerceToNumber } from "@trellis/core";

function legacy(table: RelationalTable, size: number): number[] {
  let sum = 0;
  const queue: number[] = [];
  return table.rows.map(row => {
    const v = coerceToNumber(row.v!);
    queue.push(v); sum += v;
    if (queue.length > size) sum -= queue.shift()!;
    return sum / queue.length;
  });
}
function timed(fn: () => number[]): [number[], number] {
  const start = performance.now();
  const result = fn();
  return [result, performance.now() - start];
}
function verify(a: number[], b: number[]): void {
  if (a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))) throw new Error("Output mismatch");
}
const table = new RelationalTable(["v"], Array.from({ length: 100000 }, (_, i) => ({ v: ((i * 7919) % 10007 - 5000) / 7 })));
for (const size of [8, 4096, 32768, 65536]) {
  const old = () => legacy(table, size);
  const current = () => WindowFunctions.movingAverage(table, "v", size);
  verify(old(), current());
  for (let trial = 0; trial < 2; trial++) {
    let a: [number[], number], b: [number[], number];
    if (trial === 0) { a = timed(old); b = timed(current); }
    else { b = timed(current); a = timed(old); }
    verify(a[0], b[0]);
    console.log(JSON.stringify({ rows: table.rows.length, size, trial, oldMs: a[1], ringMs: b[1] }));
  }
}
