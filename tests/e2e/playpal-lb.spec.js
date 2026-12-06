import { test, expect } from '@playwright/test';

test.describe('PlayPal E2E — Balanceador Nginx y Flujos Críticos (Caja Gris / Caja Negra)', () => {
  test('E2E-01 [Caja Gris]: El balanceador Nginx responde en / con cabeceras de trazabilidad de réplica', async ({ page }) => {
    // Caja gris: verifica externamente la UI renderizada y al mismo tiempo las cabeceras internas del clúster Nginx
    const response = await page.goto('/');
    expect(response).not.toBeNull();
    expect(response.status()).toBe(200);

    const headers = response.headers();
    expect(headers['x-load-balancer']).toBe('playpal-nginx-lb');
    expect(headers['x-playpal-replica']).toBeTruthy();

    await expect(page.getByRole('heading', { name: 'INDEX' })).toBeVisible();
  });

  test('E2E-02 [Caja Negra]: /login permite alternar visualmente entre Sign in y Sign up', async ({ page }) => {
    // Caja negra: interactúa únicamente como usuario final sobre controles visibles sin depender de estado interno
    await page.goto('/login');

    await expect(page.locator('#title')).toHaveText('Sign in');
    await expect(page.locator('#loginActionButton')).toHaveText('LOGIN');

    await page.locator('#loginRegisterChange').click();

    await expect(page.locator('#title')).toHaveText('Sign up');
    await expect(page.locator('#loginActionButton')).toHaveText('REGISTER');
    await expect(page.locator('#loginRegisterChange')).toHaveText('Have an account already? Login');
  });

  test('E2E-03 [Caja Gris]: Nginx sirve correctamente rutas SPA /browse y /my-reservations sin errores JS', async ({ page }) => {
    // Caja gris: conoce las rutas internas de App.jsx y captura errores no controlados en ejecución del navegador
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const browseResp = await page.goto('/browse');
    expect(browseResp.status()).toBe(200);
    await expect(page.getByText('Los Castores').first()).toBeVisible();

    const resResp = await page.goto('/my-reservations');
    expect(resResp.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'My Reservations' })).toBeVisible();
    await expect(page.getByText('Cancha1').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('E2E-04 [Caja Gris]: El clúster Nginx distribuye múltiples peticiones entre varias réplicas saludables', async ({ request }) => {
    // Caja gris: usa el endpoint /healthz conocido de las réplicas detrás de Nginx para observar balanceo round-robin
    const replicasVistas = new Set();

    for (let i = 0; i < 12; i++) {
      const res = await request.get('/healthz', {
        headers: { Connection: 'close', 'Cache-Control': 'no-cache' },
      });
      expect(res.status()).toBe(200);
      expect(res.headers()['x-load-balancer']).toBe('playpal-nginx-lb');
      const replica = res.headers()['x-playpal-replica'];
      expect(replica).toBeTruthy();
      replicasVistas.add(replica);
    }

    // Con 3 réplicas base en Docker Compose deben responder al menos 2 contenedores distintos
    expect(replicasVistas.size).toBeGreaterThanOrEqual(2);
  });

  test('E2E-05 [Caja Gris]: La ruta /my-venues carga correctamente y mantiene el fallback SPA en Nginx', async ({ page }) => {
    // Caja gris: verifica la pantalla ViewVenuesProvider y su botón CREATE sin fallos de enrutamiento
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const venuesResp = await page.goto('/my-venues');
    expect(venuesResp.status()).toBe(200);
    expect(venuesResp.headers()['x-load-balancer']).toBe('playpal-nginx-lb');

    await expect(page.getByRole('heading', { name: 'My Venues' })).toBeVisible();
    await expect(page.getByText('La Caimanera')).toBeVisible();
    await expect(page.locator('#viewVenuesProviderCreateNewVenueButton')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
