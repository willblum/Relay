const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 860 },
    });
    page.on("pageerror", (e) => console.log(e.message));
    await page.goto("http://127.0.0.1:3000");
    await require("./smoke_login.cjs")(page);
    await page.locator(".card").first().waitFor();
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Workflow task");
    await click("Load feedback example");
    await page.getByText("Save tests", { exact: true }).click();
    assert.equal(await page.locator(".suite textarea").count(), 2);
    await page.locator("aside h3 button").click();
    await click("Run workflow");
    for (let i = 0; i < 2; i++) {
      await click("Review tests");
      const test = await page.locator("dialog pre").allTextContents();
      assert.deepEqual(test, [
        'assert "<button" in frontend and "Save" in frontend, "Add a Save button"',
        i ? "<button>Save</button>" : "<div>Save</div>",
        'import json\nassert \'"saved"\' in backend, "Return a JSON saved field"\nassert json.loads(backend)["saved"] is True, "Set saved to true"',
        '{"saved":true}',
      ]);
      await click("Run tests");
      await page
        .getByText("Review tests", { exact: true })
        .waitFor({ state: "hidden", timeout: 8000 });
    }
    await page.getByText("Completed", { exact: true }).waitFor();
    await page.locator(".tabs").getByText("Tests", { exact: true }).click();
    assert.equal(await page.locator(".logs .passed").count(), 3);
    assert.equal(await page.locator(".logs .failed").count(), 1);
    console.log(await page.locator(".logs").innerText());
  } finally {
    await browser.close();
  }
})();
