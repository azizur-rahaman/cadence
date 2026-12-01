import { expect, test, type Page } from "@playwright/test";

const API_URL = process.env.E2E_API_URL || "http://localhost:8000";
const DEMO_PASSWORD = process.env.SEED_DEFAULT_PASSWORD || "CadenceDemo!2026";

async function loginApi(email: string): Promise<string> {
  const res = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: DEMO_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: ${res.status}`);
  const body = (await res.json()) as { data: { access_token: string } };
  return body.data.access_token;
}

async function ensureNoActiveMeeting(teamId: string): Promise<void> {
  const adminToken = await loginApi("avery@acme.test");
  const activeRes = await fetch(`${API_URL}/api/v1/teams/${teamId}/meetings/active`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (!activeRes.ok) return;
  const body = (await activeRes.json()) as {
    data: { meeting: { id: string; facilitator_id: string } | null };
  };
  const active = body.data.meeting;
  if (!active) return;

  const userEmails: Record<string, string> = {
    u1: "avery@acme.test",
    u2: "blake@acme.test",
    u3: "casey@acme.test",
    u4: "dana@acme.test",
  };
  const facToken = await loginApi(userEmails[active.facilitator_id] ?? "avery@acme.test");
  await fetch(`${API_URL}/api/v1/meetings/${active.id}/end`, {
    method: "POST",
    headers: { Authorization: `Bearer ${facToken}` },
  });
}

async function signInViaUi(page: Page, email: string, password = DEMO_PASSWORD): Promise<void> {
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /^Sign in$/i }).click();
}

test.describe("Auth Protection & Two-Browser Live Level 10 Meeting Sync", () => {
  test.beforeEach(async () => {
    await ensureNoActiveMeeting("team_lead");
  });

  test("unauthenticated visitors redirect to /login and preserve deep-link target", async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await page.goto("/");
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole("heading", { name: /Sign in to Cadence/i })).toBeVisible();

      await signInViaUi(page, "blake@acme.test");
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByText(/Signed in as Blake Brooks/i)).toBeVisible();

      // Open Account menu -> Sign out -> redirects back to /login and blocks / again
      await page.getByRole("button", { name: "Account menu" }).click();
      await page.getByRole("menuitem", { name: /Sign out/i }).click();
      await expect(page).toHaveURL(/\/login/);

      await page.goto("/");
      await expect(page).toHaveURL(/\/login/);
    } finally {
      await ctx.close();
    }
  });

  test("facilitator and attendee sign in, sync sections, reload via refresh token, rate, and view summary", async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    try {
      // Browser 1 signs in as Blake Brooks (u2, Facilitator)
      await page1.goto("/");
      await expect(page1).toHaveURL(/\/login/);
      await signInViaUi(page1, "blake@acme.test");
      await expect(page1.getByText(/Signed in as Blake Brooks/i)).toBeVisible();

      // Browser 1 starts the Level 10 Meeting
      await page1.getByRole("button", { name: /Start Level 10/i }).click();
      await expect(page1).toHaveURL(/\/meetings\/mt_/);
      const meetingUrl = page1.url();
      await expect(page1.getByTestId("meeting-timer")).toBeVisible();

      // Browser 2 visits meeting link directly -> redirected to /login?next=... -> signs in -> lands in meeting
      await page2.goto(meetingUrl);
      await expect(page2).toHaveURL(/\/login\?next=/);
      await signInViaUi(page2, "casey@acme.test");
      await expect(page2).toHaveURL(meetingUrl);
      await expect(page2.getByTestId("meeting-timer")).toBeVisible();

      // Both browsers see both attendees (Blake Brooks & Casey Cho)
      await expect(page1.getByText(/Attendees \(2\)/)).toBeVisible();
      await expect(page2.getByText(/Attendees \(2\)/)).toBeVisible();

      // Browser 1 advances Scorecard -> IDS; Browser 2 syncs automatically via WS
      await page1.getByRole("button", { name: /Next: IDS/i }).click();
      await expect(page1.getByRole("heading", { name: /Issues \(IDS\)/i })).toBeVisible();
      await expect(page2.getByRole("heading", { name: /Issues \(IDS\)/i })).toBeVisible();

      // Browser 2 reloads mid-meeting -> silently rotates HttpOnly refresh token into memory & recovers IDS
      await page2.reload();
      await expect(page2.getByRole("heading", { name: /Issues \(IDS\)/i })).toBeVisible();

      // Browser 1 advances IDS -> Conclude; Browser 2 syncs
      await page1.getByRole("button", { name: /Next: Conclude/i }).click();
      await expect(page1.getByRole("heading", { name: /Rate This Meeting/i })).toBeVisible();
      await expect(page2.getByRole("heading", { name: /Rate This Meeting/i })).toBeVisible();

      // Both participants rate: Blake = 8, Casey = 9 -> Average = 8.5
      await page1.getByRole("button", { name: "Rate meeting 8 out of 10" }).click();
      await page2.getByRole("button", { name: "Rate meeting 9 out of 10" }).click();
      await expect(page1.getByText(/Average:\s*8\.5/)).toBeVisible();
      await expect(page2.getByText(/Average:\s*8\.5/)).toBeVisible();

      // Facilitator ends the meeting -> both browsers show immutable summary with 8.5 / 10
      await page1.getByRole("button", { name: /End Meeting/i }).click();
      await expect(page1.getByTestId("meeting-summary")).toBeVisible();
      await expect(page2.getByTestId("meeting-summary")).toBeVisible();
      await expect(page2.getByText("8.5 / 10")).toBeVisible();
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });
});
