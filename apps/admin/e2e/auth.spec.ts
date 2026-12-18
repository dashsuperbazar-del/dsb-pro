import { test, expect } from '@playwright/test';

function uniqueEmail() {
  return `test-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

const TEST_PASSWORD = 'TestOnly-2026!pw';

async function fillSignup(
  page: import('@playwright/test').Page,
  email: string,
  password = TEST_PASSWORD,
) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
}

test('signup, sign out, then login with the same credentials', async ({ page }) => {
  const email = uniqueEmail();

  await page.goto('/signup');
  await fillSignup(page, email);
  await page.getByRole('button', { name: 'Sign up' }).click();
  // CI saw this step time out twice (18 Dec) with no clue why: wait longer for the first
  // signup of the run, and fail with the on-screen message if signup reported one.
  const welcome = page.getByRole('heading', { name: 'Welcome' });
  const said = page.getByRole('alert').or(page.getByRole('status'));
  await expect(welcome.or(said).first()).toBeVisible({ timeout: 15_000 });
  if (!(await welcome.isVisible()))
    throw new Error(`signup said: ${await said.first().innerText()}`);

  // Signup establishes a real session immediately; the no-tenant home therefore
  // exposes Sign out before the user creates their first shop.
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();

  // Create a tenant so the authenticated home has a stable post-login target.
  await page.getByLabel('Shop name').fill('Auth Test Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(TEST_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
  await expect(page.getByText(/Signed in · owner/i)).toBeVisible();
});

test('shows a user-facing error for wrong credentials', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('nobody@example.com');
  await page.getByLabel('Password').fill('wrongpassword');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText(/invalid/i);
});

test('password reset requires an email and then gives privacy-safe feedback', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('alert')).toContainText(/email address/i);

  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /if that account exists/i })
      .first(),
  ).toBeVisible();
});

test('signup rejects mismatched passwords before calling the server', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByLabel('Password', { exact: true }).fill(TEST_PASSWORD);
  await page.getByLabel('Confirm password').fill(`${TEST_PASSWORD}x`);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('alert')).toContainText(/do not match/i);
});

test('signup rejects a weak password before calling the server', async ({ page }) => {
  await page.goto('/signup');
  await fillSignup(page, uniqueEmail(), 'short');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('alert')).toContainText(/8 characters/);
});
