import { describe, it, assert, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";
import { TrellisError } from "@trellis/core";

describe("Regression: FIND with an empty search string", () => {
  it("returns #VALUE! instead of the start position", () => {
    assert(runEvalCommand({ formula: '=FIND("", "x")' }).value instanceof TrellisError, 'FIND("", "x") should be #VALUE!');
    assert(runEvalCommand({ formula: '=FIND("", "", 1)' }).value instanceof TrellisError, 'FIND("", "", 1) should be #VALUE!');
    assert(runEvalCommand({ formula: '=FIND("", "abc", 2)' }).value instanceof TrellisError, 'FIND("", "abc", 2) should be #VALUE!');
  });

  it("still finds non-empty substrings and reports missing ones", () => {
    assertEqual(runEvalCommand({ formula: '=FIND("b", "abc")' }).value, 2);
    assertEqual(runEvalCommand({ formula: '=FIND("b", "abcabc", 3)' }).value, 5);
    assert(runEvalCommand({ formula: '=FIND("z", "abc")' }).value instanceof TrellisError, "missing substring should be #VALUE!");
  });
});
