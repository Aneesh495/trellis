const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { createServer } = require("node:http");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");

const files = {
  "/": ["index.html", "text/html"],
  "/styles.css": ["styles.css", "text/css"],
  "/app.bundle.js": ["app.bundle.js", "text/javascript"],
};

test("the active tab and formula bar follow the sheet shown in Studio", async (t) => {
  const site = resolve(process.argv[2] || "_site");
  const server = createServer(async (req, res) => {
    const file = files[req.url];
    if (!file) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readFile(resolve(site, file[0]));
      res.writeHead(200, { "Content-Type": file[1] }).end(bytes);
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  t.after(() => new Promise(done => server.close(done)));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const tabs = page.locator("#sheet-tabs");
  const active = tabs.locator(".sheet-tab.active");
  const formula = page.getByRole("textbox", { name: "Cell value or formula" });
  await tabs.getByRole("button", { name: "Model", exact: true }).waitFor();

  await t.test("the initial A1 value is in the formula bar", async () => {
    assert.equal(await formula.inputValue(), "DCF Valuation Model (5-Year Forecast)");
  });
  await t.test("loading the model from another sheet selects Model", async () => {
    await tabs.getByRole("button", { name: "SalesData", exact: true }).click();
    assert.equal(await active.textContent(), "SalesData");
    await page.getByRole("button", { name: "Load Model", exact: true }).click();
    assert.equal(await active.count(), 1);
    assert.equal(await active.textContent(), "Model");
    assert.equal(await formula.inputValue(), "DCF Valuation Model (5-Year Forecast)");
  });
});
