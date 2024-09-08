import { describe, it, assert, assertEqual } from "./framework.js";
import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { runEvalCommand } from "@trellis/cli";
import { TrellisEngine } from "@trellis/engine";
import { TrellisError } from "@trellis/core";

function cliEval(formula: string): { status: number | null; stdout: string; stderr: string } {
  const bin = path.join(process.cwd(), "packages", "cli", "src", "bin.ts");
  const res = spawnSync(process.execPath, ["--import", "tsx", bin, "eval", formula], { encoding: "utf8" });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("Regression: eval command reports parse errors as formula errors", () => {
  it("returns the parse error instead of throwing for syntax errors", () => {
    for (const formula of ["=1+", "=(1", "=SUM(1,2", '=\"abc', "=@"]) {
      const value = runEvalCommand({ formula }).value;
      assert(value instanceof TrellisError, formula + " should evaluate to an error value");
    }
  });

  it("returns #REF! for references outside the grid", () => {
    for (const formula of ["=ZZZZ1", "=A99999999", "=Sheet1!ZZZZ1"]) {
      const value = runEvalCommand({ formula }).value;
      assert(value instanceof TrellisError, formula + " should evaluate to an error value");
      assertEqual((value as TrellisError).code, "#REF!");
    }
  });

  it("prints the error and exits 1 without a stack trace", () => {
    for (const [formula, code] of [["=1+", "#VALUE!"], ["=ZZZZ1", "#REF!"], ['=\"abc', "#VALUE!"]] as const) {
      const res = cliEval(formula);
      assertEqual(res.status, 1);
      assert(res.stdout.includes(code), formula + " output should include " + code + ", got: " + res.stdout);
      assert(!res.stderr.includes("Fatal error"), formula + " should not print a fatal stack trace");
      assert(!res.stderr.includes("    at "), formula + " should not print stack frames");
    }
  });

  it("still evaluates valid formulas", () => {
    assertEqual(runEvalCommand({ formula: "=SUM(1,2)" }).value, 3);
    const res = cliEval("=2+3");
    assertEqual(res.status, 0);
    assertEqual(res.stdout.trim(), "5");
  });

  it("keeps runtime errors as error values", () => {
    const value = runEvalCommand({ formula: "=1/0" }).value;
    assert(value instanceof TrellisError, "division by zero is an error");
    assertEqual((value as TrellisError).code, "#DIV/0!");
    const engine = new TrellisEngine();
    engine.setCell("Sheet1", "A1", "=1+");
    const stored = engine.getCellValue("Sheet1", "A1");
    assert(stored instanceof TrellisError, "stored syntax error remains an error");
  });
});
