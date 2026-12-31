import { describe, it, assert, assertEqual, assertDeepEqual, assertCloseTo } from "./framework.js";
import {
  RelationalTable,
  hashJoin,
  groupBy,
  PivotEngine,
  WindowFunctions
} from "../packages/relational/src/index.js";
import { TMatrix, coerceToNumber } from "@trellis/core";

describe("Relational: Table Projections and Filtering", () => {
  it("converts between matrices and relational tables", () => {
    const mat = new TMatrix([
      ["ID", "Name", "Score"],
      [101, "Alice", 95],
      [102, "Bob", 88]
    ]);

    const table = RelationalTable.fromMatrix(mat);
    assertEqual(table.rowCount(), 2);
    assertEqual(table.rows[0]!["Name"], "Alice");
    assertEqual(table.rows[1]!["Score"], 88);

    const projected = table.project(["Name", "Score"]);
    assertEqual(projected.columns.length, 2);
    assertEqual(projected.rows[0]!["ID"], undefined);
    assertEqual(projected.rows[0]!["Name"], "Alice");

    const filtered = table.filter((r) => Number(r["Score"]) > 90);
    assertEqual(filtered.rowCount(), 1);
    assertEqual(filtered.rows[0]!["Name"], "Alice");
  });
});

describe("Relational: Hash Joins", () => {
  it("performs inner, left, and full outer joins", () => {
    const employees = new RelationalTable(
      ["EmpID", "Name", "DeptID"],
      [
        { EmpID: 1, Name: "Alice", DeptID: 10 },
        { EmpID: 2, Name: "Bob", DeptID: 20 },
        { EmpID: 3, Name: "Charlie", DeptID: 99 } // Unmatched dept
      ]
    );

    const departments = new RelationalTable(
      ["DeptID", "DeptName"],
      [
        { DeptID: 10, DeptName: "Engineering" },
        { DeptID: 20, DeptName: "Research" },
        { DeptID: 30, DeptName: "Marketing" } // Unmatched employee
      ]
    );

    // Inner Join: should match EmpID 1 and 2
    const inner = hashJoin(employees, departments, "DeptID", "DeptID", "inner");
    assertEqual(inner.rowCount(), 2);
    assertEqual(inner.rows[0]!["DeptName"], "Engineering");
    assertEqual(inner.rows[1]!["DeptName"], "Research");

    // Left Join: Charlie should be present with null DeptName
    const left = hashJoin(employees, departments, "DeptID", "DeptID", "left");
    assertEqual(left.rowCount(), 3);
    const charlie = left.rows.find((r) => r["Name"] === "Charlie");
    assert(charlie !== undefined);
    assertEqual(charlie!["DeptName"], null);

    // Full Join: Marketing department should also appear
    const full = hashJoin(employees, departments, "DeptID", "DeptID", "full");
    assertEqual(full.rowCount(), 4);
  });
});

describe("Relational: GroupBy Hash Aggregations", () => {
  it("groups by category and computes aggregate statistics", () => {
    const sales = new RelationalTable(
      ["Region", "Rep", "Revenue"],
      [
        { Region: "East", Rep: "Alice", Revenue: 100 },
        { Region: "East", Rep: "Bob", Revenue: 200 },
        { Region: "West", Rep: "Charlie", Revenue: 300 },
        { Region: "West", Rep: "Dave", Revenue: 150 }
      ]
    );

    const grouped = groupBy(sales, ["Region"], [
      { column: "Revenue", as: "TotalRev", type: "SUM" },
      { column: "Revenue", as: "AvgRev", type: "AVERAGE" },
      { column: "Revenue", as: "Deals", type: "COUNT" },
      { column: "Revenue", as: "MinRev", type: "MIN" },
      { column: "Revenue", as: "MaxRev", type: "MAX" }
    ]);

    assertEqual(grouped.rowCount(), 2);

    const east = grouped.rows.find((r) => r["Region"] === "East");
    assert(east !== undefined);
    assertEqual(east!["TotalRev"], 300);
    assertEqual(east!["AvgRev"], 150);
    assertEqual(east!["Deals"], 2);
    assertEqual(east!["MinRev"], 100);
    assertEqual(east!["MaxRev"], 200);
  });
});

describe("Relational: Multi-Dimensional Pivot Engine", () => {
  it("computes pivot table grid with row/column dimensions and grand totals", () => {
    const transactions = new RelationalTable(
      ["Region", "Quarter", "Amount"],
      [
        { Region: "North", Quarter: "Q1", Amount: 1000 },
        { Region: "North", Quarter: "Q2", Amount: 1500 },
        { Region: "South", Quarter: "Q1", Amount: 2000 },
        { Region: "South", Quarter: "Q2", Amount: 2500 }
      ]
    );

    const pivotMat = PivotEngine.computePivot(transactions, {
      rowFields: ["Region"],
      columnFields: ["Quarter"],
      values: [{ column: "Amount", aggregation: "SUM", label: "Sales" }],
      showGrandTotals: true
    });

    // Check dimensions
    assert(pivotMat.rowCount >= 4); // Header + 2 data rows + Grand total
    const grid = pivotMat.toArray();

    // Verify row headers
    assertEqual(grid[1]![0], "North");
    assertEqual(grid[2]![0], "South");
    assertEqual(grid[3]![0], "Grand Total");

    // North Q1 = 1000, Q2 = 1500, Total = 2500
    assertEqual(grid[1]![1], 1000);
    assertEqual(grid[1]![2], 1500);
    assertEqual(grid[1]![3], 2500);

    // South Q1 = 2000, Q2 = 2500, Total = 4500
    assertEqual(grid[2]![1], 2000);
    assertEqual(grid[2]![2], 2500);
    assertEqual(grid[2]![3], 4500);

    // Grand totals: Q1 = 3000, Q2 = 4000, Overall = 7000
    assertEqual(grid[3]![1], 3000);
    assertEqual(grid[3]![2], 4000);
    assertEqual(grid[3]![3], 7000);
  });
});

describe("Relational: Analytical Window Functions", () => {
  it("computes row numbers, competition ranks, running sums, and moving averages", () => {
    const table = new RelationalTable(
      ["Student", "Score"],
      [
        { Student: "Alice", Score: 95 },
        { Student: "Bob", Score: 85 },
        { Student: "Charlie", Score: 85 },
        { Student: "Dave", Score: 70 }
      ]
    );

    const rowNums = WindowFunctions.rowNumber(table);
    assertDeepEqual(rowNums, [1, 2, 3, 4]);

    // Rank descending by Score: 95 -> 1, 85 -> 2, 85 -> 2, 70 -> 4
    const ranks = WindowFunctions.rank(table, "Score", -1);
    assertDeepEqual(ranks, [1, 2, 2, 4]);

    const running = WindowFunctions.runningSum(table, "Score");
    assertDeepEqual(running, [95, 180, 265, 335]);

    const moving = WindowFunctions.movingAverage(table, "Score", 2);
    assertEqual(moving[0], 95);
    assertEqual(moving[1], 90); // (95 + 85) / 2 = 90
    assertEqual(moving[2], 85); // (85 + 85) / 2 = 85
    assertCloseTo(moving[3]!, 77.5, 0.01); // (85 + 70) / 2 = 77.5
  });
});

describe("Relational: Circular moving average", () => {
  it("preserves the exact legacy FIFO results across wraparound and coercion", () => {
    const values = [null, true, false, "1.25", "5%", -0, 3.5, -7, 1e20, -1e20, Infinity, -Infinity];
    const cases = [
      new RelationalTable(["v"], Array.from({ length: 257 }, (_, i) => ({ v: values[i % values.length]! }))),
      new RelationalTable(["v"], Array.from({ length: 1025 }, (_, i) => ({ v: ((i * 7919) % 10007 - 5000) / 7 }))),
      new RelationalTable(["v"], [])
    ];
    for (const table of cases) {
      for (const size of [-1, 0, 0.25, 1, 1.5, 2, 3, 7, 32, 300, Infinity, NaN]) {
        let sum = 0;
        const queue: number[] = [];
        const expected = size <= 0 ? table.rows.map(() => 0) : table.rows.map(row => {
          const v = coerceToNumber(row.v!);
          queue.push(v); sum += v;
          if (queue.length > size) sum -= queue.shift()!;
          return sum / queue.length;
        });
        const actual = WindowFunctions.movingAverage(table, "v", size);
        assertEqual(actual.length, expected.length);
        for (let i = 0; i < actual.length; i++) {
          assert(Object.is(actual[i], expected[i]), `window ${size}, row ${i}`);
        }
      }
    }
  });
});


describe("Relational: composite tuple identity", () => {
  it("does not merge distinct tuples that share a delimiter encoding", () => {
    const rows = [{ a:"a||b", b:"c", v:7 }, { a:"a", b:"b||c", v:11 }, { a:"a||b", b:"c", v:13 }];
    const table = new RelationalTable(["a","b","v"],rows);
    const grouped = groupBy(table,["a","b"],[{column:"v",as:"sum",type:"SUM"}]);
    assertDeepEqual(grouped.rows,[{a:"a||b",b:"c",sum:20},{a:"a",b:"b||c",sum:11}]);
  });
  it("keeps row and column tuple identities distinct in a pivot", () => {
    const rows = [{ a:"a||b", b:"c", x:"x||y", y:"z", v:7 },
      { a:"a", b:"b||c", x:"x", y:"y||z", v:11 }];
    const table = new RelationalTable(["a","b","x","y","v"],rows);
    const grid = PivotEngine.computePivot(table,{rowFields:["a","b"],columnFields:["x","y"],
      values:[{column:"v",aggregation:"SUM",label:"v"}],showGrandTotals:false}).toArray();
    assertDeepEqual(grid.slice(1),[["a||b","c",7,null],["a","b||c",null,11]]);
  });
});


describe("Relational: tuple grouping scan oracle", () => {
  it("matches pairwise component comparisons over adversarial keys", () => {
    const parts = ["", "a", "a||b", "b||c", "||", "0:", ":", "雪", "\ud800"];
    const rows = Array.from({length:324},(_,i)=>({a:parts[(i*7)%parts.length]!,b:parts[Math.floor(i/9)%parts.length]!,v:i%13-6}));
    const expected: {a:string;b:string;sum:number}[]=[];
    for (const row of rows) {
      const group = expected.find(x=>x.a===row.a && x.b===row.b);
      if (group) group.sum += row.v; else expected.push({a:row.a,b:row.b,sum:row.v});
    }
    const actual = groupBy(new RelationalTable(["a","b","v"],rows),["a","b"],[{column:"v",as:"sum",type:"SUM"}]);
    assertDeepEqual(actual.rows,expected);
  });
  it("coerces a reused pivot row key once per record", () => {
    let conversions=0;
    class CountingDate extends Date {
      override toString(): string { conversions++; return "row||key"; }
    }
    const key = new CountingDate(0);
    const rows = Array.from({length:1024},()=>({a:key,b:"C",v:1}));
    const grid = PivotEngine.computePivot(new RelationalTable(["a","b","v"],rows),
      {rowFields:["a"],columnFields:["b"],values:[{column:"v",aggregation:"SUM"}],showGrandTotals:false});
    assertEqual(grid.get(1,1),1024);
    assertEqual(conversions,1024);
    console.log("Pivot row-key coercions: "+conversions+" for 1024 rows (former two-pass loop: 2048)");
  });
});

describe("Relational: pivot marginal aggregation", () => {
  it("reduces raw observations rather than summing displayed averages and extrema", () => {
    const rows = [
      { r:"A", c:"X", v:2 }, { r:"A", c:"X", v:4 },
      { r:"A", c:"Y", v:20 }, { r:"A", c:"Y", v:null },
      { r:"B", c:"X", v:-7 }, { r:"B", c:"Y", v:8 },
      { r:"B", c:"Y", v:10 }, { r:"B", c:"Y", v:12 },
      { r:"C", c:"Z", v:null }, { r:"C", c:"X", v:null }
    ];
    const aggregations = ["SUM","COUNT","AVERAGE","MIN","MAX"] as const;
    const values = aggregations.map(aggregation => ({column:"v", aggregation}));
    const table = new RelationalTable(["r","c","v"],rows);
    const grid = PivotEngine.computePivot(table,{rowFields:["r"],columnFields:["c"],values}).toArray();
    // Independent direct raw-row filter and reduction, not a reduction of pivot outputs.
    const direct = (r:string|null,c:string|null,margin:boolean) => {
      const data = rows.filter(x=>(r===null || x.r===r) && (c===null || x.c===c))
        .flatMap(x=>x.v===null?[]:[x.v]);
      if (!data.length) return margin?[0,0,null,null,null]:[null,null,null,null,null];
      const sum = data.reduce((a,b)=>a+b,0);
      return [sum,data.length,sum/data.length,Math.min(...data),Math.max(...data)];
    };
    const expected = ["A","B","C"].map(r=>[r,...["X","Y","Z"].flatMap(c=>direct(r,c,false)),...direct(r,null,true)]);
    expected.push(["Grand Total",...["X","Y","Z"].flatMap(c=>direct(null,c,true)),...direct(null,null,true)]);
    assertDeepEqual(grid.slice(1),expected);
  });
  it("retains empty additive totals and unobserved non-additive totals", () => {
    const values = (["SUM","COUNT","AVERAGE","MIN","MAX"] as const).map(aggregation=>({column:"v",aggregation}));
    const grid = PivotEngine.computePivot(new RelationalTable(["r","c","v"],[]),
      {rowFields:["r"],columnFields:["c"],values}).toArray();
    assertDeepEqual(grid.slice(1),[["Grand Total",0,0,null,null,null]]);
  });
});
