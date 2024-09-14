import { describe, it, assert, assertEqual } from "./framework.js";
import { Parser } from "../packages/parser/src/index.js";
import { TrellisEngine } from "@trellis/engine";
import { TrellisError, parseCellRef } from "@trellis/core";

function rejects(formula: string): boolean {
  try {
    Parser.parse(formula);
    return false;
  } catch (err) {
    return err instanceof TrellisError;
  }
}

describe("Regression: formulas reject tokens after the expression", () => {
  it("rejects extra tokens that used to be ignored", () => {
    for (const formula of ["=1 2", "=SUM(1,2) 3", "=(1)(2)", "=1+2 3"]) {
      assert(rejects(formula), formula + " should be rejected");
    }
  });

  it("stores an error when a cell formula has trailing tokens", () => {
    const engine = new TrellisEngine();
    engine.setCell("Sheet1", parseCellRef("A1"), "=1 2");
    const value = engine.getCellValue("Sheet1", parseCellRef("A1"));
    assert(value instanceof TrellisError, "A1 should hold a formula error, got " + String(value));
  });

  it("still accepts complete formulas, including postfix operators", () => {
    const engine = new TrellisEngine();
    assertEqual(engine.evaluateFormula("Sheet1", "=SUM(1,2)"), 3);
    assertEqual(engine.evaluateFormula("Sheet1", "=50%"), 0.5);
    assertEqual(engine.evaluateFormula("Sheet1", "=LET(x,2,x*3)"), 6);
    assertEqual(engine.evaluateFormula("Sheet1", "=IF(TRUE,1,2)"), 1);
    engine.evaluateFormula("Sheet1", "={1,2;3,4}");
    engine.evaluateFormula("Sheet1", "=A1#");
  });
});
