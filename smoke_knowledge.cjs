const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => console.error(e.message));
    await p.goto("http://127.0.0.1:3000");
    await require("./smoke_login.cjs")(p);
    await p.getByText("Workflow task", { exact: true }).click();
    await p
      .locator("aside textarea")
      .fill(
        "How many days of volunteer leave do employees receive at Fernbank?",
      );
    await p.getByText("Models for all agents").click();
    await p.locator(".models:not(.automation) .choice").first().click();
    await p.getByRole("option", { name: "Simulation" }).click();
    await p.getByText("Apply to all agents").click();
    await p.locator("aside h3 button").click();
    await p.getByText("Planner", { exact: true }).click();
    await p.locator(".models:not(.automation) .choice").first().click();
    await p.getByRole("option", { name: "Ollama" }).click();
    await p.locator('input[aria-label="Model ID"]').fill("llama3.2:3b");
    await p
      .locator("aside textarea")
      .fill("Answer the question using the document. Cite the source.");
    await p.locator("aside h3 button").click();
    const open = (name) => p.getByTitle(name, { exact: true }).click();
    await open("Tool library");
    const github = p.locator(".library section").filter({ hasText: "GitHub" });
    const toggle = github.getByRole("button", { name: "Planner" });
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await toggle.click();
    await open("Documents");
    await p.locator("input[type=file]").setInputFiles({
      name: "Handbook.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Fernbank employees receive exactly 17 days of paid volunteer leave per year.",
      ),
    });
    await p
      .locator(".library section")
      .getByRole("button", { name: "Planner" })
      .click({ timeout: 45000 });
    await p.locator("aside h3 button").click();
    await p.getByText("Run workflow").click();
    await p.getByText("Completed", { exact: true }).waitFor({ timeout: 90000 });
    const logs = await p.locator(".logs").innerText();
    console.log(logs.slice(0, 350));
    assert.match(logs, /17/);
    assert.match(logs, /Document sources: Handbook.txt/);
    await open("Documents");
    p.once("dialog", (d) => d.accept());
    await open("Delete document");
    await p.getByText(/No files yet/).waitFor();
  } finally {
    await b.close();
  }
})();
