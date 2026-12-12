import { describe, it, assert, assertEqual } from "./framework.js";
import { runEvalCommand } from "@trellis/cli";
import { Lexer, TokenType } from "../packages/parser/src/index.js";
import { TrellisError } from "@trellis/core";

describe("Regression: function names that look like cell references", () => {
  it("evaluates LOG10, ATAN2, and DAYS360 through the eval command", () => {
    assertEqual(runEvalCommand({ formula: "=LOG10(100)" }).value, 2);
    assertEqual(runEvalCommand({ formula: "=LOG10(1000)" }).value, 3);
    assertEqual(runEvalCommand({ formula: "=ATAN2(1, 1)" }).value, Math.PI / 4);
    assertEqual(runEvalCommand({ formula: "=DAYS360(44927, 44958)" }).value, 30);
    assertEqual(runEvalCommand({ formula: "=DAYS360(DATE(2023, 1, 1), DATE(2023, 2, 1))" }).value, 30);
    assertEqual(runEvalCommand({ formula: "=days360(44927, 44958, TRUE)" }).value, 30);
  });

  it("accepts whitespace between the function name and the opening parenthesis", () => {
    assertEqual(runEvalCommand({ formula: "=LOG10 (100)" }).value, 2);
  });

  it("evaluates these calls when nested inside other functions", () => {
    assertEqual(runEvalCommand({ formula: "=SUM(LOG10(100), 1)" }).value, 3);
    assertEqual(runEvalCommand({ formula: "=ATAN2(1, 1) * 4" }).value, Math.PI);
  });

  it("still treats a bare LOG10 as the cell reference LOG10", () => {
    const tokens = new Lexer("=LOG10").tokenize().filter((t) => t.type !== TokenType.EOF);
    const last = tokens[tokens.length - 1]!;
    assertEqual(last.type, TokenType.CELL_REF);
    const call = new Lexer("=LOG10(100)").tokenize();
    assert(call.some((t) => t.type === TokenType.IDENTIFIER && t.value === "LOG10"), "LOG10( should lex as an identifier");
  });

  it("keeps absolute references as cell references", () => {
    const tokens = new Lexer("=$A$1").tokenize();
    assert(tokens.some((t) => t.type === TokenType.CELL_REF), "$A$1 stays a cell reference");
    assert(!(runEvalCommand({ formula: "=$A$1" }).value instanceof TrellisError), "absolute reference evaluates");
  });
});
