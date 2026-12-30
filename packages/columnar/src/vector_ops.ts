/**
 * Vectorized aggregate operations accelerated by chunk Zone Map statistics.
 */

import { exactFiniteSum } from "@trellis/core";
import { Column } from "./column.js";
import { CHUNK_SIZE, Float64Chunk } from "./chunk.js";

/**
 * Calculates sum over a row range, accelerating fully covered chunks via Zone Map aggregates.
 */
function scanNumericRange(column: Column, startRow: number, endRow: number, collectCount: false): number;
function scanNumericRange(column: Column, startRow: number, endRow: number, collectCount: true): [number, number];
function scanNumericRange(column: Column, startRow: number, endRow: number, collectCount: boolean): number | [number, number] {
  let sum = 0;
  let count = 0;
  const startChunkIdx = Math.floor(startRow / CHUNK_SIZE);
  const endChunkIdx = Math.floor(endRow / CHUNK_SIZE);

  for (let cIdx = startChunkIdx; cIdx <= endChunkIdx; cIdx++) {
    const chunk = column.getChunk(cIdx);
    // Dictionary zone maps summarize encoded IDs, not numeric cells.
    if (!chunk || chunk.type === "DICTIONARY") continue;

    const chunkStartRow = cIdx * CHUNK_SIZE;
    const chunkEndRow = chunkStartRow + CHUNK_SIZE - 1;

    // Fast path: Chunk is entirely encompassed within [startRow..endRow]
    if (chunk.type === "FLOAT64" && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      sum += chunk.zoneMap.sum;
      if (collectCount) count += chunk.zoneMap.count;
      continue;
    }

    // Partial chunk iteration
    const localStart = Math.max(0, startRow - chunkStartRow);
    const localEnd = Math.min(CHUNK_SIZE - 1, endRow - chunkStartRow);

    if (chunk.type === "FLOAT64") {
      const fChunk = chunk as Float64Chunk;
      const data = fChunk.data;
      const mask = fChunk.nullMask;
      for (let i = localStart; i <= localEnd; i++) {
        if (!mask.isNull(i)) {
          sum += data[i]!;
          if (collectCount) count++;
        }
      }
    } else {
      for (let i = localStart; i <= localEnd; i++) {
        const val = chunk.get(i);
        if (typeof val === "number") {
          sum += val;
          if (collectCount) count++;
        }
      }
    }
  }

  return collectCount ? [sum, count] : sum;
}

// The chunk aggregates and the partial scan use ordinary binary64 addition.
// Rescan only an exceptional range. A streaming exact accumulator preserves
// residuals without storing the selected cells or changing dictionary semantics.
function* numericValues(column: Column, startRow: number, endRow: number): Iterable<number> {
  for (let cIdx = Math.floor(startRow / CHUNK_SIZE); cIdx <= Math.floor(endRow / CHUNK_SIZE); cIdx++) {
    const chunk = column.getChunk(cIdx);
    if (!chunk || chunk.type === "DICTIONARY") continue;
    const base = cIdx * CHUNK_SIZE;
    const lo = Math.max(0, startRow - base);
    const hi = Math.min(CHUNK_SIZE - 1, endRow - base);
    for (let i = lo; i <= hi; i++) {
      const value = chunk.get(i);
      if (typeof value === "number") yield value;
    }
  }
}

function recoverFiniteRange(column: Column, startRow: number, endRow: number, raw: number, count: number): number {
  for (const value of numericValues(column, startRow, endRow)) {
    if (!Number.isFinite(value)) return raw / count;
  }
  return exactFiniteSum(numericValues(column, startRow, endRow), count);
}

export function vectorSum(column: Column, startRow: number, endRow: number): number {
  const raw = scanNumericRange(column, startRow, endRow, false);
  return Number.isFinite(raw) ? raw : recoverFiniteRange(column, startRow, endRow, raw, 1);
}

/**
 * Finds minimum value over a row range utilizing Zone Map pruning.
 */
export function vectorMin(column: Column, startRow: number, endRow: number): number {
  let min = Infinity;
  const startChunkIdx = Math.floor(startRow / CHUNK_SIZE);
  const endChunkIdx = Math.floor(endRow / CHUNK_SIZE);

  for (let cIdx = startChunkIdx; cIdx <= endChunkIdx; cIdx++) {
    const chunk = column.getChunk(cIdx);
    if (!chunk || chunk.type === "DICTIONARY") continue;

    const chunkStartRow = cIdx * CHUNK_SIZE;
    const chunkEndRow = chunkStartRow + CHUNK_SIZE - 1;

    // Generic zone bounds summarize only actual numeric values, even
    // though their count includes nonnumeric cells. Bounds are safe for
    // extrema (not for numeric count/mean).
    const hasNumericBounds = chunk.type === "FLOAT64" || chunk.type === "GENERIC";
    if (hasNumericBounds && chunk.zoneMap.min >= min) continue;
    if (hasNumericBounds && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      if (chunk.zoneMap.min < min) min = chunk.zoneMap.min;
      continue;
    }

    const localStart = Math.max(0, startRow - chunkStartRow);
    const localEnd = Math.min(CHUNK_SIZE - 1, endRow - chunkStartRow);

    for (let i = localStart; i <= localEnd; i++) {
      const val = chunk.get(i);
      if (typeof val === "number" && val < min) {
        min = val;
      }
    }
  }

  return min;
}

/**
 * Finds maximum value over a row range utilizing Zone Map pruning.
 */
export function vectorMax(column: Column, startRow: number, endRow: number): number {
  let max = -Infinity;
  const startChunkIdx = Math.floor(startRow / CHUNK_SIZE);
  const endChunkIdx = Math.floor(endRow / CHUNK_SIZE);

  for (let cIdx = startChunkIdx; cIdx <= endChunkIdx; cIdx++) {
    const chunk = column.getChunk(cIdx);
    if (!chunk || chunk.type === "DICTIONARY") continue;

    const chunkStartRow = cIdx * CHUNK_SIZE;
    const chunkEndRow = chunkStartRow + CHUNK_SIZE - 1;

    const hasNumericBounds = chunk.type === "FLOAT64" || chunk.type === "GENERIC";
    if (hasNumericBounds && chunk.zoneMap.max <= max) continue;
    if (hasNumericBounds && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      if (chunk.zoneMap.max > max) max = chunk.zoneMap.max;
      continue;
    }

    const localStart = Math.max(0, startRow - chunkStartRow);
    const localEnd = Math.min(CHUNK_SIZE - 1, endRow - chunkStartRow);

    for (let i = localStart; i <= localEnd; i++) {
      const val = chunk.get(i);
      if (typeof val === "number" && val > max) {
        max = val;
      }
    }
  }

  return max;
}

/**
 * Calculates arithmetic mean over a row range.
 */
export function vectorMean(column: Column, startRow: number, endRow: number): number {
  // Sum and numeric support share the same chunk and cell traversal.
  // Full typed chunks preserve zone-map accumulation order; partial and
  // generic chunks do not repeat null checks or polymorphic reads.
  const [sum, count] = scanNumericRange(column, startRow, endRow, true);
  if (count === 0) return 0;
  return Number.isFinite(sum) ? sum / count : recoverFiniteRange(column, startRow, endRow, sum, count);
}
