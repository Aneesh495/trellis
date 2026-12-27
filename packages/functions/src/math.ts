/**
 * Mathematical, trigonometric, matrix, and conditional arithmetic functions.
 */

import { FunctionRegistry, flattenNumericArgs } from "./registry.js";
import { CellValue, PrimitiveValue, TMatrix, TrellisError, coerceToNumber, compareValues } from "@trellis/core";

/** Multiplies x by 10**d using decimal exponent notation, avoiding x * 10**d rounding. */
function shiftDecimal(x: number, d: number): number {
  if (x === 0) return 0;
  const [coeff, exp] = x.toExponential().split("e");
  return Number(coeff + "e" + (Number(exp) + d));
}


// Exact recovery for finite inputs whose compensated intermediate sum
// crosses the binary64 range. Every finite value is an integer in units
// of 2^-1074, including subnormals. Round only the final integer.
export function exactFiniteSum(nums: number[], divisor = 1): number {
  if (!Number.isSafeInteger(divisor) || divisor < 1) throw new RangeError("Invalid finite sum divisor");
  const bits = new DataView(new ArrayBuffer(8));
  let units = 0n;
  for (const value of nums) {
    bits.setFloat64(0, value, false);
    const raw = bits.getBigUint64(0, false);
    const exponent = Number((raw >> 52n) & 0x7ffn);
    const fraction = raw & ((1n << 52n) - 1n);
    const significand = exponent === 0 ? fraction : (1n << 52n) | fraction;
    const magnitude = significand << BigInt(Math.max(0, exponent - 1));
    units += (raw >> 63n) === 0n ? magnitude : -magnitude;
  }
  if (units === 0n) return 0;
  const sign = units < 0n ? -1 : 1;
  const magnitude = units < 0n ? -units : units;
  const denominator = BigInt(divisor);
  const integral = magnitude / denominator;
  const shift = Math.max(0, integral.toString(2).length - 53);
  const quantum = denominator << BigInt(shift);
  let rounded = magnitude / quantum;
  const remainder = magnitude % quantum;
  if (2n * remainder > quantum || (2n * remainder === quantum && (rounded & 1n) !== 0n)) {
    rounded += 1n;
  }
  return sign * (Number(rounded) * 2 ** (shift - 1074));
}

function compensatedSum(nums: number[]): number {
  // Keep the prior behavior for explicit nonfinite operands.
  if (nums.some(n => !Number.isFinite(n))) return nums.reduce((a,b) => a+b, 0);
  let sum = 0, correction = 0;
  for (const value of nums) {
    const next = sum + value;
    correction += Math.abs(sum) >= Math.abs(value)
      ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  const total = sum + correction;
  return Number.isFinite(total) ? total : exactFiniteSum(nums);
}


// Rare exact fallback for finite products whose ordinary left-to-right
// evaluation crosses the subnormal or overflow range. Decode each represented
// input into an integer significand and binary exponent, multiply via a
// balanced tree, and round only the final representation.
function exactFiniteProduct(nums: number[]): number {
  const bits = new DataView(new ArrayBuffer(8));
  let exponent = 0;
  let negative = false;
  let factors: bigint[] = [];
  for (const value of nums) {
    bits.setFloat64(0, value, false);
    const raw = bits.getBigUint64(0, false);
    negative = negative !== ((raw >> 63n) !== 0n);
    const field = Number((raw >> 52n) & 0x7ffn);
    let coefficient = raw & ((1n << 52n) - 1n);
    if (field !== 0) coefficient |= 1n << 52n;
    if (coefficient === 0n) return 0;
    exponent += field === 0 ? -1074 : field - 1075;
    while ((coefficient & 1n) === 0n) {
      coefficient >>= 1n;
      exponent++;
    }
    if (coefficient !== 1n) factors.push(coefficient);
  }
  while (factors.length > 1) {
    const next: bigint[] = [];
    for (let i = 0; i < factors.length; i += 2) {
      next.push(i + 1 < factors.length ? factors[i]! * factors[i + 1]! : factors[i]!);
    }
    factors = next;
  }
  const magnitude = factors[0] ?? 1n;
  const top = magnitude.toString(2).length - 1 + exponent;
  const sign = negative ? -1 : 1;
  if (top > 1023) return sign * Infinity;
  if (top < -1075) return sign * 0;
  const quantum = Math.max(-1074, top - 52);
  const shift = quantum - exponent;
  let rounded: bigint;
  if (shift <= 0) {
    rounded = magnitude << BigInt(-shift);
  } else {
    const divisor = 1n << BigInt(shift);
    rounded = magnitude / divisor;
    const remainder = magnitude % divisor;
    if (2n * remainder > divisor || (2n * remainder === divisor && (rounded & 1n) !== 0n)) {
      rounded += 1n;
    }
  }
  return sign * Number(rounded) * 2 ** quantum;
}


// Pairwise scalar reductions use the ordinary compensated dot product at
// normal scales. If a product underflows/overflows, or nonzero products
// cancel to zero, retain exact binary64 input units through the sum.
function finitePairedDot(a: number[], b: number[]): number {
  if (a.some(v => !Number.isFinite(v)) || b.some(v => !Number.isFinite(v))) {
    let ordinary = 0;
    for (let i = 0; i < a.length; i++) ordinary += a[i]! * b[i]!;
    return ordinary;
  }
  let sum = 0, correction = 0, fragile = false, nonzero = false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!, p = x * y;
    if (x !== 0 && y !== 0) {
      nonzero = true;
      if (!Number.isFinite(p) || Math.abs(p) < 2 ** -1022) { fragile = true; break; }
    }
    const next = sum + p;
    if (!Number.isFinite(next)) { fragile = true; break; }
    correction += Math.abs(sum) >= Math.abs(p) ? (sum-next)+p : (p-next)+sum;
    sum = next;
  }
  const total = sum + correction;
  if (!fragile && Number.isFinite(total) && (total !== 0 || !nonzero)) return total;

  const bits = new DataView(new ArrayBuffer(8));
  const units = (value: number): bigint => {
    bits.setFloat64(0, value, false);
    const raw = bits.getBigUint64(0, false);
    const exponent = Number((raw >> 52n) & 0x7ffn);
    const fraction = raw & ((1n << 52n)-1n);
    const coefficient = exponent === 0 ? fraction : fraction | (1n << 52n);
    const magnitude = coefficient << BigInt(Math.max(0, exponent-1));
    return raw >> 63n ? -magnitude : magnitude;
  };
  let exact = 0n;
  for (let i = 0; i < a.length; i++) exact += units(a[i]!) * units(b[i]!);
  if (exact === 0n) return 0;
  // The exact sum is an integer in 2^-2148 units. Round once to binary64.
  const magnitude = exact < 0n ? -exact : exact;
  const shift = Math.max(1074, magnitude.toString(2).length - 53);
  const quantum = 1n << BigInt(shift);
  let coefficient = magnitude / quantum;
  const remainder = magnitude % quantum;
  if (2n*remainder > quantum || (2n*remainder === quantum && (coefficient & 1n) !== 0n)) coefficient += 1n;
  return (exact < 0n ? -1 : 1) * Number(coefficient) * 2 ** (shift-2148);
}

export function registerMathFunctions(reg: FunctionRegistry): void {
  // SUM
  reg.register({
    name: "SUM",
    category: "math",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates the sum of all numeric values across arguments and ranges",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      return compensatedSum(nums);
    }
  });

  // PRODUCT
  reg.register({
    name: "PRODUCT",
    category: "math",
    minArgs: 1,
    maxArgs: -1,
    description: "Multiplies all numeric values across arguments and ranges",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) return 0;
      // Preserve explicit NaN/Infinity operand behavior; finite zero is
      // absorbing regardless of where an otherwise overflowing prefix lies.
      if (nums.some(n => !Number.isFinite(n))) return nums.reduce((a,b) => a*b, 1);
      if (nums.some(n => n === 0)) return 0;
      let prod = 1;
      for (const value of nums) {
        prod *= value;
        if (!Number.isFinite(prod) || Math.abs(prod) < 2 ** -1022) {
          return exactFiniteProduct(nums);
        }
      }
      return prod;
    }
  });

  // ABS
  reg.register({
    name: "ABS",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Returns absolute value of a number",
    fn: (args) => Math.abs(coerceToNumber(args[0]!))
  });

  // ROUND
  reg.register({
    name: "ROUND",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Rounds a number to a specified number of decimal digits",
    fn: (args) => {
      const num = coerceToNumber(args[0]!);
      const digits = Math.trunc(coerceToNumber(args[1]!));
      if (!Number.isFinite(num)) return num;
      // Shift the decimal point through the exponent so values such as 1.005
      // are not pushed below the halfway point by binary floating point, and
      // round halves away from zero (Math.round rounds them toward +Infinity).
      const sign = num < 0 ? -1 : 1;
      const shifted = shiftDecimal(Math.abs(num), digits);
      if (shifted === Infinity) return num;
      // Math.round on the nonnegative magnitude handles the half tie
      // without an extra addition that can perturb an integral binary64.
      const rounded = Math.round(shifted);
      const result = sign * shiftDecimal(rounded, -digits);
      return result === 0 ? 0 : result;
    }
  });

  // ROUNDUP
  reg.register({
    name: "ROUNDUP",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Rounds a number up, away from zero",
    fn: (args) => {
      const num = coerceToNumber(args[0]!);
      const digits = Math.trunc(coerceToNumber(args[1]!));
      if (!Number.isFinite(num)) return num;
      if (num === 0) return 0;
      const shifted = shiftDecimal(Math.abs(num), digits);
      if (shifted === Infinity) return num;
      // A nonzero input rounded away from zero reaches at least one
      // unit, even if the scaled magnitude underflows.
      const rounded = Math.max(1, Math.ceil(shifted));
      return (num < 0 ? -1 : 1) * shiftDecimal(rounded, -digits);
    }
  });

  // ROUNDDOWN
  reg.register({
    name: "ROUNDDOWN",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Rounds a number down, toward zero",
    fn: (args) => {
      const num = coerceToNumber(args[0]!);
      const digits = Math.trunc(coerceToNumber(args[1]!));
      if (!Number.isFinite(num)) return num;
      if (num === 0) return 0;
      const shifted = shiftDecimal(Math.abs(num), digits);
      if (shifted === Infinity) return num;
      const rounded = Math.floor(shifted);
      if (rounded === 0) return 0;
      return (num < 0 ? -1 : 1) * shiftDecimal(rounded, -digits);
    }
  });

  // CEILING
  reg.register({
    name: "CEILING",
    category: "math",
    minArgs: 1,
    maxArgs: 2,
    description: "Rounds a number up to the nearest multiple of significance",
    fn: (args) => {
      const num = coerceToNumber(args[0]!);
      const sig = args.length > 1 ? coerceToNumber(args[1]!) : 1;
      if (sig === 0) return 0;
      return Math.ceil(num / sig) * sig;
    }
  });

  // FLOOR
  reg.register({
    name: "FLOOR",
    category: "math",
    minArgs: 1,
    maxArgs: 2,
    description: "Rounds a number down to the nearest multiple of significance",
    fn: (args) => {
      const num = coerceToNumber(args[0]!);
      const sig = args.length > 1 ? coerceToNumber(args[1]!) : 1;
      if (sig === 0) return 0;
      return Math.floor(num / sig) * sig;
    }
  });

  // INT
  reg.register({
    name: "INT",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Rounds a number down to the nearest integer",
    fn: (args) => Math.floor(coerceToNumber(args[0]!))
  });

  // MOD
  reg.register({
    name: "MOD",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the remainder after division",
    fn: (args) => {
      const n = coerceToNumber(args[0]!);
      const d = coerceToNumber(args[1]!);
      if (d === 0) throw TrellisError.divZero();
      const remainder = n % d;
      // Adding the divisor unconditionally can erase a small remainder or
      // overflow even though the remainder itself is finite.
      if (remainder === 0) return 0;
      return (remainder < 0) !== (d < 0) ? remainder + d : remainder;
    }
  });

  // SQRT
  reg.register({
    name: "SQRT",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Returns positive square root",
    fn: (args) => {
      const val = coerceToNumber(args[0]!);
      if (val < 0) throw TrellisError.numError("Square root of negative number");
      return Math.sqrt(val);
    }
  });

  // POWER
  reg.register({
    name: "POWER",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Calculates base raised to power exponent",
    fn: (args) => {
      const base = coerceToNumber(args[0]!);
      const exp = coerceToNumber(args[1]!);
      const res = Math.pow(base, exp);
      if (isNaN(res)) throw TrellisError.numError();
      return res;
    }
  });

  // EXP, LN, LOG, LOG10
  reg.register({
    name: "EXP",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Calculates e raised to power x",
    fn: (args) => Math.exp(coerceToNumber(args[0]!))
  });

  reg.register({
    name: "LN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Calculates natural logarithm",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      if (x <= 0) throw TrellisError.numError("Logarithm of non-positive number");
      return Math.log(x);
    }
  });

  reg.register({
    name: "LOG",
    category: "math",
    minArgs: 1,
    maxArgs: 2,
    description: "Calculates logarithm to given base (default 10)",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      const base = args.length > 1 ? coerceToNumber(args[1]!) : 10;
      if (x <= 0 || base <= 0 || base === 1) throw TrellisError.numError();
      return Math.log(x) / Math.log(base);
    }
  });

  reg.register({
    name: "LOG10",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Calculates base-10 logarithm",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      if (x <= 0) throw TrellisError.numError();
      return Math.log10(x);
    }
  });

  // Trigonometry: SIN, COS, TAN, ASIN, ACOS, ATAN, ATAN2, PI, DEGREES, RADIANS
  reg.register({
    name: "PI",
    category: "math",
    minArgs: 0,
    maxArgs: 0,
    description: "Returns mathematical constant Pi",
    fn: () => Math.PI
  });

  reg.register({
    name: "SIN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Sine of angle in radians",
    fn: (args) => Math.sin(coerceToNumber(args[0]!))
  });

  reg.register({
    name: "COS",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Cosine of angle in radians",
    fn: (args) => Math.cos(coerceToNumber(args[0]!))
  });

  reg.register({
    name: "TAN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Tangent of angle in radians",
    fn: (args) => Math.tan(coerceToNumber(args[0]!))
  });

  reg.register({
    name: "ASIN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Arcsine in radians",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      if (x < -1 || x > 1) throw TrellisError.numError();
      return Math.asin(x);
    }
  });

  reg.register({
    name: "ACOS",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Arccosine in radians",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      if (x < -1 || x > 1) throw TrellisError.numError();
      return Math.acos(x);
    }
  });

  reg.register({
    name: "ATAN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Arctangent in radians",
    fn: (args) => Math.atan(coerceToNumber(args[0]!))
  });

  reg.register({
    name: "ATAN2",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Arctangent of coordinates (x, y)",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      const y = coerceToNumber(args[1]!);
      return Math.atan2(y, x);
    }
  });

  reg.register({
    name: "DEGREES",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Converts radians to degrees",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      const product = x * 180;
      return Number.isFinite(x) && !Number.isFinite(product) ? x * (180 / Math.PI) : product / Math.PI;
    }
  });

  reg.register({
    name: "RADIANS",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Converts degrees to radians",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      const product = x * Math.PI;
      return Number.isFinite(x) && !Number.isFinite(product) ? x * (Math.PI / 180) : product / 180;
    }
  });

  reg.register({
    name: "SIGN",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Returns sign of number: -1, 0, or 1",
    fn: (args) => Math.sign(coerceToNumber(args[0]!))
  });

  // FACT, COMBIN
  reg.register({
    name: "FACT",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Factorial of an integer",
    fn: (args) => {
      const n = Math.trunc(coerceToNumber(args[0]!));
      if (n < 0 || n > 170) throw TrellisError.numError();
      // The integer factorial is exact through the supported domain.
      // Convert once, instead of rounding each multiplication to binary64.
      let res = 1n;
      for (let i = 2; i <= n; i++) res *= BigInt(i);
      return Number(res);
    }
  });

  reg.register({
    name: "COMBIN",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Number of combinations for given items",
    fn: (args) => {
      const n = Math.trunc(coerceToNumber(args[0]!));
      const k = Math.trunc(coerceToNumber(args[1]!));
      if (!Number.isSafeInteger(n) || !Number.isSafeInteger(k) || n < 0 || k < 0 || k > n) {
        throw TrellisError.numError();
      }
      // Each partial binomial is integral. Round only the returned binary64
      // count, not the products that may overflow before a later division.
      const small = Math.min(k,n-k);
      let res = 1n;
      for (let i = 1; i <= small; i++) {
        res = res * BigInt(n-small+i) / BigInt(i);
        if (!Number.isFinite(Number(res))) return Infinity;
      }
      return Number(res);
    }
  });

  // SUMIF
  reg.register({
    name: "SUMIF",
    category: "math",
    minArgs: 2,
    maxArgs: 3,
    description: "Sums cells matching specified criterion",
    fn: (args) => {
      const rangeMat = toMatrix(args[0]!);
      const criterion = args[1]!;
      const sumMat = args.length > 2 ? toMatrix(args[2]!) : rangeMat;

      const flatRange = rangeMat.flatten();
      const flatSum = sumMat.flatten();
      const matched: number[] = [];

      for (let i = 0; i < flatRange.length; i++) {
        const val = flatRange[i]!;
        if (matchesCriterion(val, criterion)) {
          const sumVal = flatSum[i];
          if (typeof sumVal === "number") {
            matched.push(sumVal);
          }
        }
      }
      return compensatedSum(matched);
    }
  });

  // SUMIFS
  reg.register({
    name: "SUMIFS",
    category: "math",
    minArgs: 3,
    maxArgs: -1,
    description: "Sums cells matching multiple criteria sets",
    fn: (args) => {
      const sumMat = toMatrix(args[0]!);
      const flatSum = sumMat.flatten();
      const criteriaPairs: Array<{ items: PrimitiveValue[]; crit: CellValue }> = [];

      for (let i = 1; i < args.length; i += 2) {
        if (i + 1 >= args.length) throw TrellisError.valueError("Missing criterion in SUMIFS");
        const cRange = toMatrix(args[i]!).flatten();
        criteriaPairs.push({ items: cRange, crit: args[i + 1]! });
      }

      const matched: number[] = [];
      for (let idx = 0; idx < flatSum.length; idx++) {
        let allMatch = true;
        for (const pair of criteriaPairs) {
          if (!matchesCriterion(pair.items[idx]!, pair.crit)) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          const v = flatSum[idx];
          if (typeof v === "number") matched.push(v);
        }
      }
      return compensatedSum(matched);
    }
  });

  // SUMPRODUCT
  reg.register({
    name: "SUMPRODUCT",
    category: "math",
    minArgs: 1,
    maxArgs: -1,
    description: "Sums the products of corresponding array components",
    fn: (args) => {
      const arrays = args.map(toMatrix);
      if (arrays.length === 0) return 0;
      const first = arrays[0]!;
      for (let m = 1; m < arrays.length; m++) {
        if (arrays[m]!.rowCount !== first.rowCount || arrays[m]!.colCount !== first.colCount) {
          throw TrellisError.valueError("SUMPRODUCT array dimensions must match exactly");
        }
      }
      const matrices = arrays.map((a) => a.flatten());
      const count = matrices[0]!.length;
      if (matrices.length === 2) {
        const numeric = (items: PrimitiveValue[]): number[] => items.map(v => typeof v === "number" ? v : 0);
        return finitePairedDot(numeric(matrices[0]!), numeric(matrices[1]!));
      }

      let total = 0;
      for (let i = 0; i < count; i++) {
        let prod = 1;
        for (let m = 0; m < matrices.length; m++) {
          const val = matrices[m]![i];
          prod *= typeof val === "number" ? val : 0;
        }
        total += prod;
      }
      return total;
    }
  });

  // MMULT
  reg.register({
    name: "MMULT",
    category: "math",
    minArgs: 2,
    maxArgs: 2,
    description: "Matrix multiplication of two arrays",
    fn: (args) => {
      const a = toMatrix(args[0]!);
      const b = toMatrix(args[1]!);
      if (a.colCount !== b.rowCount) {
        throw TrellisError.valueError("MMULT matrix dimensions incompatible: columns of A must equal rows of B");
      }

      const rowsA = a.rowCount;
      const colsA = a.colCount;
      const colsB = b.colCount;
      const res: PrimitiveValue[][] = [];

      for (let r = 0; r < rowsA; r++) {
        const rowArr: PrimitiveValue[] = [];
        for (let c = 0; c < colsB; c++) {
          const left: number[] = [], right: number[] = [];
          for (let k = 0; k < colsA; k++) {
            left.push(coerceToNumber(a.get(r, k)));
            right.push(coerceToNumber(b.get(k, c)));
          }
          rowArr.push(finitePairedDot(left, right));
        }
        res.push(rowArr);
      }
      return new TMatrix(res);
    }
  });

  // TRANSPOSE
  reg.register({
    name: "TRANSPOSE",
    category: "math",
    minArgs: 1,
    maxArgs: 1,
    description: "Transposes the rows and columns of an array",
    fn: (args) => toMatrix(args[0]!).transpose()
  });
}

function toMatrix(val: CellValue): TMatrix {
  if (val instanceof TMatrix) return val;
  return TMatrix.scalar(val as PrimitiveValue);
}

export function matchesCriterion(val: PrimitiveValue, criterion: CellValue): boolean {
  if (criterion === null || criterion === undefined) {
    return val === null || val === undefined;
  }

  const critStr = String(criterion).trim();

  // Comparison prefix: >=, <=, <>, >, <, =
  if (critStr.startsWith(">=")) {
    const target = coerceToNumber(critStr.slice(2).trim());
    return coerceToNumber(val) >= target;
  }
  if (critStr.startsWith("<=")) {
    const target = coerceToNumber(critStr.slice(2).trim());
    return coerceToNumber(val) <= target;
  }
  if (critStr.startsWith("<>")) {
    const target = critStr.slice(2).trim();
    return String(val) !== target;
  }
  if (critStr.startsWith(">")) {
    const target = coerceToNumber(critStr.slice(1).trim());
    return coerceToNumber(val) > target;
  }
  if (critStr.startsWith("<")) {
    const target = coerceToNumber(critStr.slice(1).trim());
    return coerceToNumber(val) < target;
  }
  if (critStr.startsWith("=")) {
    const target = critStr.slice(1).trim();
    return compareValues(val, target) === 0;
  }

  // Exact comparison
  return compareValues(val, criterion) === 0;
}
