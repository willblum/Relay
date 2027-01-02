const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 820 } });
    p.on("pageerror", (e) => console.log(e.message.slice(0, 160)));
    await p.goto("http://127.0.0.1:3000");
    await require("./smoke_login.cjs")(p);
    await p.waitForTimeout(2200);
    console.log((await p.innerText("body")).slice(0, 400));
    await p.screenshot({ path: "check.png" });
    if (process.argv[2]) {
      await p.getByText("Planner", { exact: true }).first().click();
      await p.getByText("Memory and permissions").click();
      await p.getByRole("checkbox").last().check();
      await p.locator("aside h3 button").click();
      await p.getByText("Workflow task", { exact: true }).first().click();
      await p.getByText("Models for all agents").click();
      await p.locator(".models:not(.automation) .choice").first().click();
      await p.getByRole("option", { name: "Simulation" }).click();
      await p.getByText("Apply to all agents").click();
      await p.locator("aside h3 button").click();
      await p.getByText("Run workflow").click();
      await p.getByText("Approve Planner").click({ timeout: 6000 });
      await p
        .getByText("Completed", { exact: true })
        .waitFor({ timeout: 12000 });
      console.log("run passed");
    }
  } finally {
    await b.close();
  }
})();
