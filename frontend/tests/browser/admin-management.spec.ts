import { expect, test } from "@playwright/test";

test("administrators can review users and confirm role changes", async ({ page }) => {
  let role = "user";
  const records = () => [
    {
      id: 1,
      discord_id: "1",
      discord_username: "admin",
      authorization_role: "admin",
      created_at: "2026-01-01",
      updated_at: "2026-01-01",
    },
    {
      id: 2,
      discord_id: "2",
      discord_username: "friend",
      authorization_role: role,
      created_at: "2026-01-01",
      updated_at: "2026-01-01",
    },
  ];
  await page.route("**/v1/admin/users**", async (route) => {
    if (route.request().method() === "PATCH") {
      role = route.request().postDataJSON().role;
      return route.fulfill({ json: records()[1] });
    }
    return route.fulfill({ json: records() });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();
  await expect(page.getByLabel("Role for admin")).toBeDisabled();
  await page.getByLabel("Role for friend").selectOption("moderator");
  await page.getByRole("button", { name: "Apply role" }).last().click();
  await expect(page.getByRole("status")).toHaveText("Role updated.");
  await expect(page.getByLabel("Role for friend")).toHaveValue("moderator");
});

test("non-admin users receive a clear access error", async ({ page }) => {
  await page.route("**/v1/admin/users**", (route) => route.fulfill({ status: 403, json: { message: "Forbidden" } }));
  await page.goto("/admin");
  await expect(page.getByText("Admin access is required.", { exact: true })).toBeVisible();
});
