import { describe, it, assert, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";
import { TrellisError } from "@trellis/core";

describe("Regression: SEARCH supports wildcards", () => {
  it("matches ? and * wildcards", () => {
    assertEqual(runEvalCommand({ formula: '=SEARCH("?", "hello")' }).value, 1);
    assertEqual(runEvalCommand({ formula: '=SEARCH("*", "hello")' }).value, 1);
    assertEqual(runEvalCommand({ formula: '=SEARCH("h*o", "hello")' }).value, 1);
    assertEqual(runEvalCommand({ formula: '=SEARCH("?o", "hello")' }).value, 4);
    assertEqual(runEvalCommand({ formula: '=SEARCH("*llo", "hello")' }).value, 1);
  });

  it("treats a tilde as an escape for literal wildcard characters", () => {
    assertEqual(runEvalCommand({ formula: '=SEARCH("~?", "a?b")' }).value, 2);
    assertEqual(runEvalCommand({ formula: '=SEARCH("~*", "a*b")' }).value, 2);
    assertEqual(runEvalCommand({ formula: '=SEARCH("~~", "a~b")' }).value, 2);
  });

  it("keeps case-insensitive literal search and the start position", () => {
    assertEqual(runEvalCommand({ formula: '=SEARCH("L", "hello")' }).value, 3);
    assertEqual(runEvalCommand({ formula: '=SEARCH("b", "abcabc", 3)' }).value, 5);
  });

  it("returns #VALUE! when the pattern is empty or does not match", () => {
    for (const formula of ['=SEARCH("", "hello")', '=SEARCH("z", "hello")', '=SEARCH("x*", "hello")', '=SEARCH("L?L", "hello")']) {
      const value = runEvalCommand({ formula }).value;
      assert(value instanceof TrellisError, formula + " should be an error");
      assertEqual((value as TrellisError).code, "#VALUE!");
    }
  });
});
