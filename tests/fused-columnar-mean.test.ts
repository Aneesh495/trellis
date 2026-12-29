import { describe, it, assertEqual } from "./framework.js";
import { Column, GenericChunk, Float64Chunk, DictionaryChunk, vectorMean, vectorSum } from "../packages/columnar/src/index.js";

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
