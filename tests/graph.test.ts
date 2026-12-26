import { describe, it, assert, assertEqual, assertDeepEqual } from "./framework.js";
import {
  DependencyDAG,
  SpatialRangeIndex,
  TarjanCycleDetector,
  DependencyNode
} from "../packages/graph/src/index.js";
import { parseCellRef, parseRangeRef } from "@trellis/core";

describe("Graph: Spatial Range Indexer", () => {
  it("indexes ranges and queries overlapping cells rapidly", () => {
    const idx = new SpatialRangeIndex();
    const range1 = parseRangeRef("A1:C10");
    const range2 = parseRangeRef("B5:E20");

    idx.insert("SUM_CELL_1", range1);
    idx.insert("SUM_CELL_2", range2);

    // B8 is inside both A1:C10 and B5:E20
    const b8Match = idx.queryCell(parseCellRef("B8"));
    assert(b8Match.has("SUM_CELL_1"));
    assert(b8Match.has("SUM_CELL_2"));

    // A2 is inside range1 but not range2
    const a2Match = idx.queryCell(parseCellRef("A2"));
    assert(a2Match.has("SUM_CELL_1"));
    assert(!a2Match.has("SUM_CELL_2"));

    // Z100 is outside both
    const z100Match = idx.queryCell(parseCellRef("Z100"));
    assertEqual(z100Match.size, 0);

    // Remove range1
    idx.remove("SUM_CELL_1");
    const b8After = idx.queryCell(parseCellRef("B8"));
    assert(!b8After.has("SUM_CELL_1"));
    assert(b8After.has("SUM_CELL_2"));
  });
});

describe("Graph: Tarjan SCC Cycle Detection", () => {
  it("detects direct 2-node circular dependencies", () => {
    const nodes = new Map<string, DependencyNode>();
    const a1 = new DependencyNode("A1", parseCellRef("A1"));
    const b1 = new DependencyNode("B1", parseCellRef("B1"));

    // A1 depends on B1, B1 depends on A1 (edges: precedent -> dependent)
    a1.addDependent("B1");
    b1.addDependent("A1");

    nodes.set("A1", a1);
    nodes.set("B1", b1);

    const detector = new TarjanCycleDetector();
    const cycles = detector.detectCycles(nodes);

    assertEqual(cycles.length, 1);
    assert(cycles[0]!.componentKeys.includes("A1"));
    assert(cycles[0]!.componentKeys.includes("B1"));
  });

  it("detects multi-node circular dependency loops", () => {
    const nodes = new Map<string, DependencyNode>();
    const nA = new DependencyNode("A1", parseCellRef("A1"));
    const nB = new DependencyNode("B1", parseCellRef("B1"));
    const nC = new DependencyNode("C1", parseCellRef("C1"));

    // A1 -> B1 -> C1 -> A1
    nA.addDependent("B1");
    nB.addDependent("C1");
    nC.addDependent("A1");

    nodes.set("A1", nA);
    nodes.set("B1", nB);
    nodes.set("C1", nC);

    const detector = new TarjanCycleDetector();
    const cycles = detector.detectCycles(nodes);

    assertEqual(cycles.length, 1);
    assertEqual(cycles[0]!.componentKeys.length, 3);
  });

  it("returns no cycles for valid directed acyclic graph", () => {
    const nodes = new Map<string, DependencyNode>();
    const a1 = new DependencyNode("A1", parseCellRef("A1"));
    const b1 = new DependencyNode("B1", parseCellRef("B1"));
    const c1 = new DependencyNode("C1", parseCellRef("C1"));

    // A1 -> B1, A1 -> C1, B1 -> C1
    a1.addDependent("B1");
    a1.addDependent("C1");
    b1.addDependent("C1");

    nodes.set("A1", a1);
    nodes.set("B1", b1);
    nodes.set("C1", c1);

    const detector = new TarjanCycleDetector();
    const cycles = detector.detectCycles(nodes);
    assertEqual(cycles.length, 0);
  });
});

describe("Graph: DependencyDAG and Incremental Wave Propagation", () => {
  it("computes topological calculation waves ensuring precedents evaluate first", () => {
    const dag = new DependencyDAG();

    const a1 = parseCellRef("A1");
    const b1 = parseCellRef("B1");
    const c1 = parseCellRef("C1");
    const d1 = parseCellRef("D1");

    // B1 depends on A1
    dag.setDependencies(b1, [a1]);
    // C1 depends on B1
    dag.setDependencies(c1, [b1]);
    // D1 depends on A1 and C1
    dag.setDependencies(d1, [a1, c1]);

    // Mutate A1
    const plan = dag.planRecalculation([a1]);

    // All downstream nodes should be dirty
    assert(plan.dirtyKeys.has("A1"));
    assert(plan.dirtyKeys.has("B1"));
    assert(plan.dirtyKeys.has("C1"));
    assert(plan.dirtyKeys.has("D1"));

    // Wave 0 should be A1
    assertDeepEqual(plan.waves[0], ["A1"]);
    // B1 must appear before C1, and C1 must appear before D1
    const order = plan.orderedKeys;
    const idxA = order.indexOf("A1");
    const idxB = order.indexOf("B1");
    const idxC = order.indexOf("C1");
    const idxD = order.indexOf("D1");

    assert(idxA < idxB, "A1 must be evaluated before B1");
    assert(idxB < idxC, "B1 must be evaluated before C1");
    assert(idxC < idxD, "C1 must be evaluated before D1");
  });

  it("triggers recalculation when cell inside a range dependency is modified", () => {
    const dag = new DependencyDAG();

    const sumCell = parseCellRef("D1");
    const range = parseRangeRef("A1:A10");

    // D1 formula is =SUM(A1:A10)
    dag.setDependencies(sumCell, [], [range]);

    // Mutating A5 should trigger recalculation of D1
    const a5 = parseCellRef("A5");
    const plan = dag.planRecalculation([a5]);

    assert(plan.dirtyKeys.has("A5"));
    assert(plan.dirtyKeys.has("D1"));
  });
});


describe("Graph: cycle residue diagnostics", () => {
  it("separates the cycle core from blocked downstream cells", () => {
    const dag = new DependencyDAG();
    const [a, b, c, d] = ["A1", "B1", "C1", "D1"].map(name => parseCellRef(name));
    dag.setDependencies(a!, [b!]);
    dag.setDependencies(b!, [a!]);
    dag.setDependencies(c!, [b!]);
    dag.setDependencies(d!, [c!]);
    const result = dag.planRecalculationDiagnostics([a!]);
    assertDeepEqual(result.cycleMemberKeys, ["A1", "B1"]);
    assertDeepEqual(result.blockedByCycleKeys, ["C1", "D1"]);
    assertDeepEqual(result.unreachedCyclicKeys.slice().sort(), ["A1", "B1", "C1", "D1"]);
    assertDeepEqual(result.orderedKeys, []);
  });

  it("matches a reachability oracle on all 512 three-vertex direct graphs", () => {
    const names = ["A1", "B1", "C1"];
    const coords = names.map(name => parseCellRef(name));
    for (let mask = 0; mask < 512; mask++) {
      const dag = new DependencyDAG();
      const reach = Array.from({ length: 3 }, () => [false, false, false]);
      for (let to = 0; to < 3; to++) {
        const predecessors = [];
        for (let from = 0; from < 3; from++) {
          if (mask & (1 << (from * 3 + to))) {
            predecessors.push(coords[from]!);
            reach[from]![to] = true;
          }
        }
        dag.setDependencies(coords[to]!, predecessors);
      }
      for (let via = 0; via < 3; via++)
        for (let from = 0; from < 3; from++)
          for (let to = 0; to < 3; to++)
            reach[from]![to] = reach[from]![to]! || (reach[from]![via]! && reach[via]![to]!);
      const cycles = names.filter((_, i) => reach[i]![i]);
      const blocked = names.filter((_, i) => !reach[i]![i] &&
        names.some((_, j) => reach[j]![j] && reach[j]![i]));
      const result = dag.planRecalculationDiagnostics(coords);
      assertDeepEqual(result.cycleMemberKeys, cycles);
      assertDeepEqual(result.blockedByCycleKeys, blocked);
      assertDeepEqual(result.unreachedCyclicKeys.slice().sort(), [...cycles, ...blocked].sort());
    }
  });
});

describe("Graph: direct shortest impact witnesses", () => {
  it("distinguishes two shortest explanations from a direct dependency", () => {
    const dag = new DependencyDAG();
    const [a, b, c, d, e] = ["A1", "B1", "C1", "D1", "E1"].map(parseCellRef);
    dag.setDependencies(c!, [a!]);
    dag.setDependencies(b!, [a!, a!]);
    dag.setDependencies(d!, [c!, b!]);
    dag.setDependencies(e!, [], [parseRangeRef("A1:A2")]);
    assertDeepEqual(dag.shortestDirectImpact(a!, d!), {path:["A1","B1","D1"], shortestPaths:2});
    assertDeepEqual(dag.shortestDirectImpact(a!, b!), {path:["A1","B1"], shortestPaths:1});
    assertDeepEqual(dag.shortestDirectImpact(a!, a!), {path:["A1"], shortestPaths:1});
    assertEqual(dag.shortestDirectImpact(a!, e!), undefined);
    assertEqual(dag.shortestDirectImpact(a!, parseCellRef("Z1")), undefined);
    dag.setDependencies(d!, [a!, b!, c!]);
    assertDeepEqual(dag.shortestDirectImpact(a!, d!), {path:["A1","D1"], shortestPaths:1});
  });

  it("matches exhaustive shortest simple paths on 4096 four-cell directed graphs", () => {
    const labels = ["A1","B1","C1","D1"];
    const coords = labels.map(parseCellRef);
    const edges = labels.flatMap((a,i)=>labels.flatMap((b,j)=>i===j?[]:[[a,b] as const]));
    for (let mask=0; mask<(1<<edges.length); mask++) {
      const dag = new DependencyDAG();
      const outgoing = new Map(labels.map(label=>[label,[] as string[]]));
      const incoming = new Map(labels.map(label=>[label,[] as string[]]));
      for (let k=0; k<edges.length; k++) {
        if (!(mask & (1<<k))) continue;
        const [a,b] = edges[k]!;
        outgoing.get(a)!.push(b);
        incoming.get(b)!.push(a);
      }
      for (const label of labels) dag.setDependencies(parseCellRef(label), incoming.get(label)!.map(parseCellRef));
      for (let i=0; i<labels.length; i++) for (let j=0; j<labels.length; j++) {
        const source = labels[i]!, target = labels[j]!;
        const paths: string[][] = [];
        const visit = (path: string[]) => {
          const last = path[path.length-1]!;
          if (last === target) {paths.push(path); return;}
          for (const next of outgoing.get(last)!) if (!path.includes(next)) visit([...path,next]);
        };
        visit([source]);
        const got = dag.shortestDirectImpact(coords[i]!, coords[j]!);
        if (paths.length === 0) assertEqual(got, undefined);
        else {
          const distance = Math.min(...paths.map(path=>path.length));
          const tied = paths.filter(path=>path.length===distance).sort((a,b)=>a.join().localeCompare(b.join()));
          assertDeepEqual(got,{path:tied[0],shortestPaths:Math.min(2,tied.length)});
        }
      }
    }
  });
});

describe("Graph: read-only direct reachability cover", () => {
  it("distinguishes a long alternate path and preserves direct edges", () => {
    const dag = new DependencyDAG();
    const [a,b,c,d] = ["A1","B1","C1","D1"].map(parseCellRef);
    dag.setDependencies(a!, []);
    dag.setDependencies(b!, [a!]);
    dag.setDependencies(c!, [b!]);
    dag.setDependencies(d!, [a!,c!]);
    const before = dag.shortestDirectImpact(a!,d!);
    assertDeepEqual(dag.directReachabilityCover(), {
      retained: [["A1","B1"],["B1","C1"],["C1","D1"]],
      omitted: [["A1","D1"]]
    });
    assertDeepEqual(dag.shortestDirectImpact(a!,d!),before);
    dag.setDependencies(a!, [d!]);
    let rejected = false;
    try { dag.directReachabilityCover(); } catch { rejected = true; }
    assert(rejected,"cycles cannot have a DAG cover");
  });

  it("matches independent edge-deletion traversal on 1024 five-cell forward DAGs", () => {
    const labels = ["A1","B1","C1","D1","E1"];
    const edges = labels.flatMap((u,i) => labels.slice(i+1).map(v => [u,v] as [string,string]));
    for (let mask=0; mask<(1<<edges.length); mask++) {
      const graph = edges.filter((_,i)=>Boolean(mask & (1<<i)));
      const dag = new DependencyDAG();
      for (const u of labels.slice().reverse()) dag.setDependencies(parseCellRef(u),
        graph.filter(([,v])=>v===u).map(([v])=>parseCellRef(v)));
      const got = dag.directReachabilityCover();
      const canReach = (edges: [string,string][], from: string, to: string) => {
        const queue = [from], seen = new Set([from]);
        for (let i=0;i<queue.length;i++) for (const [a,b] of edges) {
          if (a!==queue[i] || seen.has(b)) continue;
          if (b===to) return true;
          seen.add(b); queue.push(b);
        }
        return false;
      };
      const expected = graph.filter(([a,b],i)=>!canReach(graph.filter((_,j)=>i!==j),a,b));
      assertDeepEqual(got.retained,expected);
      for (const [a,b] of got.omitted) assert(canReach(got.retained,a,b), "omitted route preserved");
    }
  });
});
