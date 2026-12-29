/**
 * Vectorized aggregate operations accelerated by chunk Zone Map statistics.
 */

import { exactFiniteSum } from "@trellis/core";
import { Column } from "./column.js";
import { CHUNK_SIZE, Float64Chunk } from "./chunk.js";

/**
 * Calculates sum over a row range, accelerating fully covered chunks via Zone Map aggregates.
 */
function vectorSumFast(column: Column, startRow: number, endRow: number): number {
  let sum = 0;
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
        }
      }
    } else {
      for (let i = localStart; i <= localEnd; i++) {
        const val = chunk.get(i);
        if (typeof val === "number") {
          sum += val;
        }
      }
    }
  }

  return sum;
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
  const raw = vectorSumFast(column, startRow, endRow);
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

    if (chunk.type === "FLOAT64" && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      if (chunk.zoneMap.count > 0 && chunk.zoneMap.min < min) {
        min = chunk.zoneMap.min;
      }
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

    if (chunk.type === "FLOAT64" && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      if (chunk.zoneMap.count > 0 && chunk.zoneMap.max > max) {
        max = chunk.zoneMap.max;
      }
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
  let count = 0;
  const sum = vectorSumFast(column, startRow, endRow);

  const startChunkIdx = Math.floor(startRow / CHUNK_SIZE);
  const endChunkIdx = Math.floor(endRow / CHUNK_SIZE);

  for (let cIdx = startChunkIdx; cIdx <= endChunkIdx; cIdx++) {
    const chunk = column.getChunk(cIdx);
    if (!chunk || chunk.type === "DICTIONARY") continue;

    const chunkStartRow = cIdx * CHUNK_SIZE;
    const chunkEndRow = chunkStartRow + CHUNK_SIZE - 1;

    if (chunk.type === "FLOAT64" && chunkStartRow >= startRow && chunkEndRow <= endRow) {
      count += chunk.zoneMap.count;
      continue;
    }

    const localStart = Math.max(0, startRow - chunkStartRow);
    const localEnd = Math.min(CHUNK_SIZE - 1, endRow - chunkStartRow);

    for (let i = localStart; i <= localEnd; i++) {
      if (!chunk.nullMask.isNull(i) && typeof chunk.get(i) === "number") {
        count++;
      }
    }
  }

  if (count === 0) return 0;
  return Number.isFinite(sum) ? sum / count : recoverFiniteRange(column, startRow, endRow, sum, count);
}
