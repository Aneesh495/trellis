import type { ASTNode } from "./ast.js";
import { Parser } from "./parser.js";

/** Exact symbolic study for two formal indeterminates X and Y over Z.
 * This deliberately does not use workbook cells, coercion, or floating evaluation.
 */
export interface IntegerPolynomialTerm {
  readonly x: number;
  readonly y: number;
  readonly coefficient: string;
}

const DEGREE = 16;
const STRIDE = DEGREE + 1;
const LIMIT = (1n << 256n) - 1n;
type Polynomial = Map<number, bigint>;

function checkedPut(p: Polynomial, key: number, value: bigint): void {
  if (value < -LIMIT || value > LIMIT) {
    throw new RangeError("Integer polynomial coefficient limit exceeded");
  }
  if (value === 0n) p.delete(key);
  else p.set(key, value);
}

function scalar(value: bigint): Polynomial {
  const p: Polynomial = new Map();
  checkedPut(p, 0, value);
  return p;
}

function combine(left: Polynomial, right: Polynomial, sign: bigint): Polynomial {
  const out = new Map(left);
  for (const [key, value] of right) checkedPut(out, key, (out.get(key) ?? 0n) + sign * value);
  return out;
}

function multiply(left: Polynomial, right: Polynomial, charge: () => void): Polynomial {
  const out: Polynomial = new Map();
  for (const [a, av] of left) {
    for (const [b, bv] of right) {
      charge();
      const x = Math.floor(a / STRIDE) + Math.floor(b / STRIDE);
      const y = a % STRIDE + b % STRIDE;
      if (x + y > DEGREE) throw new RangeError("Integer polynomial degree limit exceeded");
      const key = x * STRIDE + y;
      checkedPut(out, key, (out.get(key) ?? 0n) + av * bv);
    }
  }
  return out;
}

function integerLiteral(node: ASTNode): bigint {
  if (node.type !== "Literal" || typeof node.value !== "number" || !/^[0-9]{1,77}$/.test(node.raw)) {
    throw new RangeError("Expected unsigned decimal integer literal (at most 77 digits)");
  }
  return BigInt(node.raw);
}

/**
 * Returns canonical nonzero coefficients ordered by descending X then Y exponent.
 * Accepts integer literals, formal X/Y, +, -, *, and literal powers 0..16.
 * Intermediate degree/coefficient/work bounds are conservative: rejection is not
 * a proof of inequivalence. Formal exponent zero denotes the unit polynomial.
 */
export function normalizeIntegerPolynomial(formula: string): IntegerPolynomialTerm[] {
  if (formula.length > 512) throw new RangeError("Integer polynomial input limit exceeded");
  let work = 0;
  const charge = () => {
    if (++work > 100_000) throw new RangeError("Integer polynomial work limit exceeded");
  };
  function visit(node: ASTNode): Polynomial {
    charge();
    switch (node.type) {
      case "Literal":
        return scalar(integerLiteral(node));
      case "Variable":
        if (node.name === "X") return new Map([[STRIDE, 1n]]);
        if (node.name === "Y") return new Map([[1, 1n]]);
        break;
      case "UnaryOp":
        if (node.op === "+" && node.isPrefix) return visit(node.argument);
        if (node.op === "-" && node.isPrefix) return combine(new Map(), visit(node.argument), -1n);
        break;
      case "BinaryOp": {
        if (node.op === "^") {
          const exponent = integerLiteral(node.right);
          if (exponent > BigInt(DEGREE)) throw new RangeError("Integer polynomial power limit exceeded");
          const base = visit(node.left);
          let result = scalar(1n);
          for (let i = 0; i < Number(exponent); i++) result = multiply(result, base, charge);
          return result;
        }
        if (node.op === "+") return combine(visit(node.left), visit(node.right), 1n);
        if (node.op === "-") return combine(visit(node.left), visit(node.right), -1n);
        if (node.op === "*") return multiply(visit(node.left), visit(node.right), charge);
        break;
      }
    }
    throw new RangeError("Unsupported integer polynomial expression");
  }
  return Array.from(visit(Parser.parse(formula))).sort(([a], [b]) => b - a).map(([key, coefficient]) => ({
    x: Math.floor(key / STRIDE), y: key % STRIDE, coefficient: coefficient.toString()
  }));
}

export type IntegerPolynomialComparison =
  | { readonly equivalent: true; readonly terms: IntegerPolynomialTerm[] }
  | {
      readonly equivalent: false;
      readonly witness: { readonly x: number; readonly y: number; readonly left: string; readonly right: string };
      readonly left: IntegerPolynomialTerm[];
      readonly right: IntegerPolynomialTerm[];
    };

function evaluateIntegerTerms(terms: readonly IntegerPolynomialTerm[], x: bigint, y: bigint): bigint {
  let result = 0n;
  for (const t of terms) result += BigInt(t.coefficient) * x ** BigInt(t.x) * y ** BigInt(t.y);
  return result;
}

/**
 * Equality is formal equality over Z[X,Y]. For unequal supported expressions,
 * search a fixed 17 by 17 grid; a degree <= 16 nonzero bivariate polynomial
 * cannot vanish on the entire grid (apply the univariate root bound twice).
 * No solver, random choice, workbook value, or floating-point approximation.
 */
export function compareIntegerPolynomials(leftFormula: string, rightFormula: string): IntegerPolynomialComparison {
  const left = normalizeIntegerPolynomial(leftFormula);
  const right = normalizeIntegerPolynomial(rightFormula);
  if (left.length === right.length && left.every((t, i) =>
    t.x === right[i].x && t.y === right[i].y && t.coefficient === right[i].coefficient
  )) return { equivalent: true, terms: left };
  for (let x = 0; x <= DEGREE; x++) {
    for (let y = 0; y <= DEGREE; y++) {
      const lv = evaluateIntegerTerms(left, BigInt(x), BigInt(y));
      const rv = evaluateIntegerTerms(right, BigInt(x), BigInt(y));
      if (lv !== rv) return { equivalent: false, witness: { x, y, left: lv.toString(), right: rv.toString() }, left, right };
    }
  }
  throw new Error("Nonzero polynomial failed the exact root-bound witness invariant");
}
