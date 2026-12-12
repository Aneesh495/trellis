import { describe, it, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";

describe("Regression: ROUND rounds halves away from zero", () => {
  it("rounds negative halves away from zero", () => {
    assertEqual(runEvalCommand({ formula: "=ROUND(-2.5, 0)" }).value, -3);
    assertEqual(runEvalCommand({ formula: "=ROUND(-1.5, 0)" }).value, -2);
    assertEqual(runEvalCommand({ formula: "=ROUND(-0.5, 0)" }).value, -1);
    assertEqual(runEvalCommand({ formula: "=ROUND(-25, -1)" }).value, -30);
  });

  it("rounds decimal halves that binary floating point stores just below the midpoint", () => {
    assertEqual(runEvalCommand({ formula: "=ROUND(1.005, 2)" }).value, 1.01);
    assertEqual(runEvalCommand({ formula: "=ROUND(1.255, 2)" }).value, 1.26);
    assertEqual(runEvalCommand({ formula: "=ROUND(8.165, 2)" }).value, 8.17);
    assertEqual(runEvalCommand({ formula: "=ROUND(-1.005, 2)" }).value, -1.01);
    assertEqual(runEvalCommand({ formula: "=ROUND(-8.165, 2)" }).value, -8.17);
  });

  it("keeps existing positive rounding and negative digit places", () => {
    assertEqual(runEvalCommand({ formula: "=ROUND(2.5, 0)" }).value, 3);
    assertEqual(runEvalCommand({ formula: "=ROUND(12.3456, 2)" }).value, 12.35);
    assertEqual(runEvalCommand({ formula: "=ROUND(1234, -2)" }).value, 1200);
    assertEqual(runEvalCommand({ formula: "=ROUND(2.5, -1)" }).value, 0);
    assertEqual(runEvalCommand({ formula: "=ROUND(0, 2)" }).value, 0);
  });
});
