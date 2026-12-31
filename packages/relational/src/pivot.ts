/**
 * Multi-dimensional Pivot Table calculation engine with hierarchical headers and grand totals.
 */

import { RelationalTable } from "./table.js";
import { tupleKey } from "./tuple_key.js";
import { AggregationType } from "./groupby.js";
import { PrimitiveValue, TMatrix, coerceToNumber } from "@trellis/core";

export interface PivotValueSpec {
  readonly column: string;
  readonly aggregation: AggregationType;
  readonly label?: string;
}

export interface PivotConfig {
  readonly rowFields: string[];
  readonly columnFields: string[];
  readonly values: PivotValueSpec[];
  readonly showGrandTotals?: boolean;
}

interface AggregateState { sum: number; count: number; min: number; max: number }

function emptyState(): AggregateState {
  return { sum: 0, count: 0, min: Infinity, max: -Infinity };
}

function mergeState(target: AggregateState, source: AggregateState): void {
  if (source.count === 0) return;
  target.sum += source.sum;
  target.count += source.count;
  target.min = Math.min(target.min, source.min);
  target.max = Math.max(target.max, source.max);
}

function finishState(state: AggregateState, aggregation: AggregationType, margin: boolean): PrimitiveValue {
  if (state.count === 0) {
    return margin && (aggregation === "SUM" || aggregation === "COUNT") ? 0 : null;
  }
  switch (aggregation) {
    case "SUM": return state.sum;
    case "COUNT": return state.count;
    case "AVERAGE": return state.sum / state.count;
    case "MIN": return state.min;
    case "MAX": return state.max;
  }
}

export class PivotEngine {
  /**
   * Computes a 2D Pivot Table matrix from relational input records.
   */
  public static computePivot(table: RelationalTable, config: PivotConfig): TMatrix {
    const showGrandTotals = config.showGrandTotals !== false;

    // 1. Identify unique distinct row groups
    const rowGroupMap = new Map<string, PrimitiveValue[]>();
    // 2. Identify unique distinct column groups
    const colGroupMap = new Map<string, PrimitiveValue[]>();

    // Discover groups and accumulate their cells in one scan. Reuse each
    // tuple identity for both tasks rather than coercing its values twice.
    const cellData = new Map<string, Map<string, AggregateState[]>>();

    for (const row of table.rows) {
      const rVals = config.rowFields.map(f => row[f] ?? "Total");
      const cVals = config.columnFields.map(f => row[f] ?? "Total");
      const rKey = tupleKey(rVals);
      const cKey = tupleKey(cVals);
      if (!rowGroupMap.has(rKey)) rowGroupMap.set(rKey,rVals);
      if (!colGroupMap.has(cKey)) colGroupMap.set(cKey,cVals);

      let rowMap = cellData.get(rKey);
      if (!rowMap) {
        rowMap = new Map();
        cellData.set(rKey, rowMap);
      }

      let accList = rowMap.get(cKey);
      if (!accList) {
        accList = config.values.map(emptyState);
        rowMap.set(cKey, accList);
      }

      for (let vIdx = 0; vIdx < config.values.length; vIdx++) {
        const spec = config.values[vIdx]!;
        const raw = row[spec.column];
        if (raw !== null && raw !== undefined && raw !== "") {
          const num = coerceToNumber(raw);
          const acc = accList[vIdx]!;
          acc.sum += num;
          acc.count++;
          if (num < acc.min) acc.min = num;
          if (num > acc.max) acc.max = num;
        }
      }
    }

    const rowGroups = Array.from(rowGroupMap.entries());
    const colGroups = Array.from(colGroupMap.entries());

    // Construct 2D Output Grid
    const outputGrid: PrimitiveValue[][] = [];

    // Header row 1: Row field labels + Column group labels
    const headerRow: PrimitiveValue[] = [...config.rowFields];
    for (const [, cVals] of colGroups) {
      const colLabel = cVals.join(" - ");
      for (const valSpec of config.values) {
        const label = valSpec.label || `${valSpec.aggregation} of ${valSpec.column}`;
        headerRow.push(cVals.length > 0 ? `${colLabel} (${label})` : label);
      }
    }
    if (showGrandTotals) {
      for (const valSpec of config.values) {
        headerRow.push(`Total (${valSpec.label || valSpec.column})`);
      }
    }
    outputGrid.push(headerRow);

    // Data rows
    const colTotals = Array.from({ length: colGroups.length * config.values.length }, emptyState);
    const overallGrandTotals = config.values.map(emptyState);

    for (const [rKey, rVals] of rowGroups) {
      const gridRow: PrimitiveValue[] = [...rVals];
      const rowTotals = config.values.map(emptyState);

      let colOffset = 0;
      for (const [cKey] of colGroups) {
        const accList = cellData.get(rKey)?.get(cKey);
        for (let vIdx = 0; vIdx < config.values.length; vIdx++) {
          const spec = config.values[vIdx]!;
          let cellResult: PrimitiveValue = null;

          const acc = accList?.[vIdx];
          if (acc) {
            cellResult = finishState(acc, spec.aggregation, false);
            if (showGrandTotals) {
              mergeState(rowTotals[vIdx]!, acc);
              mergeState(colTotals[colOffset]!, acc);
            }
          }

          gridRow.push(cellResult);
          colOffset++;
        }
      }

      if (showGrandTotals) {
        for (let vIdx = 0; vIdx < config.values.length; vIdx++) {
          gridRow.push(finishState(rowTotals[vIdx]!, config.values[vIdx]!.aggregation, true));
          mergeState(overallGrandTotals[vIdx]!, rowTotals[vIdx]!);
        }
      }

      outputGrid.push(gridRow);
    }

    // Grand total row
    if (showGrandTotals) {
      const grandTotalRow: PrimitiveValue[] = ["Grand Total"];
      for (let i = 1; i < config.rowFields.length; i++) grandTotalRow.push("");
      for (let i = 0; i < colTotals.length; i++) {
        grandTotalRow.push(finishState(colTotals[i]!, config.values[i % config.values.length]!.aggregation, true));
      }
      for (let i = 0; i < overallGrandTotals.length; i++) {
        grandTotalRow.push(finishState(overallGrandTotals[i]!, config.values[i]!.aggregation, true));
      }
      outputGrid.push(grandTotalRow);
    }

    return new TMatrix(outputGrid);
  }
}
