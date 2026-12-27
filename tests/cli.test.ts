import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawnSync } from "node:child_process";
import { describe, it, assert, assertEqual, assertThrows } from "./framework.js";
import {
  runEvalCommand,
  runConvertCommand,
  runAuditCommand,
  runBenchCommand,
  TrellisREPL
} from "@trellis/cli";
import { TrellisEngine } from "@trellis/engine";

describe("TrellisCLI: Eval Command", () => {
  it("should evaluate inline formula expressions", () => {
    const res = runEvalCommand({ formula: "=10 * 5 + 2" });
    assertEqual(res.value, 52);
    assertEqual(res.formattedOutput, "52");
  });

  it("should output JSON when requested", () => {
    const res = runEvalCommand({ formula: "=SUM(10, 20)", json: true });
    assertEqual(res.value, 30);
    const parsed = JSON.parse(res.formattedOutput);
    assertEqual(parsed.result, 30);
  });
});

describe("TrellisCLI: Convert Command", () => {

  it("rejects an unterminated quoted field and preserves the existing output", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-truncated-csv-"));
    try {
      const outputPath = path.join(tmp, "workbook.json");
      for (const [extension, delimiter] of [["csv", ","], ["tsv", "\t"]]) {
        const inputPath = path.join(tmp, `broken.${extension}`);
        fs.writeFileSync(inputPath, `Heading${delimiter}Value\nfirst${delimiter}"incomplete\nsecond line`);
        fs.writeFileSync(outputPath, "previous output");
        assertThrows(
          () => runConvertCommand({ inputPath, outputPath }),
          "Unterminated quoted field",
        );
        assertEqual(fs.readFileSync(outputPath, "utf8"), "previous output");
      }
      const inputPath = path.join(tmp, "valid.csv");
      fs.writeFileSync(inputPath, 'Heading,Value\nfirst,"complete\nsecond line"');
      assertEqual(runConvertCommand({ inputPath, outputPath }).success, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("should convert seamlessly between CSV, JSON, and Trellis binary formats", () => {
    const tmpDir = path.join(process.cwd(), "tmp_test_convert");
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir);

    const csvPath = path.join(tmpDir, "data.csv");
    const jsonPath = path.join(tmpDir, "data.json");
    const trellisPath = path.join(tmpDir, "data.trellis");

    try {
      fs.writeFileSync(csvPath, "SKU,Price,Qty\nA100,10.5,5\nB200,25.0,2\n");

      // 1. CSV -> JSON
      const res1 = runConvertCommand({ inputPath: csvPath, outputPath: jsonPath });
      assertEqual(res1.success, true);
      assert(fs.existsSync(jsonPath), "JSON file must exist");

      // 2. JSON -> Trellis
      const res2 = runConvertCommand({ inputPath: jsonPath, outputPath: trellisPath });
      assertEqual(res2.success, true);
      assert(fs.existsSync(trellisPath), "Trellis binary file must exist");

      // 3. Verify Trellis binary contains data
      const bytes = fs.readFileSync(trellisPath);
      assert(bytes.length > 20, "Trellis binary must not be empty");
    } finally {
      // Clean up temporary files
      if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
      if (fs.existsSync(jsonPath)) fs.unlinkSync(jsonPath);
      if (fs.existsSync(trellisPath)) fs.unlinkSync(trellisPath);
      if (fs.existsSync(tmpDir)) fs.rmdirSync(tmpDir);
    }
  });
});

describe("TrellisCLI: Audit Command", () => {
  it("counts separate fields in a tab-separated workbook", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trellis-tsv-audit-"));
    try {
      const file = path.join(tmp, "Book.TSV");
      fs.writeFileSync(file, "Name\tQuantity\nPencils\t3\n");
      const result = spawnSync(
        process.execPath, ["--import", "tsx", "packages/cli/src/bin.ts", "audit", file],
        { encoding: "utf8", timeout: 10000 }
      );
      assertEqual(result.status, 0);
      assert(/Total Cells:\s+4/.test(result.stdout), result.stdout);
    } finally {
      fs.rmSync(tmp, { force: true, recursive: true });
    }
  });

  it("should pass clean models and detect circular dependencies", () => {
    const engineClean = new TrellisEngine();
    engineClean.setCell("Sheet1", "A1", "10");
    engineClean.setCell("Sheet1", "B1", "=A1 * 2");

    const reportClean = runAuditCommand(engineClean);
    assertEqual(reportClean.cycleCount, 0);
    assert(reportClean.formattedSummary.includes("PASS"), "Clean model must report PASS");

    // Circular dependency
    const engineCyclic = new TrellisEngine();
    engineCyclic.setCell("Sheet1", "A1", "=B1 + 1");
    engineCyclic.setCell("Sheet1", "B1", "=A1 + 1");

    const reportCyclic = runAuditCommand(engineCyclic);
    assertEqual(reportCyclic.cycleCount, 1);
    assert(reportCyclic.formattedSummary.includes("CIRCULAR DEPENDENCIES"), "Must report cycles");
  });
});

describe("TrellisCLI: Bench Command", () => {
  it("should execute microbenchmarks and report ops per second", () => {
    const report = runBenchCommand(500);
    assert(report.results.length >= 3, "Should report at least 3 benchmark suites");
    for (const r of report.results) {
      assert(r.opsPerSec > 0, "Ops per sec must be positive");
    }
  });
});

describe("TrellisCLI: Interactive REPL Evaluation", () => {
  it("should evaluate expressions and cell assignments in REPL mode", () => {
    const repl = new TrellisREPL();
    const evalOut = repl.handleEvaluation("=100 + 25");
    assert(evalOut.includes("125"), "Must evaluate formula to 125");

    const assignOut = repl.handleEvaluation("A1 = 50");
    assert(assignOut.includes("A1"), "Must format cell assignment");
  });
});

describe("TrellisCLI: Exact polynomial study", () => {
  function run(...args: string[]) {
    return spawnSync(process.execPath, ["--import", "tsx", "packages/cli/src/bin.ts", "polynomial", ...args],
      { encoding: "utf8", timeout: 10000 });
  }
  it("prints exact normalization and comparison as JSON with no numeric rounding", () => {
    const norm = run("normalize", "=9007199254740993*X");
    assertEqual(norm.status, 0);
    assertEqual(norm.stdout.trim(), '[{"x":1,"y":0,"coefficient":"9007199254740993"}]');
    const equal = run("compare", "=(X+Y)^2", "=X^2+2*X*Y+Y^2");
    assertEqual(equal.status, 0);
    assertEqual(JSON.parse(equal.stdout).equivalent, true);
    const diff = run("compare", "=9007199254740993*X", "=9007199254740992*X");
    assertEqual(diff.status, 0);
    assertEqual(JSON.parse(diff.stdout).witness.left, "9007199254740993");
    assertEqual(JSON.parse(diff.stdout).witness.right, "9007199254740992");
  });
  it("rejects malformed requests and unsupported formulas without partial stdout", () => {
    for (const args of [["normalize", "=A1"], ["normalize"], ["compare", "=X"], ["compare", "=X", "=Y", "extra"], ["unknown"]]) {
      const result = run(...args);
      assertEqual(result.status, 1);
      assertEqual(result.stdout, "");
      assert(result.stderr.includes("Polynomial analysis failed"));
    }
  });
});
