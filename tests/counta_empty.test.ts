import { describe, it, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";

describe("Regression: COUNTA counts empty strings", () => {
  it("counts a \"\" argument as a non-blank value", () => {
    assertEqual(runEvalCommand({ formula: '=COUNTA("")' }).value, 1);
    assertEqual(runEvalCommand({ formula: '=COUNTA("", 1)' }).value, 2);
    assertEqual(runEvalCommand({ formula: '=COUNTA("", "", "")' }).value, 3);
  });

  it("still counts ordinary values", () => {
    assertEqual(runEvalCommand({ formula: "=COUNTA(1, 2)" }).value, 2);
    assertEqual(runEvalCommand({ formula: '=COUNTA("a", TRUE)' }).value, 2);
  });
});
