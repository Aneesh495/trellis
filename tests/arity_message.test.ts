import { describe, it, assert, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";
import { TrellisError } from "@trellis/core";

function message(formula: string): string {
  const value = runEvalCommand({ formula }).value;
  assert(value instanceof TrellisError, formula + " should be an error");
  return (value as TrellisError).message;
}

describe("Regression: argument count errors describe the accepted range", () => {
  it("says at least N for variadic functions instead of between N and -1", () => {
    const msg = message("=SUM()");
    assert(msg.includes("at least 1"), "SUM() message was: " + msg);
    assert(!msg.includes("-1"), "SUM() message should not mention -1: " + msg);
  });

  it("says exactly N when the minimum and maximum are equal", () => {
    const msg = message("=ROUND(2.5)");
    assert(msg.includes("exactly 2"), "ROUND(2.5) message was: " + msg);
  });

  it("still says between when the range has two different bounds", () => {
    const msg = message("=IF()");
    assert(msg.includes("between 2 and 3"), "IF() message was: " + msg);
  });

  it("still accepts valid argument counts", () => {
    assertEqual(runEvalCommand({ formula: "=SUM(1, 2, 3)" }).value, 6);
    assertEqual(runEvalCommand({ formula: "=ROUND(2.5, 0)" }).value, 3);
  });
});
