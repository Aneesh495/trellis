import { normalizeIntegerPolynomial } from "@trellis/parser";
import type { IntegerPolynomialTerm } from "@trellis/parser";
import { assert, assertDeepEqual, assertThrows, describe, it } from "./framework.js";

function evaluate(terms: readonly IntegerPolynomialTerm[], x: bigint, y: bigint): bigint {
  let value = 0n;
  for (const t of terms) value += BigInt(t.coefficient) * x ** BigInt(t.x) * y ** BigInt(t.y);
  return value;
}

describe("Exact integer polynomial normalization", () => {
  it("canonicalizes distributivity, cancellation and exact integer literals", () => {
    assertDeepEqual(normalizeIntegerPolynomial("=(X+Y)^2"), [
      { x: 2, y: 0, coefficient: "1" }, { x: 1, y: 1, coefficient: "2" }, { x: 0, y: 2, coefficient: "1" }
    ]);
    assertDeepEqual(normalizeIntegerPolynomial("=(X+Y)*(X-Y)-X^2+Y^2"), []);
    assertDeepEqual(normalizeIntegerPolynomial("=9007199254740993-9007199254740992"), [{ x: 0, y: 0, coefficient: "1" }]);
    assertDeepEqual(normalizeIntegerPolynomial("=0^0"), [{ x: 0, y: 0, coefficient: "1" }]);
  });
  it("matches 3125 direct integer evaluations without using the spreadsheet VM", () => {
    let count = 0;
    for (let a = -2n; a <= 2n; a++) for (let b = -2n; b <= 2n; b++) for (let c = -2n; c <= 2n; c++) {
      const p = normalizeIntegerPolynomial(`=(${a}*X+${b}*Y+${c})^2`);
      for (let x = -2n; x <= 2n; x++) for (let y = -2n; y <= 2n; y++) {
        const direct = a*x + b*y + c;
        assert(evaluate(p, x, y) === direct*direct, "literal square mismatch");
        count++;
      }
    }
    assert(count === 3125);
  });
  it("expands degree sixteen exactly and rejects unsupported or excessive inputs", () => {
    const p = normalizeIntegerPolynomial("=(X+Y)^16");
    assert(p.length === 17);
    assert(evaluate(p, 2n, 3n) === 5n**16n);
    for (const invalid of ["=A1", "=Z", "=1/2", "=1.0", "=1e2", "=SUM(X,Y)", "=X^Y", "=X^-1", "=X^17", "=X^16*Y", "=X%", "=TRUE", "=9^16^2", "=" + "9".repeat(78), "=" + "9".repeat(77) + "*2", "X".repeat(513)]) {
      assertThrows(() => normalizeIntegerPolynomial(invalid));
    }
  });
});
