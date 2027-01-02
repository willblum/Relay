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
  let result;
  await page.route("http://127.0.0.1:8014/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/github/import") {
      const files = {
        "index.html":
          '<div id="root"></div><script type="module" src="./src/main.tsx"></script>',
        "src/main.tsx":
          'import {createRoot} from "react-dom/client"; import "./app.css"; createRoot(document.getElementById("root")!).render(<h1>Project ready</h1>)',
        "src/app.css": "h1{color: rgb(1,2,3)}",
      };
      return route.fulfill({
        json: route.request().postDataJSON().paths
          ? { files }
          : {
              ref: "abcd1234",
              items: Object.keys(files).map((path) => ({ path, size: 100 })),
            },
      });
    }
    if (path === "/runs" && route.request().method() === "POST") {
      result = {
        workflow: route.request().postDataJSON(),
        files: { "index.html": "<h1>Agent update</h1>" },
        status: "Completed",
        waiting: [],
        outputs: {},
        working: [],
        id: "demo",
        start: 1,
        end: 2,
        events: [
          {
            name: "Planner",
            at: 1,
            kind: "output",
            msg: "**Research plan**\n\n- Check details\n\n![blocked](https://example.com/test.png)",
          },
        ],
      };
      return route.fulfill({ json: result });
    }
    return route.fulfill({
      status,
      json:
        path === "/plugins"
          ? [
              {
                server: "inspector",
                tools: [
                  {
                    alias: "mcp_check",
                    name: "inspect_source",
                    description: "Inspect source",
                  },
                ],
              },
            ]
          : path === "/runs" && result
            ? [result]
            : path === "/providers"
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
    const grip = page.getByRole("separator", { name: "Resize console" });
    const before = await grip.boundingBox();
    await page.mouse.move(before.x + 100, before.y + 7);
    await page.mouse.down();
    await page.mouse.move(before.x + 100, before.y - 145, { steps: 8 });
    await page.mouse.up();
    const after = await grip.boundingBox();
    assert(after.y < before.y - 120);
    await title("Maximize console");
    assert((await grip.boundingBox()).y < 80);
    await title("Restore console");
    assert.equal((await grip.boundingBox()).y, after.y);
    await title("Collapse console");
    await click("Output");
    assert.equal((await grip.boundingBox()).y, after.y);
    await page.reload();
    await wait("Run workflow");
    assert.equal((await grip.boundingBox()).y, after.y);
    await title("Workflow");
    await page.getByText("Schedules & triggers").click();
    await page.locator(".automation .choice").click();
    await page.getByRole("option", { name: "Daily at a time" }).click();
    await page.locator("input[type=time]").fill("14:30");
    await click("Publish trigger");
    await page.getByText("Models for all agents").click();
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
    await click("Load coding lab");
    await title("Plugins");
    await click("inspect_source");
    assert.equal(
      await page
        .getByRole("button", { name: "inspect_source" })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.locator("aside .choice").first().click();
    await page.getByRole("option", { name: "Backend developer" }).click();
    assert.equal(
      await page
        .getByRole("button", { name: "inspect_source" })
        .getAttribute("aria-pressed"),
      "false",
    );
    await title("Close panel");
    await click("Files");
    await title("New file");
    await page.getByLabel("New file path").fill("backend/demo.py");
    await click("Create file");
    await page.locator(".monaco-editor").first().waitFor({ timeout: 25000 });
    await page.locator(".monaco-editor .view-lines").first().click();
    await page.keyboard.insertText("print(1)");
    await page
      .locator(".view-line")
      .filter({ hasText: "print" })
      .first()
      .waitFor();
    await title("Import from GitHub");
    await page
      .getByPlaceholder("owner/repository or GitHub URL")
      .fill("example/test");
    await click("Browse files");
    await page.locator(".repoList input").first().waitFor();
    for (const box of await page.locator(".repoList input").all())
      await box.check();
    await click("Import selected");
    await title("Code studio");
    await title("Split");
    const frame = page.frameLocator('iframe[title="Live preview"]');
    await frame.getByText("Project ready").waitFor({ timeout: 35000 });
    assert.equal(
      await frame.locator("h1").evaluate((el) => getComputedStyle(el).color),
      "rgb(1, 2, 3)",
    );
    await click("Run workflow");
    await frame.getByText("Agent update").waitFor();
    assert.equal(result.workflow.files["backend/demo.py"], "print(1)");
    await title("Restore console");
    await click("Activity");
    await title("Workflow");
    await click("Load routing example");
    await wait("Contains urgent?");
    await click("Run workflow");
    await wait("Completed");
    await click("Output");
    assert.equal(
      await page.locator(".prose strong").innerText(),
      "Research plan",
    );
    assert.equal(await page.locator(".prose li").innerText(), "Check details");
    assert.equal(await page.locator(".prose img").count(), 0);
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
    await title("Maximize console");
    await title("Restore console");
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
