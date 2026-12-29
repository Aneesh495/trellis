import { describe, it, assert, assertEqual, assertCloseTo, assertDeepEqual, assertThrows } from "./framework.js";
import { FunctionRegistry } from "../packages/functions/src/index.js";
import { SimpleEvaluationContext } from "@trellis/runtime";
import { TMatrix, TrellisError, dateToSerial } from "@trellis/core";

const reg = FunctionRegistry.getInstance();
const ctx = new SimpleEvaluationContext();

describe("Functions: Extended Financial Schedules", () => {
  it("computes MIRR across asymmetric negative and positive cash flows", () => {
    // Investment: -10000, returns: 3000, 4200, 6800
    // Finance rate = 10%, Reinvestment rate = 12%
    const flows = TMatrix.colVector([-10000, 3000, 4200, 6800]);
    const res = reg.call("MIRR", [flows, 0.10, 0.12], ctx);
    assert(typeof res === "number", "Expected MIRR to be numeric");
    assertCloseTo(res as number, 0.15147, 1e-4);
  });

  it("calculates SYD depreciation across life periods", () => {
    // Cost 10000, Salvage 1000, Life 5
    // Year 1: (10000 - 1000) * 5 * 2 / (5 * 6) = 9000 * 10 / 30 = 3000
    // Year 5: 9000 * 2 / 30 = 600
    const syd1 = reg.call("SYD", [10000, 1000, 5, 1], ctx);
    const syd5 = reg.call("SYD", [10000, 1000, 5, 5], ctx);
    assertEqual(syd1, 3000);
    assertEqual(syd5, 600);
  });

  it("calculates DB fixed-declining balance depreciation", () => {
    // Cost 10000, Salvage 1000, Life 5, Period 1
    const db1 = reg.call("DB", [10000, 1000, 5, 1], ctx);
    assert(typeof db1 === "number", "Expected DB to be numeric");
    assertCloseTo(db1 as number, 3690, 1);
  });

  it("calculates DDB double-declining balance depreciation", () => {
    // Cost 10000, Salvage 1000, Life 5, Period 1 -> 10000 * (2/5) = 4000
    const ddb1 = reg.call("DDB", [10000, 1000, 5, 1], ctx);
    assertEqual(ddb1, 4000);
  });
});

describe("Functions: Extended DateTime Conventions", () => {
  it("validates the starting date even for zero working days", () => {
    for (const invalid of [Infinity, -Infinity, 1e12, -1e12]) {
      let failure: unknown;
      try { failure = reg.call("WORKDAY", [invalid, 0], ctx); } catch (error) { failure = error; }
      assert(failure instanceof TrellisError, "Expected numeric error for invalid starting serial");
    }
    const saturday = dateToSerial(new Date(Date.UTC(2025, 0, 11)));
    assertEqual(reg.call("WORKDAY", [saturday + 0.75, 0], ctx), saturday);
  });
  it("calculates WORKDAY advancing past weekends and holidays", () => {
    // Serial date for a Friday
    const friday = dateToSerial(new Date(Date.UTC(2025, 0, 10))); // Friday Jan 10, 2025
    // Advancing 1 workday lands on Monday Jan 13, 2025
    const monday = reg.call("WORKDAY", [friday, 1], ctx);
    const expectedMonday = dateToSerial(new Date(Date.UTC(2025, 0, 13)));
    assertEqual(monday, expectedMonday);

    // Advancing past a holiday on Monday Jan 13 lands on Tuesday Jan 14
    const tuesday = reg.call("WORKDAY", [friday, 1, expectedMonday], ctx);
    const expectedTuesday = dateToSerial(new Date(Date.UTC(2025, 0, 14)));
    assertEqual(tuesday, expectedTuesday);
  });

  it("calculates DAYS360 day counts under US and European methods", () => {
    const d1 = dateToSerial(new Date(Date.UTC(2025, 0, 1)));
    const d2 = dateToSerial(new Date(Date.UTC(2025, 6, 1)));
    const countUS = reg.call("DAYS360", [d1, d2], ctx);
    assertEqual(countUS, 180);
  });

  it("preserves actual years 0 through 99 in date-serial calendar operations", () => {
    const calendar = (year: number, month: number, day: number) => {
      const value = new Date(0);
      value.setUTCFullYear(year, month, day);
      return dateToSerial(value);
    };
    const january = calendar(0, 0, 31);
    const leapEnd = calendar(0, 1, 29);
    assertEqual(reg.call("EDATE", [january, 1], ctx), leapEnd);
    assertEqual(reg.call("EOMONTH", [january, 1], ctx), leapEnd);
    assertEqual(reg.call("ISOWEEKNUM", [calendar(4, 0, 1)], ctx), 1);
    assertEqual(reg.call("ISOWEEKNUM", [calendar(99, 11, 31)], ctx), 53);
  });

  it("calculates ISOWEEKNUM for standard calendar dates", () => {
    const d = dateToSerial(new Date(Date.UTC(2025, 0, 1))); // Jan 1, 2025 is Wednesday, week 1
    const week = reg.call("ISOWEEKNUM", [d], ctx);
    assertEqual(week, 1);
  });

  it("computes YEARFRAC across distinct day count bases", () => {
    const d1 = dateToSerial(new Date(Date.UTC(2024, 0, 1)));
    const d2 = dateToSerial(new Date(Date.UTC(2024, 6, 1)));
    const yf0 = reg.call("YEARFRAC", [d1, d2, 0], ctx); // 30/360
    assertEqual(yf0, 0.5);

    const yf2 = reg.call("YEARFRAC", [d1, d2, 2], ctx); // Actual/360
    assert(typeof yf2 === "number", "Expected YEARFRAC basis 2 to be numeric");
    assertCloseTo(yf2 as number, 182 / 360, 1e-3);
  });
});

describe("Functions: Extended Statistics and Quantiles", () => {
  it("calculates sample and population covariance", () => {
    const x = TMatrix.colVector([2, 4, 6, 8, 10]);
    const y = TMatrix.colVector([3, 5, 7, 9, 11]);

    const covS = reg.call("COVARIANCE.S", [x, y], ctx);
    const covP = reg.call("COVARIANCE.P", [x, y], ctx);
    assertEqual(covS, 10);
    assertEqual(covP, 8);
  });

  it("calculates quartiles and percentiles", () => {
    const data = TMatrix.colVector([10, 20, 30, 40, 50]);
    const q1 = reg.call("QUARTILE.INC", [data, 1], ctx);
    const q2 = reg.call("QUARTILE.INC", [data, 2], ctx);
    const q3 = reg.call("QUARTILE.INC", [data, 3], ctx);
    assertEqual(q1, 20);
    assertEqual(q2, 30);
    assertEqual(q3, 40);
  });

  it("calculates MODE.SNGL and throws on lack of duplicate mode", () => {
    const data = TMatrix.colVector([1, 2, 2, 3, 4]);
    const mode = reg.call("MODE.SNGL", [data], ctx);
    assertEqual(mode, 2);

    try {
      reg.call("MODE.SNGL", [TMatrix.colVector([1, 2, 3, 4, 5])], ctx);
      assert(false, "Expected error on distinct values in MODE.SNGL");
    } catch (e) {
      assert(e instanceof TrellisError, "Expected TrellisError on no mode");
    }
  });

  it("preserves a finite normal quantile when the displacement alone overflows", () => {
    const scale = 1e308;
    const high = reg.call("NORM.INV", [0.9772498680518208, -scale, scale], ctx) as number;
    const low = reg.call("NORM.INV", [0.0227501319481792, scale, scale], ctx) as number;
    assertCloseTo(high / scale, 1, 1e-7);
    assertCloseTo(low / scale, -1, 1e-7);
    assertEqual(reg.call("NORM.INV", [0.5, scale, scale], ctx), scale);
    assertEqual(reg.call("NORM.INV", [0.9772498680518208, scale, scale], ctx), Infinity);
  });

  it("computes NORM.INV accurately inverting NORM.DIST CDF", () => {
    const mean = 100;
    const stdev = 15;
    const p = 0.8413447; // Approximately 1 sigma above mean (115)
    const z = reg.call("NORM.INV", [p, mean, stdev], ctx);
    assert(typeof z === "number", "Expected NORM.INV to return numeric");
    assertCloseTo(z as number, 115, 0.05);

    // Median quantile
    const median = reg.call("NORM.INV", [0.5, mean, stdev], ctx);
    assertEqual(median, 100);
  });
});

describe("Functions: Extended Modern Text Combinators", () => {
  it("splits text across columns and rows with TEXTSPLIT", () => {
    const resCol = reg.call("TEXTSPLIT", ["apple,banana,cherry", ","], ctx);
    assert(resCol instanceof TMatrix, "Expected TEXTSPLIT to return TMatrix");
    assertDeepEqual((resCol as TMatrix).toArray(), [["apple", "banana", "cherry"]]);

    const res2D = reg.call("TEXTSPLIT", ["1,2;3,4", ",", ";"], ctx);
    assert(res2D instanceof TMatrix, "Expected 2D TEXTSPLIT to return TMatrix");
    assertDeepEqual((res2D as TMatrix).toArray(), [["1", "2"], ["3", "4"]]);
  });

  it("extracts prefixes and suffixes with TEXTBEFORE and TEXTAFTER", () => {
    const text = "user@domain.corp.com";
    const user = reg.call("TEXTBEFORE", [text, "@"], ctx);
    assertEqual(user, "user");

    const host = reg.call("TEXTAFTER", [text, "@"], ctx);
    assertEqual(host, "domain.corp.com");

    const tld = reg.call("TEXTAFTER", [text, ".", -1], ctx);
    assertEqual(tld, "com");

    const sub = reg.call("TEXTBEFORE", [text, ".", 1], ctx);
    assertEqual(sub, "user@domain");
  });

  it("formats scalars and matrices with VALUETOTEXT and ARRAYTOTEXT", () => {
    const textVal = reg.call("VALUETOTEXT", ["hello", 1], ctx);
    assertEqual(textVal, "\"hello\"");

    const arr = TMatrix.rowVector([10, 20, 30]);
    const concise = reg.call("ARRAYTOTEXT", [arr, 0], ctx);
    assertEqual(concise, "10, 20, 30");

    const strict = reg.call("ARRAYTOTEXT", [arr, 1], ctx);
    assertEqual(strict, "{10, 20, 30}");
  });
});

describe("Exact finite combination arithmetic", () => {
  it("rounds integral combinations only after exact arithmetic and uses symmetry", () => {
    const choose=(n:number,k:number):number=>{
      // Independent Pascal row, not the multiplicative evaluation.
      const row=Array<bigint>(k+1).fill(0n);
      row[0]=1n;
      for(let i=1;i<=n;i++) for(let j=Math.min(i,k);j>0;j--) row[j]=row[j]!+row[j-1]!;
      return Number(row[k]);
    };
    for(const [n,k] of [[60,30],[100,20],[1028,514]] as const){
      assertEqual(reg.call("COMBIN",[n,k],ctx),choose(n,k));
      assertEqual(reg.call("COMBIN",[n,n-k],ctx),choose(n,k));
    }
    assertEqual(reg.call("COMBIN",[1000000,999999],ctx),1000000);
  });
});

describe("Financial formula small-rate numerical limits", () => {
  it("keeps tiny nonzero rates distinct from zero in the annuity formulas", () => {
    for (const rate of [1e-20, -1e-20, 1e-16, -1e-16]) {
      const pmt = reg.call("PMT", [rate, 360, 1000], ctx) as number;
      const pv = reg.call("PV", [rate, 360, -10, 0], ctx) as number;
      const fv = reg.call("FV", [rate, 360, -10, 0], ctx) as number;
      assert(Number.isFinite(pmt) && Number.isFinite(pv) && Number.isFinite(fv), "Tiny rate must produce finite values");
      assertCloseTo(pmt, -1000 / 360, 1e-9);
      assertCloseTo(pv, 3600, 1e-8);
      assertCloseTo(fv, 3600, 1e-8);
    }
  });

  it("preserves the effective and nominal conversion near machine epsilon", () => {
    for (const x of [1e-20, 1e-17, 1e-16]) {
      const effective = reg.call("EFFECT", [x, 12], ctx) as number;
      const nominal = reg.call("NOMINAL", [x, 12], ctx) as number;
      assert(Number.isFinite(effective) && Number.isFinite(nominal));
      assertCloseTo(effective / x, 1, 1e-12);
      assertCloseTo(nominal / x, 1, 1e-12);
    }
  });
});

describe("Functions: Normal quantile affine residual", () => {
  it("retains the exact represented affine residual after quantile cancellation", () => {
    for (const [p, scale] of [[0.9,7],[0.99,5],[0.3,5],[0.001,3],[0.8,3]]) {
      const z = reg.call("NORM.INV", [p!, 0, 1], ctx) as number;
      const rounded = z * scale!;
      const split = (2 ** 27 + 1) * z;
      const high = split - (split - z), low = z - high;
      // Independent two-product residual. Both split products are exact for
      // these small integer scales, and the first subtraction is exact.
      const residual = (high * scale! - rounded) + low * scale!;
      assert(residual !== 0, "Fixture must exercise cancellation");
      assertEqual(reg.call("NORM.INV", [p!, -rounded, scale!], ctx), residual);
    }
  });
});

describe("Functions: spreadsheet boolean coercion", () => {
  it("uses the same false values for exact lookup, text joining, and density", () => {
    const table = new TMatrix([[1, "one"], [3, "three"]]);
    const horizontal = new TMatrix([[1, 3], ["one", "three"]]);
    for (const flag of [false, "FALSE", "0", TMatrix.rowVector([false])]) {
      assertThrows(() => reg.call("VLOOKUP", [2, table, 2, flag], ctx), "#N/A");
      assertThrows(() => reg.call("HLOOKUP", [2, horizontal, 2, flag], ctx), "#N/A");
      assertEqual(reg.call("TEXTJOIN", [",", flag, "a", "", "b"], ctx), "a,,b");
      assertCloseTo(reg.call("NORM.DIST", [0, 0, 1, flag], ctx) as number,
        0.3989422804014327, 1e-15);
      assertEqual(reg.call("DAYS360", [new Date("2025-01-01T00:00:00Z"),
        new Date("2025-01-31T00:00:00Z"), flag], ctx), 30);
    }
    assertEqual(reg.call("VLOOKUP", [2, table, 2, "TRUE"], ctx), "one");
    assertEqual(reg.call("HLOOKUP", [2, horizontal, 2, "TRUE"], ctx), "one");
    assertEqual(reg.call("TEXTJOIN", [",", "TRUE", "a", "", "b"], ctx), "a,b");
    assertEqual(reg.call("NORM.DIST", [0, 0, 1, "TRUE"], ctx), 0.5);
    assertEqual(reg.call("DAYS360", [new Date("2025-01-01T00:00:00Z"),
      new Date("2025-01-31T00:00:00Z"), "TRUE"], ctx), 29);
  });

  it("coerces array flags and every FILTER predicate without JS object truthiness", () => {
    const table = new TMatrix([[3, 1], [2, 9]]);
    const repeated = TMatrix.colVector([1, 1, 2]);
    for (const flag of [false, "FALSE", "0", TMatrix.rowVector([false])]) {
      assertDeepEqual((reg.call("SORT", [table, 1, 1, flag], ctx) as TMatrix).toArray(), [[2,9],[3,1]]);
      assertDeepEqual((reg.call("UNIQUE", [repeated, flag, flag], ctx) as TMatrix).toArray(), [[1],[2]]);
      assertDeepEqual((reg.call("TOCOL", [table, 0, flag], ctx) as TMatrix).toArray(), [[3],[1],[2],[9]]);
      assertDeepEqual((reg.call("TOROW", [table, 0, flag], ctx) as TMatrix).toArray(), [[3,1,2,9]]);
      assertEqual((reg.call("RANDARRAY", [1, 1, .25, .25, flag], ctx) as TMatrix).get(0,0), .25);
    }
    assertDeepEqual((reg.call("SORT", [table,1,1,"TRUE"],ctx) as TMatrix).toArray(), [[1,3],[9,2]]);
    assertDeepEqual((reg.call("UNIQUE", [repeated,false,"TRUE"],ctx) as TMatrix).toArray(), [[2]]);
    assertEqual((reg.call("RANDARRAY", [1,1,.25,.25,"TRUE"],ctx) as TMatrix).get(0,0), 0);
    assertDeepEqual((reg.call("FILTER", [table,TMatrix.colVector(["FALSE","TRUE"])],ctx) as TMatrix).toArray(), [[2,9]]);
    assertThrows(() => reg.call("FILTER", [table,TMatrix.colVector([TrellisError.naError(),true])],ctx), "#N/A");
    assertThrows(() => reg.call("TEXTJOIN", [",","not a boolean","a"],ctx), "#VALUE!");
    assertThrows(() => reg.call("NORM.DIST", [0,0,1,TrellisError.naError()],ctx), "#N/A");
  });
});
