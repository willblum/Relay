// Exercise the studio without an account or live workspace writes.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let status = 200;
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: {
        access_token: "mock",
        refresh_token: "mock",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: "fixture", email: "test@example.com" },
      },
    }),
  );
  await page.route("http://127.0.0.1:8014/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      status,
      json:
        path === "/providers"
          ? { configured: {}, local: [] }
          : path.startsWith("/knowledge")
            ? [{ name: "Sample.pdf", id: "1", count: 2 }]
            : [],
    });
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const title = (name) => page.getByTitle(name, { exact: true }).click();
  const wait = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  try {
    const base = "http://127.0.0.1:3000";
    await page.goto(base + "/missing-page");
    await wait("Page not found");
    await page.getByRole("link", { name: "Return to Relay" }).click();
    await page.fill("[name=email]", "test@example.com");
    await page.fill("[name=password]", "mock-password");
    await click("Sign in");
    await title("Workflow");
    await page.locator(".automation .choice").click();
    await page.getByRole("option", { name: "Daily at a time" }).click();
    await page.locator("input[type=time]").fill("14:30");
    await click("Publish trigger");
    const provider = page.locator(".models:not(.automation) .choice").first();
    await provider.click();
    await page.keyboard.press("ArrowDown");
    await page
      .locator(".choiceItem:focus")
      .filter({ hasText: "OpenAI" })
      .waitFor();
    await page.keyboard.press("Enter");
    await page.getByText(/Set OPENAI_API_KEY/).waitFor();
    await provider.click();
    await page.getByRole("option", { name: "Simulation" }).click();
    await click("Apply to all agents");
    await title("Close panel");
    await title("Agents");
    await click("Transform");
    await page.locator("aside textarea").fill("Result {{input}}");
    await title("Close panel");
    await title("Workflow");
    await click("Load routing example");
    await wait("Contains urgent?");
    await title("Tool library");
    await wait("GitHub");
    await title("Close panel");
    await title("Account");
    await wait("Signed in as");
    await page.keyboard.press("Escape");
    await title("Documents");
    await title("Delete document");
    await click("Cancel");
    await page
      .locator("section strong")
      .filter({ hasText: "Sample.pdf" })
      .waitFor();
    await title("Close panel");
    await page.setViewportSize({ width: 390, height: 844 });
    await title("Add Tests node");
    await page.locator("aside .choice").first().click();
    await page.getByRole("option", { name: "4", exact: true }).click();
    assert.equal(await page.locator("aside .choice").first().innerText(), "4");
    await title("Close panel");
    for (const code of [503, 403, 401]) {
      status = code;
      await page.reload();
      await wait(String(code));
      if (code === 403) {
        status = 200;
        await click("Try again");
        await wait("Run workflow");
      }
    }
    await click("Sign in again");
    await wait("Welcome back");
    assert.deepEqual(errors, []);
    console.log("UI checks passed");
  } catch (e) {
    console.log((await page.innerText("body")).slice(-600), errors);
    throw e;
  } finally {
    await browser.close();
  }
})();
