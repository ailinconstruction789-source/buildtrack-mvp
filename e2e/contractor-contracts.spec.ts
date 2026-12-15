import { test, expect } from '@playwright/test';

test.describe('Contractor & Contract Management E2E', () => {
  test('Manager can open จัดการช่างและสัญญา, switch all 5 tabs, and step through New Contractor Wizard', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('text=BuildTrack')).toBeVisible();

    const usernameSelect = page.locator('select#username-select');
    await usernameSelect.selectOption(process.env.E2E_ADMIN_USERNAME || 'Admin');
    await page.fill('input#pin-input', process.env.E2E_ADMIN_PIN || '7839');
    await page.click('button:has-text("Sign In")');

    await expect(page.locator('text=Projects Overview').first()).toBeVisible({ timeout: 30000 });

    // Open Contractor & Contract Hub
    await page.click('button:has-text("จัดการช่างและสัญญา")');
    await expect(page.locator('h1:has-text("จัดการช่างและสัญญา")')).toBeVisible({ timeout: 15000 });

    // Verify all 5 tabs are accessible
    await page.click('button:has-text("ทะเบียนนายจ้าง")');
    await page.click('button:has-text("สัญญาจ้างช่าง")');
    await page.click('button:has-text("ประเภทงานช่าง")');
    await page.click('button:has-text("เอกสารโครงการ")');
    await page.click('button:has-text("รายชื่อช่าง")');

    // Open 6-step New Contractor Wizard
    await page.click('button:has-text("เพิ่มช่างใหม่")');
    await expect(page.locator('text=เพิ่มช่างใหม่และจัดทำสัญญาจ้างช่าง')).toBeVisible();
    await expect(page.locator('text=1. ข้อมูลช่าง')).toBeVisible();
    await expect(page.locator('text=6. ยืนยันออกสัญญา')).toBeVisible();

    // Verify step-1 validation blocks advancing with empty required fields
    await page.click('button:has-text("ถัดไป")');
    await expect(page.locator('text=กรุณาระบุชื่อช่างตัวจริง')).toBeVisible();
  });

  test('Unauthenticated direct API call to contract preview/issue is rejected with 401', async ({ request }) => {
    const previewRes = await request.post('/api/contracts/preview', {
      data: { worker_name: 'Test' },
    });
    expect(previewRes.status()).toBe(401);

    const issueRes = await request.post('/api/contracts/issue', {
      data: { worker_name: 'Test', idempotency_key: 'e2e-unauth-check' },
    });
    expect(issueRes.status()).toBe(401);
  });
});
