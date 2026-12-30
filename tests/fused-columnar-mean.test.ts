import { describe, it, assertEqual } from "./framework.js";
import { Column, GenericChunk, Float64Chunk, DictionaryChunk, vectorMean, vectorSum, vectorMin, vectorMax } from "../packages/columnar/src/index.js";

describe("Columnar fused sum/count", () => {
  it("reads each generic numeric range cell once for mean", () => {
    const col = new Column(0);
    const chunk = new GenericChunk();
    for (let i = 0; i < 1024; i++) chunk.set(i, i % 4 === 0 ? "label" : i % 4 === 1 ? null : i);
    col.chunks.set(0, chunk);
    let probes = 0;
    const get = chunk.get.bind(chunk);
    chunk.get = (offset: number) => { probes++; return get(offset); };
    let sum = 0, count = 0;
    for (let i = 7; i <= 1000; i++) {
      const v = get(i);
      if (typeof v === "number") { sum += v; count++; }
    }
    assertEqual(vectorMean(col, 7, 1000), sum / count);
    assertEqual(probes, 994);
  });

  it("preserves full and partial mixed/null range reductions", () => {
    const col = new Column(0);
    const a = new Float64Chunk(), b = new GenericChunk(), c = new DictionaryChunk();
    for (let i = 0; i < 1024; i += 3) {
      a.set(i, i - 500);
      b.set(i, i % 2 ? "x" : i - 500);
      c.set(i, "ignored");
    }
    col.chunks.set(0,a); col.chunks.set(1,b); col.chunks.set(3,c);
    for (const [from,to] of [[0,0],[1,2],[0,1023],[5,2040],[0,4095],[1023,3072],[3000,4095],[100,730]]) {
      let sum = 0, count = 0;
      for(let i=from!;i<=to!;i++) {
        const value=col.get(i);
        if(typeof value === "number"){sum+=value;count++;}
      }
      assertEqual(vectorSum(col,from!,to!),sum);
      assertEqual(vectorMean(col,from!,to!),count ? sum/count : 0);
    }
  });
});

describe("Columnar exact extrema pruning", () => {
  it("uses numeric zone bounds for generic chunks and prunes later partial chunks", () => {
    const col = new Column(0);
    const first = new GenericChunk(), second = new GenericChunk();
    first.set(0, -1000);
    first.set(1, 1000);
    first.set(2, "label");
    first.set(3, NaN);
    second.set(0, -5);
    second.set(1, 5);
    second.set(2, "");
    col.chunks.set(0, first);
    col.chunks.set(1, second);
    let probes = 0;
    for (const chunk of [first, second]) {
      const get = chunk.get.bind(chunk);
      chunk.get = (offset: number) => { probes++; return get(offset); };
    }
    assertEqual(vectorMin(col, 0, 1500), -1000);
    assertEqual(vectorMax(col, 0, 1500), 1000);
    // Previously both reducers read the entire generic prefix and partial suffix.
    assertEqual(probes, 0);
  });

  it("matches literal signed-zero, null, and exceptional extrema", () => {
    const col = new Column(0);
    const a = new GenericChunk(), b = new Float64Chunk(), c = new DictionaryChunk();
    const values = [NaN, -0, 0, Infinity, -Infinity, 8, -8, null];
    for (let i = 0; i < 64; i++) {
      a.set(i, i % 3 === 0 ? "text" : values[i % values.length]!);
      b.set(i, values[(i + 3) % values.length]!);
      c.set(i, i.toString());
    }
    col.chunks.set(0, a);
    col.chunks.set(1, b);
    col.chunks.set(2, c);
    for (const start of [0, 1, 2, 15, 63, 1000, 1024, 2048]) {
      for (const end of [start, 63, 1023, 1060, 2047, 3071]) {
        if (end < start) continue;
        let low = Infinity, high = -Infinity;
        for (let i=start; i<=end; i++) {
          const v = col.get(i);
          if (typeof v !== "number") continue;
          if (v < low) low = v;
          if (v > high) high = v;
        }
        assertEqual(Object.is(vectorMin(col,start,end),low),true);
        assertEqual(Object.is(vectorMax(col,start,end),high),true);
      }
    }
  });
});
