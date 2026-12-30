import { describe, it, assert, assertEqual, assertCloseTo } from "./framework.js";
import { selectOrderPair } from "../packages/functions/src/order_statistic.js";
import { FunctionRegistry } from "../packages/functions/src/index.js";
import { SimpleEvaluationContext } from "@trellis/runtime";
import { TMatrix } from "@trellis/core";

describe("Bounded pair rank selection", () => {
  it("matches independent stable sorting on large ordinary and adversarial shapes", () => {
    let seed = 1234567;
    const random = () => { seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/2**32; };
    let cases=0;
    for (const n of [512,1024,4096,8192]) {
      const shapes = [
        Array.from({length:n},()=> (random()-.5)*1e7),
        Array.from({length:n},(_,i)=>i/3),
        Array.from({length:n},(_,i)=>(n-i)/3),
        Array.from({length:n},(_,i)=>i%11*.1),
        Array.from({length:n},(_,i)=>Math.min(i,n-i)/2),
        Array.from({length:n},(_,i)=>-Math.min(i,n-i)/3),
        Array.from({length:n},(_,i)=>(i%2?i:-i)/3),
      ];
      for(const [kind, input] of shapes.entries()) {
        // The native test calls the real selector and the literal old comparator.
        let oldCount=0;
        const sorted=input.slice().sort((a,b)=>{oldCount++;return a-b;});
        for(const ranks of [[0,0],[n/2-1,n/2],[n/4,n*3/4],[n-2,n-1]]) {
          const a=ranks[0]!,b=ranks[1]!;
          const work={comparisons:0,fallbackSegments:0};
          const actual=selectOrderPair(input.slice(),a,b,work);
          assertEqual(actual[0],sorted[a]);
          assertEqual(actual[1],sorted[b]);
          if(kind===0 && n>=4096) assert(work.comparisons < oldCount);
          if(kind===1 || kind===2) assertEqual(work.comparisons,n-1);
          if(kind===4 || kind===5) assert(work.comparisons <= 2*n);
          cases++;
        }
      }
    }
    assertEqual(cases,112);
  });

  it("returns the same median and percentile through the spreadsheet registry", () => {
    const reg=FunctionRegistry.getInstance(),ctx=new SimpleEvaluationContext();
    const nums=Array.from({length:4096},(_,i)=> Math.sin(i*173.1)*1000+i*.0001);
    const sorted=nums.slice().sort((a,b)=>a-b);
    const range=TMatrix.colVector(nums);
    assertEqual(reg.call("MEDIAN",[range],ctx),(sorted[2047]!+sorted[2048]!)/2);
    for(const p of [0,.13,.25,.49,.5,.75,.99,1]){
      const index=(sorted.length-1)*p, lo=Math.floor(index),hi=Math.ceil(index);
      const expected=sorted[lo]!+(sorted[hi]!-sorted[lo]!)*(index-lo);
      assertCloseTo(reg.call("PERCENTILE",[range,p],ctx) as number,expected,1e-12);
    }
  });
});
