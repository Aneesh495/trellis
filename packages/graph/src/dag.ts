/**
 * Primary Dependency DAG container managing vertices, edges, spatial ranges, and cycle resolution.
 */

import { DependencyNode, cellKey, keyToCoord } from "./node.js";
import { SpatialRangeIndex } from "./spatial_index.js";
import { TarjanCycleDetector, CycleResult } from "./tarjan.js";
import { DirtyPropagator, CalculationPlan, CalculationDiagnostics } from "./propagator.js";
import { CellCoord, RangeCoord } from "@trellis/core";

export interface DirectImpactWitness {
  readonly path: string[];
  /** Saturated at two: one unique shortest path, or two or more. */
  readonly shortestPaths: 1 | 2;
}

export class DependencyDAG {
  private readonly nodes: Map<string, DependencyNode> = new Map();
  private readonly spatialIndex: SpatialRangeIndex = new SpatialRangeIndex();
  private readonly cycleDetector: TarjanCycleDetector = new TarjanCycleDetector();
  private readonly propagator: DirtyPropagator = new DirtyPropagator();
  private readonly volatileKeys: Set<string> = new Set();

  /**
   * Retrieves or instantiates a DependencyNode for the given coordinate.
   */
  public getOrCreateNode(coord: CellCoord): DependencyNode {
    const key = cellKey(coord);
    let node = this.nodes.get(key);
    if (!node) {
      node = new DependencyNode(key, coord);
      this.nodes.set(key, node);
    }
    return node;
  }

  public getNode(key: string): DependencyNode | undefined {
    return this.nodes.get(key.toUpperCase());
  }

  public getAllNodes(): ReadonlyMap<string, DependencyNode> {
    return this.nodes;
  }

  /**
   * Configures precedents and range dependencies for a consumer cell node.
   */
  public setDependencies(
    cell: CellCoord,
    precedents: CellCoord[],
    ranges: RangeCoord[] = [],
    isVolatile = false
  ): void {
    const node = this.getOrCreateNode(cell);

    // 1. Remove previous incoming edges
    for (const precKey of node.precedents) {
      const precNode = this.nodes.get(precKey);
      if (precNode) {
        precNode.removeDependent(node.key);
      }
    }
    this.spatialIndex.remove(node.key);
    node.clearPrecedents();

    // 2. Add direct cell precedents
    for (const prec of precedents) {
      const precKey = cellKey(prec);
      const precNode = this.getOrCreateNode(prec);
      node.addPrecedent(precKey);
      precNode.addDependent(node.key);
    }

    // 3. Add spatial range dependencies
    for (const range of ranges) {
      node.rangeDependencies.push(range);
      this.spatialIndex.insert(node.key, range);
    }

    // 4. Volatile registration
    node.isVolatile = isVolatile;
    if (isVolatile) {
      this.volatileKeys.add(node.key);
    } else {
      this.volatileKeys.delete(node.key);
    }
  }

  /**
   * Clears incoming precedents and range dependencies for a cell while preserving its dependents.
   */
  public clearPrecedents(cell: CellCoord): void {
    const key = cellKey(cell);
    const node = this.nodes.get(key);
    if (!node) return;

    for (const precKey of node.precedents) {
      const precNode = this.nodes.get(precKey);
      if (precNode) {
        precNode.removeDependent(node.key);
      }
    }
    this.spatialIndex.remove(node.key);
    node.clearPrecedents();
    this.volatileKeys.delete(node.key);
  }

  /**
   * Removes a cell from the DAG and purges associated graph edges.
   */
  public removeCell(cell: CellCoord): void {
    const key = cellKey(cell);
    const node = this.nodes.get(key);
    if (!node) return;

    // Disconnect from precedents
    for (const precKey of node.precedents) {
      const precNode = this.nodes.get(precKey);
      if (precNode) precNode.removeDependent(node.key);
    }

    // Disconnect from dependents
    for (const depKey of node.dependents) {
      const depNode = this.nodes.get(depKey);
      if (depNode) depNode.removePrecedent(node.key);
    }

    this.spatialIndex.remove(node.key);
    this.volatileKeys.delete(node.key);
    this.nodes.delete(key);
  }

  /**
   * Calculates an incremental recalculation plan starting from mutated cells.
   */
  public planRecalculation(mutatedRoots: CellCoord[]): CalculationPlan {
    const rootKeys = mutatedRoots.map(cellKey);
    return this.propagator.computeCalculationPlan(rootKeys, this.nodes, this.spatialIndex);
  }

  /**
   * Opt-in direct-edge diagnostics distinguish true cycle members from
   * acyclic cells blocked downstream. Uses the same dirty graph as scheduling.
   */
  public planRecalculationDiagnostics(mutatedRoots: CellCoord[]): CalculationDiagnostics {
    return this.propagator.computeCalculationDiagnostics(
      mutatedRoots.map(cellKey), this.nodes, this.spatialIndex
    );
  }


  /**
   * Explain direct-cell impact with a canonical shortest vertex path.
   * Range dependencies are intentionally excluded; this is not a recomputation
   * plan. Unknown or disconnected cells have no direct witness.
   */
  public shortestDirectImpact(start: CellCoord, target: CellCoord): DirectImpactWitness | undefined {
    const source = cellKey(start);
    const destination = cellKey(target);
    if (!this.nodes.has(source) || !this.nodes.has(destination)) return undefined;

    const distance = new Map<string, number>([[source, 0]]);
    const ways = new Map<string, 1 | 2>([[source, 1]]);
    const parent = new Map<string, string>();
    const queue = [source];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const here = queue[cursor]!;
      const depth = distance.get(here)!;
      const targetDepth = distance.get(destination);
      if (targetDepth !== undefined && depth >= targetDepth) break;
      const next = [...this.nodes.get(here)!.dependents].sort();
      for (const child of next) {
        if (!this.nodes.has(child)) continue;
        const childDepth = distance.get(child);
        if (childDepth === undefined) {
          distance.set(child, depth + 1);
          ways.set(child, ways.get(here)!);
          parent.set(child, here);
          queue.push(child);
        } else if (childDepth === depth + 1) {
          ways.set(child, ways.get(child)! + ways.get(here)! >= 2 ? 2 : 1);
        }
      }
    }
    const shortestPaths = ways.get(destination);
    if (shortestPaths === undefined) return undefined;
    const path = [destination];
    while (path[path.length - 1] !== source) {
      path.push(parent.get(path[path.length - 1]!)!);
    }
    path.reverse();
    return {path, shortestPaths};
  }


  /** Read-only direct-cell reachability cover for small educational dependency
   * diagrams. This does not remove formula dependencies or affect plans, and
   * range/volatile dependencies are excluded. Cycles have no DAG cover.
   */
  public directReachabilityCover(): { retained: [string, string][]; omitted: [string, string][] } {
    const labels = [...this.nodes.keys()].sort();
    if (labels.length > 128) throw new RangeError("Direct reachability cover is limited to 128 cells");
    const adjacency = new Map(labels.map(u => [u, [...this.nodes.get(u)!.dependents].filter(v => this.nodes.has(v)).sort()]));
    const indegree = new Map(labels.map(u => [u, 0]));
    for (const vs of adjacency.values()) for (const v of vs) indegree.set(v, indegree.get(v)! + 1);
    const order = labels.filter(u => indegree.get(u) === 0);
    for (let i = 0; i < order.length; i++) {
      for (const v of adjacency.get(order[i]!)!) {
        indegree.set(v, indegree.get(v)! - 1);
        if (indegree.get(v) === 0) order.push(v);
      }
    }
    if (order.length !== labels.length) throw new Error("Direct reachability cover requires an acyclic graph");
    const closure = new Map<string, Set<string>>();
    for (const u of order.slice().reverse()) {
      const descendants = new Set<string>();
      for (const v of adjacency.get(u)!) {
        descendants.add(v);
        for (const w of closure.get(v)!) descendants.add(w);
      }
      closure.set(u, descendants);
    }
    const retained: [string, string][] = [];
    const omitted: [string, string][] = [];
    for (const u of labels) {
      const covered = new Set<string>();
      for (const v of adjacency.get(u)!) for (const w of closure.get(v)!) covered.add(w);
      for (const v of adjacency.get(u)!) (covered.has(v) ? omitted : retained).push([u, v]);
    }
    return {retained, omitted};
  }

  /**
   * Identifies all cyclic dependency paths across the graph.
   */
  public detectCycles(): CycleResult[] {
    return this.cycleDetector.detectCycles(this.nodes);
  }

  /**
   * Returns all volatile cell coordinates requiring continuous or timer-driven updates.
   */
  public getVolatileCoords(): CellCoord[] {
    return Array.from(this.volatileKeys).map(keyToCoord);
  }

  public get size(): number {
    return this.nodes.size;
  }

  public clear(): void {
    this.nodes.clear();
    this.spatialIndex.clear();
    this.volatileKeys.clear();
  }
}
