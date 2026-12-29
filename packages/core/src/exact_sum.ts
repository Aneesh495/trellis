// Exact recovery for finite inputs whose compensated intermediate sum
// crosses the binary64 range. Every finite value is an integer in units
// of 2^-1074, including subnormals. Round only the final integer.
export function exactFiniteSum(nums: Iterable<number>, divisor = 1): number {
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

