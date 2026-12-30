/**
 * Statistical distributions, regressions, rankings, and variance aggregations.
 */

import { FunctionRegistry, flattenNumericArgs, flattenAllArgs } from "./registry.js";
import { CellValue, PrimitiveValue, TMatrix, TrellisError, coerceToNumber, coerceToBoolean } from "@trellis/core";
import { matchesCriterion, exactFiniteSum } from "./math.js";
import { selectOrderPair } from "./order_statistic.js";

function finiteMean(nums: number[]): number {
  // Keep exact ordinary accumulations fast. A nonzero compensation can
  // be lost if the sum is rounded before dividing by the number of terms.
  if (nums.some(n => !Number.isFinite(n))) return nums.reduce((a,b)=>a+b,0) / nums.length;
  let sum=0, correction=0;
  for (const value of nums) {
    const next=sum+value;
    correction += Math.abs(sum)>=Math.abs(value) ? (sum-next)+value : (value-next)+sum;
    sum=next;
  }
  const total=sum+correction;
  if (correction === 0 && Number.isFinite(total)) return total/nums.length;
  // Divide the exact integer accumulator before binary64 rounding. Scaling
  // by the largest input can underflow a small residual after cancellation.
  return exactFiniteSum(nums, nums.length);
}

// Scaled residual norm avoids overflowing and underflowing squares.
function finiteDeviation(nums: number[], denom: number, variance = false): number {
  if (nums.some(n => !Number.isFinite(n))) return NaN;
  const anchor = nums[0]!;
  const translated = nums.map(n => n - anchor);
  // Center subnormal residuals in normal-range units before rounding.
  // Otherwise a half-unit mean can round to zero before subtraction.
  const residualMax = translated.reduce((a,b)=>Math.max(a,Math.abs(b)),0);
  const minNormal = 2 ** -1022;
  let inputScale = residualMax > 0 && residualMax < minNormal ? minNormal : 1;
  const centeredInputs = inputScale === 1 ? translated : translated.map(n=>n/inputScale);
  const mean = finiteMean(centeredInputs);
  let deviations = centeredInputs.map(n=>n-mean);
  if (deviations.some(n => !Number.isFinite(n))) {
    inputScale = nums.reduce((a,b)=>Math.max(a,Math.abs(b)),0);
    const normalized = nums.map(n=>n/inputScale);
    const center = finiteMean(normalized);
    deviations = normalized.map(n=>n-center);
  }
  const scale = deviations.reduce((a,b)=>Math.max(a,Math.abs(b)),0);
  if (scale === 0) return 0;
  const normalized = deviations.map(n=>n/scale);
  const meanSquare = (finiteMean(normalized.map(n=>n*n))*nums.length)/denom;
  if (variance && inputScale === 1) return (meanSquare * scale) * scale;
  const deviation = (Math.sqrt(meanSquare)*scale)*inputScale;
  return variance ? deviation*deviation : deviation;
}

// Evaluate the fitted line around the represented first abscissa rather
// than subtracting a huge intercept from a huge slope product.
function centeredPrediction(x: number[], y: number[], slope: number, target: number): number {
  if (slope === 0) return finiteMean(y);
  if (Number.isFinite(slope) && Number.isFinite(target) &&
      x.every(Number.isFinite) && y.every(Number.isFinite)) {
    // Evaluate the represented fitted slope and exact sample sums in
    // binary64 units. Rounding x/y centers independently can erase a
    // half-subnormal offset before it is multiplied by the slope.
    const n = BigInt(x.length);
    const bits = new DataView(new ArrayBuffer(8));
    let sx = 0n, sy = 0n;
    for (let i = 0; i < x.length; i++) {
      sx += binary64Units(x[i]!, bits);
      sy += binary64Units(y[i]!, bits);
    }
    const numerator = (sy << 1074n) +
      binary64Units(slope, bits) * (n * binary64Units(target, bits) - sx);
    return roundWideUnits(numerator, n);
  }
  const centerY = finiteMean(y);
  const relative = x.map(value => value - x[0]!);
  const targetRelative = target - x[0]!;
  const meanX = finiteMean(x);
  const delta = relative.every(Number.isFinite) && Number.isFinite(targetRelative)
    ? targetRelative - finiteMean(relative)
    : target - meanX;
  return centerY + (Number.isFinite(delta) ? slope * delta : slope * target - slope * meanX);
}

// A midpoint must round the combined value, not a separately rounded
// subnormal difference. Halve endpoints first only if their sum overflows.
function finiteMidpoint(a: number, b: number): number {
  const sum = a + b;
  return Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2;
}

// Bounded integral measurements need no full sort. Count exact ranks
// while preserving the previous sort path for arbitrary binary64 values,
// short ranges, and signed zeros whose stable ordering is observable.
function orderPair(nums: number[], lower: number, upper: number): [number, number] {
  if (nums.length >= 512 && Number.isInteger(lower) && Number.isInteger(upper)) {
    let min = nums[0]!, max = min;
    let bounded = true;
    for (const value of nums) {
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
        bounded = false;
        break;
      }
      if (value < min) min = value;
      if (value > max) max = value;
      if (max - min > 255) {
        bounded = false;
        break;
      }
    }
    if (bounded) {
      const bins = new Uint32Array(256);
      for (const value of nums) {
        const i = value - min;
        bins[i] = bins[i]! + 1;
      }
      let cumulative = 0;
      let lo: number | undefined;
      for (let bin = 0; bin <= max - min; bin++) {
        cumulative += bins[bin]!;
        if (lo === undefined && cumulative > lower) lo = min + bin;
        if (cumulative > upper) return [lo!, min + bin];
      }
    }
  }
  if (nums.length >= 512 && Number.isInteger(lower) && Number.isInteger(upper) &&
      lower >= 0 && upper < nums.length && lower <= upper &&
      nums.every(n => Number.isFinite(n) && !Object.is(n, -0))) {
    return selectOrderPair(nums, lower, upper);
  }
  nums.sort((a, b) => a - b);
  return [nums[lower]!, nums[upper]!];
}

// Integer representation of every finite binary64 value in 2^-1074 units.
function binary64Units(value: number, bits: DataView): bigint {
  bits.setFloat64(0, value, false);
  const raw = bits.getBigUint64(0, false);
  const exponent = Number((raw >> 52n) & 0x7ffn);
  const fraction = raw & ((1n << 52n) - 1n);
  const significand = exponent === 0 ? fraction : (1n << 52n) | fraction;
  const magnitude = significand << BigInt(Math.max(0, exponent - 1));
  return raw >> 63n ? -magnitude : magnitude;
}

// Round a rational number in 2^-2148 units to binary64 once.
function roundWideUnits(numerator: bigint, denominator: bigint): number {
  if (numerator === 0n) return 0;
  const magnitude = numerator < 0n ? -numerator : numerator;
  const integral = magnitude / denominator;
  const shift = Math.max(1074, integral.toString(2).length - 53);
  const quantum = denominator << BigInt(shift);
  let rounded = magnitude / quantum;
  const remainder = magnitude % quantum;
  if (2n * remainder > quantum || (2n * remainder === quantum && (rounded & 1n) !== 0n)) {
    rounded += 1n;
  }
  return (numerator < 0n ? -1 : 1) * Number(rounded) * 2 ** (shift - 2148);
}

// Exact covariance over represented binary64 inputs. Every finite value is
// an integer multiple of 2^-1074. Thus n*sum(x*y)-sum(x)*sum(y) is an exact
// integer in units of 2^-2148; round once after the final rational division.
function exactCovariance(x: number[], y: number[], divisor: number): number {
  if (x.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return NaN;
  const bits = new DataView(new ArrayBuffer(8));
  let sx = 0n, sy = 0n, sxy = 0n;
  for (let i = 0; i < x.length; i++) {
    const a = binary64Units(x[i]!, bits), b = binary64Units(y[i]!, bits);
    sx += a;
    sy += b;
    sxy += a * b;
  }
  const n = BigInt(x.length);
  const numerator = n * sxy - sx * sy;
  return roundWideUnits(numerator, n * BigInt(divisor));
}

export function registerStatsFunctions(reg: FunctionRegistry): void {
  // AVERAGE
  reg.register({
    name: "AVERAGE",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates the arithmetic mean of numeric arguments",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) throw TrellisError.divZero();
      return finiteMean(nums);
    }
  });

  // AVERAGEIF
  reg.register({
    name: "AVERAGEIF",
    category: "stats",
    minArgs: 2,
    maxArgs: 3,
    description: "Calculates average of cells matching criterion",
    fn: (args) => {
      const rangeMat = toMatrix(args[0]!).flatten();
      const criterion = args[1]!;
      const avgMat = args.length > 2 ? toMatrix(args[2]!).flatten() : rangeMat;

      const matched: number[] = [];
      for (let i = 0; i < rangeMat.length; i++) {
        if (matchesCriterion(rangeMat[i]!, criterion)) {
          const val = avgMat[i];
          if (typeof val === "number") {
            matched.push(val);
          }
        }
      }
      if (matched.length === 0) throw TrellisError.divZero();
      return finiteMean(matched);
    }
  });

  // COUNT
  reg.register({
    name: "COUNT",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Counts the number of cells that contain numbers",
    fn: (args) => {
      let count = 0;
      for (const arg of args) {
        if (arg instanceof TMatrix) {
          for (const v of arg.flatten()) {
            if (typeof v === "number" || v instanceof Date) count++;
          }
        } else if (typeof arg === "number" || arg instanceof Date) {
          count++;
        }
      }
      return count;
    }
  });

  // COUNTA
  reg.register({
    name: "COUNTA",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Counts non-empty cells across arguments",
    fn: (args) => {
      let count = 0;
      for (const v of flattenAllArgs(args)) {
        // A cell holding the empty string is not blank: COUNTA counts it, and so
        // does a "" argument. Only a missing value is skipped.
        if (v !== null && v !== undefined) {
          count++;
        }
      }
      return count;
    }
  });

  // COUNTBLANK
  reg.register({
    name: "COUNTBLANK",
    category: "stats",
    minArgs: 1,
    maxArgs: 1,
    description: "Counts empty cells in a range",
    fn: (args) => {
      let count = 0;
      for (const v of flattenAllArgs(args)) {
        if (v === null || v === undefined || v === "") {
          count++;
        }
      }
      return count;
    }
  });

  // COUNTIF
  reg.register({
    name: "COUNTIF",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Counts cells that meet a given criterion",
    fn: (args) => {
      const items = toMatrix(args[0]!).flatten();
      const crit = args[1]!;
      let count = 0;
      for (const item of items) {
        if (matchesCriterion(item, crit)) count++;
      }
      return count;
    }
  });

  // MIN, MAX
  reg.register({
    name: "MIN",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Returns smallest number among arguments",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) return 0;
      let min = nums[0]!;
      for (let i = 1; i < nums.length; i++) {
        if (nums[i]! < min) min = nums[i]!;
      }
      return min;
    }
  });

  reg.register({
    name: "MAX",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Returns largest number among arguments",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) return 0;
      let max = nums[0]!;
      for (let i = 1; i < nums.length; i++) {
        if (nums[i]! > max) max = nums[i]!;
      }
      return max;
    }
  });

  // MEDIAN
  reg.register({
    name: "MEDIAN",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates the median of numbers",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) throw TrellisError.numError();
      const mid = Math.floor(nums.length / 2);
      const [lo, hi] = orderPair(nums, Math.floor((nums.length - 1) / 2), mid);
      return nums.length % 2 === 1 ? hi : finiteMidpoint(lo, hi);
    }
  });

  // STDEV.S, STDEV.P
  reg.register({
    name: "STDEV.S",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates sample standard deviation",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length < 2) throw TrellisError.divZero();
      return finiteDeviation(nums, nums.length - 1);
    }
  });

  reg.register({
    name: "STDEV.P",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates population standard deviation",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) throw TrellisError.divZero();
      return finiteDeviation(nums, nums.length);
    }
  });

  // VAR.S, VAR.P
  reg.register({
    name: "VAR.S",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates sample variance",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length < 2) throw TrellisError.divZero();
      return finiteDeviation(nums, nums.length - 1, true);
    }
  });

  reg.register({
    name: "VAR.P",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates population variance",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) throw TrellisError.divZero();
      return finiteDeviation(nums, nums.length, true);
    }
  });

  // PERCENTILE
  reg.register({
    name: "PERCENTILE",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the k-th percentile of values in a range",
    fn: (args) => {
      const nums = flattenNumericArgs([args[0]!]);
      const k = coerceToNumber(args[1]!);
      if (nums.length === 0 || k < 0 || k > 1) throw TrellisError.numError();
      const rank = k * (nums.length - 1);
      const lower = Math.floor(rank);
      const upper = Math.ceil(rank);
      const weight = rank - lower;
      const [a, b] = orderPair(nums, lower, upper);
      if (lower === upper || a === b) return a;
      if (weight === 0.5) return finiteMidpoint(a, b);
      // For finite represented endpoints and weight, interpolate exactly in
      // 2^-2148 units. This avoids both overflowed spans and cancellation
      // between a rounded increment and a large endpoint.
      if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(weight)) {
        const bits = new DataView(new ArrayBuffer(8));
        const lo = binary64Units(a, bits), hi = binary64Units(b, bits);
        const w = binary64Units(weight, bits);
        return roundWideUnits((lo << 1074n) + (hi - lo) * w, 1n);
      }
      const span = b - a;
      return Number.isFinite(span) ? a + span * weight : a * (1 - weight) + b * weight;
    }
  });

  // CORREL, SLOPE, INTERCEPT, FORECAST
  reg.register({
    name: "CORREL",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Pearson product moment correlation coefficient",
    fn: (args) => {
      const y = toMatrix(args[0]!).flatten().map(coerceToNumber);
      const x = toMatrix(args[1]!).flatten().map(coerceToNumber);
      if (y.length !== x.length || y.length === 0) throw TrellisError.numError();

      if (x.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return NaN;
      // Translate before scaling so a large common offset cannot erase
      // variation. If even the subtraction overflows, scale the input first.
      const centered = (values: number[]): number[] => {
        let shifted = values.map(value => value - values[0]!);
        if (shifted.some(value => !Number.isFinite(value))) {
          const rawScale = values.reduce((a,b) => Math.max(a, Math.abs(b)), 0);
          shifted = values.map(value => value / rawScale);
        }
        const scale = shifted.reduce((a,b) => Math.max(a, Math.abs(b)), 0);
        if (scale === 0) return shifted;
        const normalized = shifted.map(value => value / scale);
        const mean = finiteMean(normalized);
        return normalized.map(value => value - mean);
      };
      const a = centered(x), b = centered(y);
      const xx = finiteMean(a.map(v => v*v));
      const yy = finiteMean(b.map(v => v*v));
      const den = Math.sqrt(xx) * Math.sqrt(yy);
      if (den === 0) throw TrellisError.divZero();
      const num = finiteMean(a.map((v,i) => v*b[i]!));
      return Math.max(-1, Math.min(1, num / den));
    }
  });

  reg.register({
    name: "SLOPE",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Slope of the linear regression line",
    fn: (args) => {
      const y = toMatrix(args[0]!).flatten().map(coerceToNumber);
      const x = toMatrix(args[1]!).flatten().map(coerceToNumber);
      if (y.length !== x.length || y.length === 0) throw TrellisError.numError();

      if (x.some(v => !Number.isFinite(v)) || y.some(v => !Number.isFinite(v))) return NaN;
      // Translate before normalizing so large common offsets retain their
      // representable variation. Power-of-two normalization avoids rounding
      // the scale itself and makes the final exponent adjustment explicit.
      const centered = (values: number[]): { points: number[]; exponent: number } => {
        let shifted = values.map(v => v - values[0]!);
        let exponent: number;
        if (shifted.some(v => !Number.isFinite(v))) {
          const max = values.reduce((a,b) => Math.max(a, Math.abs(b)), 0);
          exponent = Math.min(1023, Math.floor(Math.log2(max)));
          const scale = 2 ** exponent;
          shifted = values.map(v => v / scale - values[0]! / scale);
        } else {
          const max = shifted.reduce((a,b) => Math.max(a, Math.abs(b)), 0);
          exponent = max === 0 ? 0 : Math.min(1023, Math.floor(Math.log2(max)));
          const scale = 2 ** exponent;
          shifted = shifted.map(v => v / scale);
        }
        const mean = finiteMean(shifted);
        return { points: shifted.map(v => v - mean), exponent };
      };
      const a = centered(x), b = centered(y);
      const den = finiteMean(a.points.map(v => v * v));
      if (den === 0) throw TrellisError.divZero();
      const num = finiteMean(a.points.map((v,i) => v * b.points[i]!));
      let result = num / den;
      // Applying a scale ratio directly can overflow even when the final
      // slope is finite; advance in representable exponent chunks instead.
      let exponent = b.exponent - a.exponent;
      while (exponent > 1023) { result *= 2 ** 1023; exponent -= 1023; }
      while (exponent < -1022) { result *= 2 ** -1022; exponent += 1022; }
      return result * 2 ** exponent;
    }
  });

  reg.register({
    name: "INTERCEPT",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Intercept of the linear regression line",
    fn: (args) => {
      const y = toMatrix(args[0]!).flatten().map(coerceToNumber);
      const x = toMatrix(args[1]!).flatten().map(coerceToNumber);
      const slope = reg.call("SLOPE", args, {} as any) as number;
      return centeredPrediction(x, y, slope, 0);
    }
  });

  reg.register({
    name: "FORECAST",
    category: "stats",
    minArgs: 3,
    maxArgs: 3,
    description: "Calculates future value along a linear trend",
    fn: (args) => {
      const targetX = coerceToNumber(args[0]!);
      const slope = reg.call("SLOPE", [args[1]!, args[2]!], {} as any) as number;
      const y = toMatrix(args[1]!).flatten().map(coerceToNumber);
      const x = toMatrix(args[2]!).flatten().map(coerceToNumber);
      return centeredPrediction(x, y, slope, targetX);
    }
  });

  // NORM.DIST
  reg.register({
    name: "NORM.DIST",
    category: "stats",
    minArgs: 4,
    maxArgs: 4,
    description: "Normal distribution probability or density",
    fn: (args) => {
      const x = coerceToNumber(args[0]!);
      const mean = coerceToNumber(args[1]!);
      const stdev = coerceToNumber(args[2]!);
      const cumulative = coerceToBoolean(args[3]!);
      if (stdev <= 0) throw TrellisError.numError();

      const difference = x - mean;
      const z = !Number.isFinite(difference) && Number.isFinite(x) &&
        Number.isFinite(mean) && Number.isFinite(stdev)
        ? x / stdev - mean / stdev : difference / stdev;
      if (cumulative) return normalCdf(z);
      // Combine scale and exponent before rounding when direct density
      // intermediates would overflow or underflow.
      const radial = Math.exp(-0.5 * z * z);
      const scale = stdev * Math.sqrt(2 * Math.PI);
      if (radial < 2 ** -1022 || !Number.isFinite(scale) || scale < 2 ** -1022) {
        return Math.exp(-0.5 * z * z - Math.log(stdev) - 0.5 * Math.log(2 * Math.PI));
      }
      return radial / scale;
    }
  });

  // NORM.INV: Inverse of the normal cumulative distribution
  reg.register({
    name: "NORM.INV",
    category: "stats",
    minArgs: 3,
    maxArgs: 3,
    description: "Calculates inverse of the normal cumulative distribution",
    fn: (args) => {
      const prob = coerceToNumber(args[0]!);
      const mean = coerceToNumber(args[1]!);
      const stdev = coerceToNumber(args[2]!);
      if (prob <= 0 || prob >= 1 || stdev <= 0) throw TrellisError.numError();
      const z = normInvStandard(prob);
      if (Number.isFinite(z) && Number.isFinite(stdev) && Number.isFinite(mean)) {
        // Form the represented affine quantile in exact 2^-2148 units,
        // rounding only after addition; finite cancellation and overflow of
        // the isolated product are both handled by the same accumulator.
        const bits = new DataView(new ArrayBuffer(8));
        const numerator = (binary64Units(mean, bits) << 1074n) +
          binary64Units(z, bits) * binary64Units(stdev, bits);
        return roundWideUnits(numerator, 1n);
      }
      return mean + z * stdev;
    }
  });

  // COVARIANCE.S: Sample Covariance
  reg.register({
    name: "COVARIANCE.S",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Calculates sample covariance of two data series",
    fn: (args) => {
      const arr1 = toMatrix(args[0]!).flatten().map(coerceToNumber);
      const arr2 = toMatrix(args[1]!).flatten().map(coerceToNumber);
      if (arr1.length !== arr2.length || arr1.length < 2) throw TrellisError.numError();
      return exactCovariance(arr1, arr2, arr1.length - 1);
    }
  });

  // COVARIANCE.P: Population Covariance
  reg.register({
    name: "COVARIANCE.P",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Calculates population covariance of two data series",
    fn: (args) => {
      const arr1 = toMatrix(args[0]!).flatten().map(coerceToNumber);
      const arr2 = toMatrix(args[1]!).flatten().map(coerceToNumber);
      if (arr1.length !== arr2.length || arr1.length === 0) throw TrellisError.numError();
      return exactCovariance(arr1, arr2, arr1.length);
    }
  });

  // PERCENTILE.INC
  reg.register({
    name: "PERCENTILE.INC",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Calculates the k-th percentile of values in a range",
    fn: (args) => reg.call("PERCENTILE", args, null as any)
  });

  // QUARTILE.INC
  reg.register({
    name: "QUARTILE.INC",
    category: "stats",
    minArgs: 2,
    maxArgs: 2,
    description: "Calculates the quartile of a data set based on percentile values",
    fn: (args) => {
      const quart = Math.trunc(coerceToNumber(args[1]!));
      if (quart < 0 || quart > 4) throw TrellisError.numError();
      return reg.call("PERCENTILE", [args[0]!, quart * 0.25], null as any);
    }
  });

  // MODE.SNGL: Most frequent value
  reg.register({
    name: "MODE.SNGL",
    category: "stats",
    minArgs: 1,
    maxArgs: -1,
    description: "Calculates the most frequently occurring value in a dataset",
    fn: (args) => {
      const nums = flattenNumericArgs(args);
      if (nums.length === 0) throw TrellisError.naError();

      const counts = new Map<number, number>();
      let maxCount = 0;
      for (const n of nums) {
        const c = (counts.get(n) || 0) + 1;
        counts.set(n, c);
        if (c > maxCount) maxCount = c;
      }

      if (maxCount <= 1) throw TrellisError.naError();

      for (const n of nums) {
        if (counts.get(n) === maxCount) {
          return n;
        }
      }
      throw TrellisError.naError();
    }
  });
}

function toMatrix(val: CellValue): TMatrix {
  if (val instanceof TMatrix) return val;
  return TMatrix.scalar(val as PrimitiveValue);
}

/**
 * Rational approximation of standard normal quantile function (Acklam's algorithm).
 */
function normInvStandard(p: number): number {
  const a = [
    -3.969683028665376e1,
    2.209460984245205e2,
    -2.759285104469687e2,
    1.38357751867269e2,
    -3.066479806614716e1,
    2.506628277459239
  ];
  const b = [
    -5.447609879822406e1,
    1.615858368580409e2,
    -1.556989798598866e2,
    6.680131188771972e1,
    -1.328068155288572e1
  ];
  const c = [
    -7.784894002430293e-3,
    -3.223964580411365e-1,
    -2.400758277161838,
    -2.549732539343734,
    4.374664141464968,
    2.938163982698783
  ];
  const d = [
    7.784695709041462e-3,
    3.224671290700398e-1,
    2.445134137142996,
    3.754408661907416
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
      (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
    ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
  );
}

/** Normal CDF: integrate the central series, and evaluate the positive
 * survival probability directly with the Mills-ratio continued fraction
 * in the tails. This avoids subtracting two almost equal numbers.
 */
function normalCdf(z: number): number {
  if (z === 0) return 0.5;
  const x = Math.abs(z);
  let tail: number;
  if (x < 2) {
    let term = x;
    let sum = term;
    for (let k = 1; k <= 32; k++) {
      term *= -0.5 * x * x / k;
      const add = term / (2 * k + 1);
      sum += add;
      if (Math.abs(add) <= Number.EPSILON * Math.abs(sum)) break;
    }
    tail = 0.5 - sum / Math.sqrt(2 * Math.PI);
  } else {
    let denominator = x;
    for (let k = 128; k >= 1; k--) denominator = x + k / denominator;
    tail = Math.exp(-0.5 * x * x - Math.log(denominator) - 0.5 * Math.log(2 * Math.PI));
  }
  return z < 0 ? tail : 1 - tail;
}
