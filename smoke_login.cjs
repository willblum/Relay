module.exports = async function login(page) {
  const email = process.env.RELAY_TEST_EMAIL,
    password = process.env.RELAY_TEST_PASSWORD;
  if (!email || !password)
    throw Error(
      "Set RELAY_TEST_EMAIL and RELAY_TEST_PASSWORD for a dedicated test user",
    );
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".card").first().waitFor();
  await page.getByText("Workflow task", { exact: true }).click();
  await page.getByRole("button", { name: "Load example", exact: true }).click();
  await page.getByText("Saved to Supabase", { exact: true }).waitFor();
};
