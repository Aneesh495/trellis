import { normalizeIntegerPolynomial, compareIntegerPolynomials } from "@trellis/parser";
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

describe("Exact integer polynomial comparison", () => {
  it("certifies algebraic identities and gives literal witnesses for 625 distinct pairs", () => {
    assert(compareIntegerPolynomials("=(X+Y)^2", "=X^2+2*X*Y+Y^2").equivalent);
    let count = 0;
    for (let a = -2n; a <= 2n; a++) for (let b = -2n; b <= 2n; b++)
      for (let c = -2n; c <= 2n; c++) for (let d = -2n; d <= 2n; d++) {
        const result = compareIntegerPolynomials(`=(${a}*X+${b}*Y)^2`, `=(${a}*X+${b}*Y)^2+${c}*X+${d}*Y+1`);
        assert(!result.equivalent);
        const x = BigInt(result.witness.x), y = BigInt(result.witness.y);
        const direct = (a*x+b*y)**2n;
        assert(result.witness.left === direct.toString());
        assert(result.witness.right === (direct+c*x+d*y+1n).toString());
        assert(result.witness.left !== result.witness.right);
        count++;
      }
    assert(count === 625);
  });
  it("reaches the last grid coordinate for a polynomial with sixteen integer roots", () => {
    const factors = Array.from({ length: 16 }, (_, i) => `(Y-${i})`).join("*");
    const result = compareIntegerPolynomials("=" + factors, "=0");
    assert(!result.equivalent);
    let factorial = 1n;
    for (let i = 1n; i <= 16n; i++) factorial *= i;
    assertDeepEqual(result.witness, { x: 0, y: 16, left: factorial.toString(), right: "0" });
    const otherAxis = compareIntegerPolynomials("=" + factors.replaceAll("Y", "X"), "=0");
    assert(!otherAxis.equivalent);
    assertDeepEqual(otherAxis.witness, { x: 16, y: 0, left: factorial.toString(), right: "0" });
  });
  it("refuses to decide equivalence outside the supported subset", () => {
    assertThrows(() => compareIntegerPolynomials("=X/X", "=1"));
    assertThrows(() => compareIntegerPolynomials("=X^17-X^17", "=0"));
  });
});
