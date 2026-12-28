import { describe, it, assertEqual, assertCloseTo, assertDeepEqual } from "./framework.js";
import { FunctionRegistry } from "../packages/functions/src/index.js";
import { SimpleEvaluationContext } from "@trellis/runtime";
import { TMatrix, TrellisError } from "@trellis/core";

const reg = FunctionRegistry.getInstance();
const ctx = new SimpleEvaluationContext();

describe("Functions: Math and Trigonometry", () => {
  it("calculates SUM, PRODUCT, and ROUND", () => {
    const sumRes = reg.call("SUM", [10, 20, 30, TMatrix.rowVector([5, 15])], ctx);
    assertEqual(sumRes, 80);

    const prodRes = reg.call("PRODUCT", [2, 3, 4], ctx);
    assertEqual(prodRes, 24);

    const roundRes = reg.call("ROUND", [12.3456, 2], ctx);
    assertEqual(roundRes, 12.35);

    const sqrtRes = reg.call("SQRT", [144], ctx);
    assertEqual(sqrtRes, 12);
  });

  it("calculates conditional SUMIF and SUMPRODUCT", () => {
    const range = TMatrix.colVector([10, 20, 30, 40, 50]);
    const sumifRes = reg.call("SUMIF", [range, ">25"], ctx);
    assertEqual(sumifRes, 120);

    const arr1 = TMatrix.colVector([1, 2, 3]);
    const arr2 = TMatrix.colVector([10, 20, 30]);
    const sumprodRes = reg.call("SUMPRODUCT", [arr1, arr2], ctx);
    assertEqual(sumprodRes, 140); // 1*10 + 2*20 + 3*30 = 140
  });

  it("performs matrix multiplication with MMULT", () => {
    const a = new TMatrix([
      [1, 2],
      [3, 4]
    ]);
    const b = new TMatrix([
      [2, 0],
      [1, 2]
    ]);
    const res = reg.call("MMULT", [a, b], ctx) as TMatrix;
    assertDeepEqual(res.toArray(), [
      [4, 4],
      [10, 8]
    ]);
  });
});

describe("Functions: Statistics", () => {
  it("calculates AVERAGE, MEDIAN, and STDEV.S", () => {
    const nums = TMatrix.colVector([10, 20, 30, 40, 50]);
    assertEqual(reg.call("AVERAGE", [nums], ctx), 30);
    assertEqual(reg.call("MEDIAN", [nums], ctx), 30);

    const stdev = reg.call("STDEV.S", [nums], ctx) as number;
    assertCloseTo(stdev, 15.8113883, 1e-5);
  });

  it("calculates linear regression SLOPE, INTERCEPT, and FORECAST", () => {
    const y = TMatrix.colVector([2, 4, 6, 8, 10]);
    const x = TMatrix.colVector([1, 2, 3, 4, 5]);

    assertEqual(reg.call("SLOPE", [y, x], ctx), 2);
    assertEqual(reg.call("INTERCEPT", [y, x], ctx), 0);
    assertEqual(reg.call("FORECAST", [6, y, x], ctx), 12);
  });
});

describe("Functions: Financial Mathematics", () => {
  it("calculates loan payments using PMT, PV, and FV", () => {
    // $100,000 loan, 6% annual rate (0.5% monthly), 360 months
    const rate = 0.06 / 12;
    const nper = 360;
    const pv = 100000;

    const pmt = reg.call("PMT", [rate, nper, pv], ctx) as number;
    assertCloseTo(pmt, -599.55, 0.01);

    const pvCalc = reg.call("PV", [rate, nper, pmt], ctx) as number;
    assertCloseTo(pvCalc, pv, 0.01);
  });

  it("solves Internal Rate of Return (IRR) numerically", () => {
    // Initial investment -$10,000, then positive cash flows of $3,000, $4,200, $6,800
    const cashFlows = TMatrix.colVector([-10000, 3000, 4200, 6800]);
    const irr = reg.call("IRR", [cashFlows], ctx) as number;
    assertCloseTo(irr, 0.1634, 0.001); // ~16.34%
  });

  it("calculates Net Present Value with NPV", () => {
    const rate = 0.1;
    const cashFlows = [TMatrix.colVector([1000, 2000, 3000])];
    const npv = reg.call("NPV", [rate, ...cashFlows], ctx) as number;
    assertCloseTo(npv, 4815.93, 0.01);
  });
});

describe("Functions: Logical and Conditions", () => {
  it("evaluates IFS, SWITCH, and CHOOSE", () => {
    const ifsRes = reg.call("IFS", [false, 1, true, 2, true, 3], ctx);
    assertEqual(ifsRes, 2);

    const switchRes = reg.call("SWITCH", ["B", "A", 100, "B", 200, "C", 300, 999], ctx);
    assertEqual(switchRes, 200);

    const chooseRes = reg.call("CHOOSE", [2, "Gold", "Silver", "Bronze"], ctx);
    assertEqual(chooseRes, "Silver");

    const iferrRes = reg.call("IFERROR", [TrellisError.divZero(), "Fallback"], ctx);
    assertEqual(iferrRes, "Fallback");
  });
});

describe("Functions: Text Manipulation", () => {
  it("joins and slices text with TEXTJOIN, MID, and REGEXEXTRACT", () => {
    const joinRes = reg.call("TEXTJOIN", [", ", true, "Apple", "", "Banana", "Cherry"], ctx);
    assertEqual(joinRes, "Apple, Banana, Cherry");

    const midRes = reg.call("MID", ["TrellisEngine", 8, 6], ctx);
    assertEqual(midRes, "Engine");

    const regexRes = reg.call("REGEXEXTRACT", ["OrderID: #12845 Completed", "#([0-9]+)"], ctx);
    assertEqual(regexRes, "12845");

    const splitRes = reg.call("SPLIT", ["A;B;C", ";"], ctx) as TMatrix;
    assertDeepEqual(splitRes.toArray(), [["A", "B", "C"]]);
  });
});

describe("Functions: DateTime Operations", () => {
  it("calculates DATE, calendar components, and NETWORKDAYS", () => {
    const dateSerial = reg.call("DATE", [2026, 10, 26], ctx) as number;
    assertEqual(reg.call("YEAR", [dateSerial], ctx), 2026);
    assertEqual(reg.call("MONTH", [dateSerial], ctx), 10);
    assertEqual(reg.call("DAY", [dateSerial], ctx), 26);

    // Monday Oct 26 to Friday Oct 30 = 5 network days
    const monday = reg.call("DATE", [2026, 10, 26], ctx) as number;
    const friday = reg.call("DATE", [2026, 10, 30], ctx) as number;
    const networkdays = reg.call("NETWORKDAYS", [monday, friday], ctx);
    assertEqual(networkdays, 5);
  });
});

describe("Functions: Lookup and Reference", () => {
  it("performs exact and binary lookups with VLOOKUP and XLOOKUP", () => {
    const table = new TMatrix([
      ["SKU101", "Widget", 19.99],
      ["SKU102", "Gadget", 29.99],
      ["SKU103", "Doohickey", 9.99]
    ]);

    const vlookupRes = reg.call("VLOOKUP", ["SKU102", table, 2, false], ctx);
    assertEqual(vlookupRes, "Gadget");

    const keys = TMatrix.colVector(["A", "B", "C", "D"]);
    const vals = TMatrix.colVector([10, 20, 30, 40]);
    const xlookupRes = reg.call("XLOOKUP", ["C", keys, vals], ctx);
    assertEqual(xlookupRes, 30);
  });

  it("slices dimensions with TAKE and CHOOSECOLS", () => {
    const mat = new TMatrix([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9]
    ]);

    const takeRes = reg.call("TAKE", [mat, 2, 2], ctx) as TMatrix;
    assertDeepEqual(takeRes.toArray(), [
      [1, 2],
      [4, 5]
    ]);

    const chooseRes = reg.call("CHOOSECOLS", [mat, 3, 1], ctx) as TMatrix;
    assertDeepEqual(chooseRes.toArray(), [
      [3, 1],
      [6, 4],
      [9, 7]
    ]);
  });
});

describe("Functions: Dynamic Array Operators", () => {
  it("filters and sorts arrays with FILTER, SORT, and UNIQUE", () => {
    const data = new TMatrix([
      ["Alice", 85],
      ["Bob", 62],
      ["Charlie", 92],
      ["Dave", 74]
    ]);
    const cond = TMatrix.colVector([true, false, true, false]);
    const filterRes = reg.call("FILTER", [data, cond], ctx) as TMatrix;
    assertDeepEqual(filterRes.toArray(), [
      ["Alice", 85],
      ["Charlie", 92]
    ]);

    const seqRes = reg.call("SEQUENCE", [3, 2, 10, 5], ctx) as TMatrix;
    assertDeepEqual(seqRes.toArray(), [
      [10, 15],
      [20, 25],
      [30, 35]
    ]);

    const dupData = TMatrix.colVector(["A", "B", "A", "C", "B"]);
    const uniqRes = reg.call("UNIQUE", [dupData], ctx) as TMatrix;
    assertDeepEqual(uniqRes.toArray(), [["A"], ["B"], ["C"]]);
  });
});

describe("Functions: Type Reflection and Diagnostics", () => {
  it("checks types with ISBLANK, ISNUMBER, and TYPE", () => {
    assertEqual(reg.call("ISBLANK", [null], ctx), true);
    assertEqual(reg.call("ISBLANK", ["hello"], ctx), false);
    assertEqual(reg.call("ISNUMBER", [42], ctx), true);
    assertEqual(reg.call("ISNUMBER", ["42"], ctx), false);
    assertEqual(reg.call("TYPE", [100], ctx), 1);
    assertEqual(reg.call("TYPE", ["text"], ctx), 2);
    assertEqual(reg.call("TYPE", [true], ctx), 4);
    assertEqual(reg.call("TYPE", [TrellisError.naError()], ctx), 16);
    assertEqual(reg.call("TYPE", [new TMatrix([[1]])], ctx), 64);
  });
});


describe("Finite median arithmetic", () => {
  it("keeps extreme same-sign and subnormal endpoints finite", () => {
    const max = Number.MAX_VALUE;
    assertEqual(reg.call("MEDIAN", [max, max], ctx), max);
    assertEqual(reg.call("MEDIAN", [-max, -max], ctx), -max);
    assertEqual(reg.call("MEDIAN", [-max, max], ctx), 0);
    assertEqual(reg.call("MEDIAN", [Number.MIN_VALUE, Number.MIN_VALUE], ctx), Number.MIN_VALUE);
    assertEqual(reg.call("MEDIAN", [max / 2, max], ctx), max * 0.75);
  });
});


describe("Finite arithmetic mean", () => {
  it("preserves extreme averages and low-order signed residuals", () => {
    const max=Number.MAX_VALUE;
    assertEqual(reg.call("AVERAGE",[max,max],ctx),max);
    assertEqual(reg.call("AVERAGE",[Number.MIN_VALUE,Number.MIN_VALUE],ctx),Number.MIN_VALUE);
    assertEqual(reg.call("AVERAGE",[1e16,1,-1e16],ctx),1/3);
    assertEqual(reg.call("AVERAGE",[-max,max],ctx),0);
    assertEqual(reg.call("AVERAGEIF",[TMatrix.colVector([1,1,0]),1,TMatrix.colVector([max,max,0])],ctx),max);
  });
});

describe("Finite scaled deviation", () => {
  it("keeps representable variance and deviation at extreme scales", () => {
    for (const scale of [1e-200, 1, 1e200]) {
      const pop = reg.call("STDEV.P", [-scale,scale], ctx) as number;
      const sample = reg.call("STDEV.S", [-scale,scale], ctx) as number;
      assertCloseTo(pop/scale, 1, 1e-14);
      assertCloseTo(sample/scale, Math.SQRT2, 1e-14);
    }
    const v = reg.call("VAR.P", [-1.2e154, 1.2e154], ctx) as number;
    assertCloseTo(v/1e308, 1.44, 1e-14);
    assertEqual(reg.call("STDEV.P", [Number.MAX_VALUE, Number.MAX_VALUE], ctx), 0);
    assertEqual(reg.call("STDEV.P", [-Number.MAX_VALUE, Number.MAX_VALUE], ctx), Number.MAX_VALUE);
    assertEqual(reg.call("VAR.S", [1,3], ctx), 2);
  });
});


describe("Functions: signed modulo extreme finite operands", () => {
  it("preserves a small same-sign remainder and avoids intermediate overflow", () => {
    for (const [n, d, expected] of [
      [1, 1e16, 1], [-1, -1e16, -1], [1e308, 1.5e308, 1e308],
      [-1e308, -1.5e308, -1e308], [-5, 3, 1], [5, -3, -1], [6, -3, 0]
    ]) assertEqual(reg.call("MOD", [n!, d!], ctx), expected);
  });
});


describe("Functions: centered Pearson correlation", () => {
  it("preserves correlation under large translations and tiny or huge scales", () => {
    for (const [x,y,expected] of [
      [[1e12,1e12+1,1e12+2], [2e12+4,2e12+2,2e12], -1],
      [[1e-300,2e-300,3e-300], [1,2,3], 1],
      [[-Number.MAX_VALUE,0,Number.MAX_VALUE], [3,2,1], -1],
      [[1,2,3], [1,4,1], 0]
    ] as [number[],number[],number][]) {
      const result = reg.call("CORREL", [TMatrix.colVector(y), TMatrix.colVector(x)], ctx) as number;
      assertEqual(Number.isFinite(result), true);
      assertCloseTo(result, expected, 1e-12);
    }
  });
});


describe("Functions: directed decimal rounding exact boundaries", () => {
  it("does not move already quantized decimal inputs by one unit", () => {
    for (const [value, digits, up, down] of [
      [1.1,2,1.1,1.1], [1.15,2,1.15,1.15], [-1.1,2,-1.1,-1.1],
      [-1.15,2,-1.15,-1.15], [1.151,2,1.16,1.15], [-1.151,2,-1.16,-1.15],
      [151,-1,160,150], [Number.MAX_VALUE,2,Number.MAX_VALUE,Number.MAX_VALUE]
    ]) {
      assertEqual(reg.call("ROUNDUP", [value!,digits!], ctx), up);
      assertEqual(reg.call("ROUNDDOWN", [value!,digits!], ctx), down);
    }
  });
});

describe("Functions: nearest decimal rounding exact integral boundaries", () => {
  it("does not shift a large integral magnitude or overflow scaled intermediates", () => {
    for (const [value, digits, expected] of [
      [4503599627370495, 0, 4503599627370495],
      [4503599627370497, 0, 4503599627370497],
      [-4503599627370495, 0, -4503599627370495],
      [Number.MAX_VALUE, 2, Number.MAX_VALUE],
      [-Number.MAX_VALUE, 2, -Number.MAX_VALUE],
      [1.005,2,1.01],[-1.005,2,-1.01],
      [125,-1,130],[-125,-1,-130],
      [1.49,0,1],[1.5,0,2]
    ]) assertEqual(reg.call("ROUND", [value!,digits!], ctx), expected);
  });
});

describe("Functions: finite signed summation", () => {
  it("retains residuals and recovers a finite sum after intermediate overflow", () => {
    const max = Number.MAX_VALUE, tiny = Number.MIN_VALUE;
    for (const [xs, expected] of [
      [[1e16,1,-1e16],1],
      [[-1e16,-1,1e16],-1],
      [[max,max,-max],max],
      [[-max,-max,max],-max],
      [[max,max,-max,-max,tiny],tiny],
      [[-max,-max,max,max,-tiny],-tiny],
      [[max,max,-max,-max],0],
      [[max,max,-max,2 ** 970],Infinity],
      [[max,max,-max,2 ** 969],max]
    ] as [number[],number][]) {
      assertEqual(reg.call("SUM", [TMatrix.colVector(xs)], ctx), expected);
    }
    for (let i=-20;i<=20;i++) {
      assertEqual(reg.call("SUM", [1e16, i, -1e16], ctx), i);
    }
  });
});


describe("Functions: centered finite least-squares slope", () => {
  it("preserves a representable slope when raw moments overflow or cancel", () => {
    const max=Number.MAX_VALUE, tiny=Number.MIN_VALUE;
    for (const [x,y,expected] of [
      [[1e12,1e12+1,1e12+2],[4,2,0],-2],
      [[1e-300,2e-300,3e-300],[1e-300,2e-300,3e-300],1],
      [[-max,0,max],[-max,0,max],1],
      [[-max,0,max],[max,0,-max],-1],
      [[tiny,2*tiny,3*tiny],[2*tiny,4*tiny,6*tiny],2],
      [[1e200,2e200,3e200],[1e100,2e100,3e100],1e-100],
      [[1e-200,2e-200,3e-200],[1e-100,2e-100,3e-100],1e100],
      [[1,2,3],[7,7,7],0],
      [[0,1,2,3],[2,1,4,3],0.6]
    ] as [number[],number[],number][]) {
      const actual = reg.call("SLOPE", [TMatrix.colVector(y), TMatrix.colVector(x)], ctx) as number;
      assertEqual(Number.isFinite(actual), true);
      if (expected === 0) assertEqual(actual, 0);
      else assertCloseTo(actual / expected, 1, 1e-12);
    }
    let error: unknown;
    try { reg.call("SLOPE", [TMatrix.colVector([1,2]), TMatrix.colVector([7,7])], ctx); }
    catch (caught) { error = caught; }
    assertEqual(error instanceof TrellisError && error.code === "#DIV/0!", true);
  });
});


describe("Functions: centered finite fitted-line evaluation", () => {
  it("does not overflow a constant response or lose small centered predictions", () => {
    const max=Number.MAX_VALUE;
    const constant=TMatrix.colVector([max,max,max]);
    const x=TMatrix.colVector([1,2,3]);
    assertEqual(reg.call("INTERCEPT",[constant,x],ctx),max);
    assertEqual(reg.call("FORECAST",[2,constant,x],ctx),max);
    const offset=1e16;
    const xs=TMatrix.colVector([offset,offset+2,offset+4]);
    const ys=TMatrix.colVector([0.125,0.25,0.375]);
    assertCloseTo(reg.call("FORECAST",[offset+2,ys,xs],ctx) as number,0.25,1e-15);
    assertCloseTo(reg.call("FORECAST",[offset+6,ys,xs],ctx) as number,0.5,1e-15);
    const fractional=TMatrix.colVector([0.1,0.2,0.3]);
    assertCloseTo(reg.call("FORECAST",[offset+2,fractional,xs],ctx) as number,0.2,1e-15);
  });
});


describe("Functions: finite conditional summation", () => {
  it("uses the same compensated exact fallback as SUM on matched cells only", () => {
    const max=Number.MAX_VALUE, tiny=Number.MIN_VALUE;
    for (const [values, expected] of [
      [[1e16,1,-1e16],1],
      [[max,max,-max],max],
      [[max,max,-max,-max,tiny],tiny],
      [[-max,-max,max,max,-tiny],-tiny],
      [[max,max],Infinity],
      [[1,2,3],6]
    ] as [number[],number][]) {
      const labels=TMatrix.colVector([...values.map(()=>1),0,1]);
      const valuesWithIgnored=TMatrix.colVector([...values,max,"ignored"]);
      const second=TMatrix.colVector([...values.map(()=>2),2,0]);
      assertEqual(reg.call("SUMIF",[labels,1,valuesWithIgnored],ctx),expected);
      assertEqual(reg.call("SUMIFS",[valuesWithIgnored,labels,1,second,2],ctx),expected);
      assertEqual(reg.call("SUMIF",[labels,3,valuesWithIgnored],ctx),0);
    }
  });
});

describe("Functions: subnormal percentile and median midpoints", () => {
  it("rounds adjacent midpoint ties once and preserves constant samples", () => {
    const u=Number.MIN_VALUE, max=Number.MAX_VALUE;
    for(let a=-8;a<=8;a++) for(let b=a;b<=8;b++){
      const half=(a+b)/2;
      const floor=Math.floor(half);
      const rounded=half-floor===0.5 ? (floor%2===0?floor:floor+1) : half;
      const normalized=(x: number)=>x===0?0:x;
      const expected=normalized(rounded*u);
      const row=TMatrix.rowVector([a*u,b*u]);
      assertEqual(normalized(reg.call("MEDIAN",[row],ctx) as number),expected);
      assertEqual(normalized(reg.call("PERCENTILE",[row,0.5],ctx) as number),expected);
      assertEqual(normalized(reg.call("PERCENTILE.INC",[row,0.5],ctx) as number),expected);
      assertEqual(normalized(reg.call("QUARTILE.INC",[row,2],ctx) as number),expected);
    }
    assertEqual(reg.call("PERCENTILE",[TMatrix.rowVector([u,u]),0.5],ctx),u);
    assertEqual(reg.call("MEDIAN",[TMatrix.rowVector([max,max])],ctx),max);
    assertEqual(reg.call("PERCENTILE",[TMatrix.rowVector([-max,max]),0.5],ctx),0);
  });
});

describe("Functions: non-midpoint subnormal percentile ties", () => {
  it("rounds exact eighth-point interpolants before leaving integer units", () => {
    const u=Number.MIN_VALUE;
    for(let a=-8;a<=8;a++) for(let b=a;b<=8;b++) for(let k=1;k<8;k++){
      const units=(a*(8-k)+b*k)/8;
      const lo=Math.floor(units), delta=units-lo;
      const rounded=delta<0.5?lo:delta>0.5?lo+1:lo%2===0?lo:lo+1;
      const expected=rounded*u;
      const row=TMatrix.rowVector([a*u,b*u]);
      const actual=reg.call("PERCENTILE",[row,k/8],ctx) as number;
      assertEqual(actual===0?0:actual,expected===0?0:expected);
    }
    assertEqual(reg.call("QUARTILE.INC",[TMatrix.rowVector([u,3*u]),1],ctx),2*u);
  });
});


describe("Functions: exact mean after overflowed cancellation", () => {
  it("divides represented finite sums before final binary64 rounding", () => {
    const m=Number.MAX_VALUE, r=1e-100, u=Number.MIN_VALUE;
    for(const [values, expected] of [
      [[m,m,-m,-m,r],r/5],
      [[-m,-m,m,m,-r],-r/5],
      [[m,m,-m,-m,5*u],u],
      [[m,m],m],
      [[1,2,3],2]
    ] as [number[],number][]) {
      const cells=TMatrix.rowVector(values);
      assertEqual(reg.call("AVERAGE",[cells],ctx),expected);
      assertEqual(reg.call("AVERAGEIF",[TMatrix.rowVector(values.map(()=>1)),1,cells],ctx),expected);
    }
  });
});


describe("Functions: exact finite covariance", () => {
  it("retains offsets, mixed scales and subnormal rounding", () => {
    const offset = 2 ** 53;
    const a = TMatrix.rowVector([offset, offset + 2]);
    assertEqual(reg.call("COVARIANCE.S", [a, a], ctx), 2);
    assertEqual(reg.call("COVARIANCE.P", [a, a], ctx), 1);
    const reverse = TMatrix.rowVector([offset + 2, offset]);
    assertEqual(reg.call("COVARIANCE.S", [a, reverse], ctx), -2);
    const flat = TMatrix.rowVector([Number.MAX_VALUE, Number.MAX_VALUE]);
    const small = TMatrix.rowVector([1, 2]);
    assertEqual(reg.call("COVARIANCE.S", [flat, small], ctx), 0);
    assertEqual(reg.call("COVARIANCE.P", [flat, small], ctx), 0);
    const huge = TMatrix.rowVector([-1e308, 1e308]);
    const tiny = TMatrix.rowVector([-1e-308, 1e-308]);
    assertEqual(reg.call("COVARIANCE.P", [huge, tiny], ctx), 1e308 * 1e-308);
    assertEqual(reg.call("COVARIANCE.S", [huge, tiny], ctx), 2 * (1e308 * 1e-308));
    const subnormal = TMatrix.rowVector([0, 2 * Number.MIN_VALUE]);
    assertEqual(reg.call("COVARIANCE.S", [subnormal, TMatrix.rowVector([0, 1])], ctx), Number.MIN_VALUE);
    assertEqual(reg.call("COVARIANCE.P", [subnormal, TMatrix.rowVector([0, 1])], ctx), 0);
  });
});

describe("Functions: offset-invariant finite dispersion", () => {
  it("centers represented residuals before rounding the absolute mean", () => {
    for (const a of [2 ** 53, -(2 ** 53) - 2, 1e16]) {
      for (const values of [[a, a + 2], [a + 2, a], [0, 2]]) {
        const row = TMatrix.rowVector(values);
        assertEqual(reg.call("VAR.S", [row], ctx), 2);
        assertEqual(reg.call("VAR.P", [row], ctx), 1);
        assertCloseTo(reg.call("STDEV.S", [row], ctx) as number, Math.sqrt(2), 1e-14);
        assertEqual(reg.call("STDEV.P", [row], ctx), 1);
      }
    }
  });
});

describe("Functions: finite compensated mean before division", () => {
  it("retains the exact residual through division even without overflow", () => {
    const a = 2 ** 53;
    for (const [values, expected] of [
      [[a, 1, 0], 3002399751580331],
      [[0, -1, -a], -3002399751580331],
      [[a, 1, -a], 1 / 3],
      [[1, 2, 3], 2]
    ] as [number[], number][]) {
      const row = TMatrix.rowVector(values);
      assertEqual(reg.call("AVERAGE", [row], ctx), expected);
      assertEqual(reg.call("AVERAGEIF", [TMatrix.rowVector([1, 1, 1]), 1, row], ctx), expected);
    }
  });
});


describe("Functions: subnormal dispersion", () => {
  it("centers tiny residuals before the mean rounds to a subnormal unit", () => {
    const u = Number.MIN_VALUE;
    for (let a=-8; a<=8; a++) {
      for (let b=a; b<=8; b++) {
        const delta=b-a, lo=Math.floor(delta/2);
        const expected=(delta%2===0 || lo%2===0 ? lo : lo+1)*u;
        for (const values of [[a*u,b*u],[b*u,a*u]]) {
          const row=TMatrix.rowVector(values);
          assertEqual(reg.call("STDEV.P",[row],ctx),expected);
          assertEqual(reg.call("STDEV.S",[row],ctx),Math.round(delta/Math.SQRT2)*u);
          assertEqual(reg.call("VAR.P",[row],ctx),0);
        }
      }
    }
  });
});


describe("Functions: representable normal distribution tails and densities", () => {
  it("preserves small lower tails and finite standardized extreme differences", () => {
    assertEqual(reg.call("NORM.DIST", [0,0,1,true], ctx), 0.5);
    for (const [z, expected] of [
      [-1,0.15865525393145707],[-2,0.02275013194817922],
      [-4,3.1671241833119965e-5],[-8,6.220960574271819e-16],
      [-10,7.619853024160593e-24],[-20,2.7536241186063314e-89],
      [-30,4.906713927148764e-198]
    ]) {
      const actual = reg.call("NORM.DIST", [z!,0,1,true], ctx) as number;
      assertCloseTo(actual / expected!, 1, 1e-12);
    }
    const max=Number.MAX_VALUE;
    assertCloseTo(reg.call("NORM.DIST", [max,-max,max,true], ctx) as number, 0.9772498680518208, 1e-14);
    assertCloseTo((reg.call("NORM.DIST",[0,0,max,false],ctx) as number)/2.219190097936194e-309,1,1e-12);
    assertCloseTo((reg.call("NORM.DIST",[4e-299,0,1e-300,false],ctx) as number)/1.463270250838277e-48,1,1e-12);
  });
});


describe("Functions: finite product range recovery", () => {
  it("recovers finite products across intermediate overflow and subnormal rounding", () => {
    const max = Number.MAX_VALUE, min = Number.MIN_VALUE;
    for (const [values, expected] of [
      [[max, 2, 0.5], max],
      [[max, -2, 0.5], -max],
      [[max, max, 0], 0],
      [[min, 0.5, 2], min],
      [[min, 1.5, 2], 3 * min],
      [[-min, 0.5, 2], -min],
      [[2 ** 1023, 2 ** 1023, 2 ** -1023, 2 ** -1023], 1],
      [[2 ** -1022, 2 ** -1022, 2 ** 1022, 2 ** 1022], 1],
      [[max, 2], Infinity],
      [[min, 0.5], 0]
    ] as [number[], number][]) {
      assertEqual(reg.call("PRODUCT", values, ctx), expected);
    }
  });
});


describe("Functions: exact affine forecast evaluation", () => {
  it("retains half-subnormal predictor centers before combining the fitted line", () => {
    const u = Number.MIN_VALUE;
    for (const [xs, ys, intercept, target, expected] of [
      [[0,u],[0,2*u],0,u,2*u],
      [[u,2*u],[0,2*u],-2*u,2*u,2*u],
      [[0,u],[2*u,0],2*u,0,2*u],
      [[0,u],[0,2*u],0,2*u,4*u],
      [[0,1],[1,3],1,2,5]
    ] as [number[],number[],number,number,number][]) {
      const x=TMatrix.rowVector(xs), y=TMatrix.rowVector(ys);
      assertEqual(reg.call("INTERCEPT",[y,x],ctx),intercept);
      assertEqual(reg.call("FORECAST",[target,y,x],ctx),expected);
    }
  });
});

describe("Functions: subnormal normal density intermediates", () => {
  it("retains finite densities when a Gaussian factor rounds subnormally", () => {
    // Reference values calculated from the logarithmic density with
    // the represented x and sigma; compare the relative error.
    for (const [x,sigma,expected] of [
      [3.86e-299,1e-300,1.1487008370543929e-24],
      [3.859e-299,1e-300,1.6897517030457546e-24],
      [3.86e-309,1e-310,1.1487008370493208e-14],
      [3.85e-309,1e-310,5.425155181311266e-13],
    ] as const) {
      assertCloseTo((reg.call("NORM.DIST",[x,0,sigma,false],ctx) as number)/expected,1,1e-10);
    }
    assertCloseTo(reg.call("NORM.DIST",[0,0,1,false],ctx) as number,0.3989422804014327,1e-15);
  });
});


describe("Functions: percentile interpolation after cancellation", () => {
  it("retains exact binary residuals for opposite-sign endpoints", () => {
    const p = 2 ** -53, big = 2 ** 53;
    for (const [a,b,k,expected] of [
      [-big,1,1-p,-p],
      [-1,big,p,p],
      [-Number.MAX_VALUE,Number.MAX_VALUE,0.25,-Number.MAX_VALUE / 2],
      [-Number.MAX_VALUE,Number.MAX_VALUE,0.75,Number.MAX_VALUE / 2],
      [1,5,0.25,2],
    ] as const) {
      const row=TMatrix.rowVector([a,b]);
      assertEqual(reg.call("PERCENTILE",[row,k],ctx),expected);
      assertEqual(reg.call("PERCENTILE.INC",[row,k],ctx),expected);
    }
  });
});


describe("Functions: SUMPRODUCT shape contract", () => {
  it("rejects equal-size arrays with different rows or columns", () => {
    const row = TMatrix.rowVector([1,2,3,4]);
    const column = TMatrix.colVector([1,2,3,4]);
    const square = new TMatrix([[1,2],[3,4]]);
    for (const args of [[row,column],[square,row],[column,square],[square,square,row]]) {
      let error: unknown;
      try { reg.call("SUMPRODUCT", args, ctx); }
      catch (caught) { error = caught; }
      assertEqual(error instanceof TrellisError && error.code === "#VALUE!", true);
    }
    assertEqual(reg.call("SUMPRODUCT", [square,new TMatrix([[2,3],[4,5]])],ctx),40);
    assertEqual(reg.call("SUMPRODUCT", [0,TMatrix.scalar(7)],ctx),0);
    assertEqual(reg.call("SUMPRODUCT", [row,row],ctx),30);
  });
});


describe("Functions: exact finite factorial", () => {
  it("rounds each representable factorial once from exact integer products", () => {
    for (let n=0; n<=170; n++) {
      let exact=1n;
      // Independent descending integer product, exact before Number conversion.
      for (let k=n; k>1; k--) exact*=BigInt(k);
      assertEqual(reg.call("FACT",[n],ctx),Number(exact));
    }
    assertEqual(reg.call("FACT",[28.9],ctx),3.0488834461171387e29);
    assertEqual(reg.call("FACT",[170],ctx),7.257415615307999e306);
    for (const n of [-1,171]) {
      let error: unknown;
      try { reg.call("FACT",[n],ctx); } catch (caught) { error=caught; }
      assertEqual(error instanceof TrellisError && error.code==="#NUM!",true);
    }
  });
});

describe("Functions: finite angle conversions", () => {
  it("keeps representable radian and degree conversions finite", () => {
    for (const sign of [-1, 1]) {
      const angle = sign * 1e308;
      const rad = reg.call("RADIANS", [angle], ctx) as number;
      assertEqual(Number.isFinite(rad), true);
      assertCloseTo(rad / angle, Math.PI / 180, 1e-15);
      const input = sign * 1e306;
      const deg = reg.call("DEGREES", [input], ctx) as number;
      assertEqual(Number.isFinite(deg), true);
      assertCloseTo(deg / input, 180 / Math.PI, 1e-13);
    }
    assertCloseTo(reg.call("RADIANS", [180], ctx) as number, Math.PI, 1e-15);
    assertCloseTo(reg.call("DEGREES", [Math.PI], ctx) as number, 180, 1e-13);
    assertEqual(reg.call("DEGREES", [0], ctx), 0);
    assertEqual(reg.call("RADIANS", [0], ctx), 0);
  });
});

describe("Functions: finite paired dot product boundaries", () => {
  it("retains an exact finite residual after overflowing and underflowing products", () => {
    function check(a: number[], b: number[], expected: number): void {
      assertEqual(reg.call("SUMPRODUCT", [TMatrix.rowVector(a), TMatrix.rowVector(b)], ctx), expected);
      const matrix = reg.call("MMULT", [TMatrix.rowVector(a), TMatrix.colVector(b)], ctx) as TMatrix;
      assertEqual(matrix.get(0, 0), expected);
    }
    const u = Number.MIN_VALUE;
    check([1e308, -1e308, 1], [2, 2, 1], 1);
    check([1e308, 1, -1e308], [2, 1, 2], 1);
    check([u, u], [0.5, 0.5], u);
    check([-u, -u], [0.5, 0.5], -u);
    check([1e16, 1, -1e16], [1, 1, 1], 1);
    check([1 + 2 ** -52, 1], [1 + 2 ** -52, -(1 + 2 ** -51)], 2 ** -104);
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
      const expected = Number(BigInt(a) * BigInt(b) - 2n * BigInt(a) + 3n * BigInt(b));
      check([a, a, b], [b, -2, 3], expected);
    }
  });
});


describe("Functions: Finite integer order statistics", () => {
  it("matches literal sorted ranks for bounded, wide and signed-zero inputs", () => {
    let state = 0x8d31c3f2;
    const next = () => { state=(Math.imul(state,1664525)+1013904223)>>>0; return state>>>24; };
    for(const n of [511,512,513,1024,1025]) {
      for(const offset of [-300,0,200,Number.MAX_SAFE_INTEGER-255,-Number.MAX_SAFE_INTEGER]) {
        const values=Array.from({length:n},()=>offset+next());
        const row=TMatrix.rowVector(values);
        const sorted=values.slice().sort((a,b)=>a-b);
        const low=sorted[Math.floor((n-1)/2)]!, high=sorted[Math.floor(n/2)]!;
        assertEqual(reg.call("MEDIAN",[row],ctx),n%2?high:(low+high)/2);
        assertEqual(reg.call("PERCENTILE",[row,0],ctx),sorted[0]!);
        assertEqual(reg.call("PERCENTILE",[row,1],ctx),sorted[n-1]!);
        if(Math.abs(offset)<1000) for(const k of [0.125,0.25,0.5,0.875]) {
          const r=k*(n-1), a=sorted[Math.floor(r)]!, b=sorted[Math.ceil(r)]!;
          const expected=a+(b-a)*(r-Math.floor(r));
          assertEqual(reg.call("PERCENTILE",[row,k],ctx),expected);
          assertEqual(reg.call("PERCENTILE.INC",[row,k],ctx),expected);
        }
      }
    }
    const wide=Array.from({length:1024},(_,i)=>i%2?1e100:-1e100);
    assertEqual(reg.call("MEDIAN",[TMatrix.rowVector(wide)],ctx),0);
    const zeros=Array.from({length:513},(_,i)=>i===256?-0:0);
    // Stable sorting preserves the selected signed zero.
    assertEqual(Object.is(reg.call("MEDIAN",[TMatrix.rowVector(zeros)],ctx),-0),true);
    const values=Array.from({length:65536},()=>next());
    const row=TMatrix.rowVector(values);
    const reference=()=>{const a=values.slice().sort((x,y)=>x-y);return (a[32767]!+a[32768]!)/2;};
    const expected=reference();
    const timed=(fn:()=>unknown)=>{
      const samples:number[]=[];
      for(let i=0;i<5;i++){
        const start=Date.now();
        for(let repeat=0;repeat<12;repeat++) assertEqual(fn(),expected);
        samples.push(Date.now()-start);
      }
      return samples.sort((a,b)=>a-b)[2]!;
    };
    console.log("65536-value median (12 calls) ms: literal sort="+timed(reference)+" complete registry="+timed(()=>reg.call("MEDIAN",[row],ctx)));
  });
});
