import { test, expect } from '@playwright/test';

const HUB_URL = (process.env.METRICS_HUB_URL || 'http://localhost:3001').replace(/\/$/, '');

test.describe('Monitor de Métricas SQA en Tiempo Real (Caja Gris — Puerto 3001)', () => {
  test('E2E-M01: Carga el dashboard en vivo, los 6 KPIs, 6 procesos SQA, roles, auditoría IA y bitácora', async ({ page }) => {
    // Caja gris: conoce los selectores del DOM del monitor y valida la integración completa PostgreSQL + SSE + UI
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const res = await page.goto(HUB_URL, { waitUntil: 'networkidle' });
    expect(res).not.toBeNull();
    expect(res.status()).toBe(200);

    await expect(page.getByRole('heading', { name: /Monitor de Métricas en Tiempo Real/i })).toBeVisible();
    await expect(page.locator('#liveText')).toHaveText(/EN VIVO/i);

    // Espera a que el snapshot inicial o SSE reemplace el marcador '--%' en los KPIs
    await page.waitForFunction(() => document.getElementById('kpi-avance-val')?.textContent !== '--%');

    await expect(page.locator('#kpi-avance-val')).not.toHaveText('--%');
    await expect(page.locator('#kpi-densidad-val')).not.toHaveText('--');
    await expect(page.locator('#kpi-docker-val')).not.toHaveText('--%');
    await expect(page.locator('#kpi-ia-val')).not.toHaveText('--%');

    // Verifica que se renderizan los 6 procesos SQA, las filas de defectos, roles, auditoría IA y eventos SSE
    await expect(page.locator('#procesosGrid .proc-card')).toHaveCount(6);
    await expect(page.locator('#rolesBars .role-row')).not.toHaveCount(0);
    await expect(page.locator('#defectsBody tr')).not.toHaveCount(0);
    await expect(page.locator('#aiAuditBody tr')).not.toHaveCount(0);
    await expect(page.locator('#eventsFeed li')).not.toHaveCount(0);
    await expect(page.locator('#syncNowBtn')).toBeEnabled();

    expect(pageErrors).toEqual([]);
  });
});
