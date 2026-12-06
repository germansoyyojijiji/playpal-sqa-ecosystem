import fs from 'node:fs';
import path from 'node:path';
import { exec, execSync } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadDotEnv, readJsonIfExists } from '../../scripts/lib/env.mjs';
import {
  sleep,
  countSutLines,
  runComposeCommand,
  scaleClusterAndWait,
  runConcurrentBurst,
  evaluateScalabilitySla,
  reportRunToMetricsHub,
} from '../../scripts/lib/scalability-probe.mjs';

const ROOT_DIR = process.cwd();
loadDotEnv(ROOT_DIR);

// Vitest define por defecto process.env.BASE_URL='/'; validamos que sea una URL HTTP real
const rawBaseUrl = process.env.PLAYPAL_BASE_URL || process.env.BASE_URL || '';
const BASE_URL = (rawBaseUrl.startsWith('http') ? rawBaseUrl : 'http://localhost:8080').replace(/\/$/, '');
const HUB_URL = (process.env.METRICS_HUB_URL || 'http://localhost:3001').replace(/\/$/, '');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });

// Almacena la evidencia empírica de cada escenario para generar reportes y enviarla al puerto 3001
const suiteEvidence = {
  timestamp: new Date().toISOString(),
  standard: 'ISO/IEC 25010 (Flexibilidad -> Escalabilidad) + ISO/IEC/IEEE 29119-4 (Caja Negra)',
  baseUrl: BASE_URL,
  hubUrl: HUB_URL,
  scenarios: {},
  hubReportResult: null,
};

describe('Pruebas de Integración Caja Negra — Flexibilidad / Escalabilidad (ISO/IEC 25010)', () => {
  beforeAll(async () => {
    // Verifica por caja negra que el punto de entrada balanceado y el monitor de métricas están disponibles
    const lbRes = await fetch(`${BASE_URL}/lb-health`);
    expect(lbRes.status).toBe(200);

    const hubRes = await fetch(`${HUB_URL}/healthz`);
    expect(hubRes.status).toBe(200);
  });

  afterAll(async () => {
    // Garantiza que el clúster regrese siempre a su estado base de 3 réplicas saludables
    try {
      await scaleClusterAndWait(3, { rootDir: ROOT_DIR, dnsSettleMs: 2500 });
    } catch (err) {
      console.error('Advertencia restaurando 3 réplicas en afterAll:', err.message);
    }

    // Persiste la evidencia detallada de caja negra en disco
    const outPath = path.join(REPORTS_DIR, 'blackbox-scalability-metrics.json');
    fs.writeFileSync(outPath, JSON.stringify(suiteEvidence, null, 2), 'utf8');

    // Consolida disponibilidad y P95 reales de los escenarios ejecutados y los envía al puerto 3001
    const measuredScenarios = Object.values(suiteEvidence.scenarios).filter(
      (s) => s && typeof s.availabilityPct === 'number' && typeof s.p95Ms === 'number'
    );
    const avgAvailability = measuredScenarios.length
      ? Math.round(
          (measuredScenarios.reduce((acc, s) => acc + s.availabilityPct, 0) / measuredScenarios.length) * 100
        ) / 100
      : 100;
    const maxP95 = measuredScenarios.length
      ? Math.max(...measuredScenarios.map((s) => s.p95Ms))
      : 0;

    const unitReport = readJsonIfExists(path.join(REPORTS_DIR, 'vitest-report.json'));
    const eslintReport = readJsonIfExists(path.join(REPORTS_DIR, 'eslint-summary.json'));
    const e2eReport = readJsonIfExists(path.join(REPORTS_DIR, 'playwright-report.json'));

    let commitSha = 'local';
    let branch = 'main';
    try {
      commitSha = execSync('git rev-parse --short HEAD', { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
      branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
    } catch {
      // Mantiene valores por defecto si no hay git disponible
    }

    try {
      suiteEvidence.hubReportResult = await reportRunToMetricsHub({
        hubUrl: HUB_URL,
        payload: {
          runSource: 'BLACKBOX_SCALABILITY',
          branch,
          commitSha,
          sutLoc: countSutLines(ROOT_DIR),
          eslintErrors: eslintReport?.totalErrors ?? 0,
          eslintWarnings: eslintReport?.totalWarnings ?? 0,
          qualityGate: eslintReport?.qualityGateStatus || 'PASSED',
          unitTotal: unitReport?.numTotalTests ?? 0,
          unitPassed: unitReport?.numPassedTests ?? 0,
          e2eTotal: (e2eReport?.stats?.expected ?? 0) + (e2eReport?.stats?.unexpected ?? 0),
          e2ePassed: e2eReport?.stats?.expected ?? 0,
          dockerReplicasMax: 5,
          availabilityPct: avgAvailability,
          p95LatencyMs: maxP95,
          failoverPassed: (suiteEvidence.scenarios.failoverUnderLoad?.availabilityPct ?? 0) >= 99,
        },
      });
    } catch (err) {
      suiteEvidence.hubReportResult = { ok: false, status: 0, hubUrl: HUB_URL, error: err.message };
    }

    fs.writeFileSync(outPath, JSON.stringify(suiteEvidence, null, 2), 'utf8');
  });

  it('BB-ESC-01 [Scale-Up 1 -> 3 -> 5]: El clúster absorbe tráfico concurrente al escalar horizontalmente sin errores', async () => {
    // Etapa 1: 1 réplica (frontera mínima con espera de convergencia DNS en Nginx)
    await scaleClusterAndWait(1, { rootDir: ROOT_DIR, warmupUrl: BASE_URL });
    const burst1 = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz', '/'],
      concurrency: 10,
      totalRequests: 30,
    });
    const sla1 = evaluateScalabilitySla(burst1, { minAvailabilityPct: 100, maxP95LatencyMs: 500, minUniqueReplicas: 1 });
    expect(sla1.passed, sla1.violations.join('; ')).toBe(true);
    expect(burst1.uniqueReplicasCount).toBe(1);

    // Etapa 2: 3 réplicas (configuración estándar)
    await scaleClusterAndWait(3, { rootDir: ROOT_DIR, warmupUrl: BASE_URL });
    const burst3 = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz', '/'],
      concurrency: 15,
      totalRequests: 45,
    });
    const sla3 = evaluateScalabilitySla(burst3, { minAvailabilityPct: 100, maxP95LatencyMs: 500, minUniqueReplicas: 3 });
    expect(sla3.passed, sla3.violations.join('; ')).toBe(true);
    expect(burst3.uniqueReplicasCount).toBe(3);

    // Etapa 3: 5 réplicas (escalado en caliente sin reiniciar Nginx)
    await scaleClusterAndWait(5, { rootDir: ROOT_DIR, warmupUrl: BASE_URL });
    const burst5 = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz', '/'],
      concurrency: 20,
      totalRequests: 60,
    });
    const sla5 = evaluateScalabilitySla(burst5, { minAvailabilityPct: 100, maxP95LatencyMs: 500, minUniqueReplicas: 5 });
    expect(sla5.passed, sla5.violations.join('; ')).toBe(true);
    expect(burst5.uniqueReplicasCount).toBe(5);

    suiteEvidence.scenarios.scaleUp1 = burst1;
    suiteEvidence.scenarios.scaleUp3 = burst3;
    suiteEvidence.scenarios.scaleUp5 = burst5;
  });

  it('BB-ESC-02 [Ráfagas SPA Concurrentes]: Comparativa de rendimiento bajo carga en rutas reales con 5 réplicas', async () => {
    // Asegura 5 réplicas activas y lanza ráfaga de 100 peticiones concurrentes sobre rutas de usuario final
    await scaleClusterAndWait(5, { rootDir: ROOT_DIR });
    const spaBurst = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/', '/login', '/browse', '/my-reservations', '/my-venues'],
      concurrency: 25,
      totalRequests: 100,
    });

    const slaSpa = evaluateScalabilitySla(spaBurst, {
      minAvailabilityPct: 100,
      maxP95LatencyMs: 500,
      minUniqueReplicas: 5,
      minThroughputRps: 20,
    });
    expect(slaSpa.passed, slaSpa.violations.join('; ')).toBe(true);
    expect(spaBurst.loadBalancerHeaderPct).toBe(100);

    suiteEvidence.scenarios.spaConcurrentBurst5 = spaBurst;
  });

  it('BB-ESC-03 [Scale-Down 5 -> 2 -> 3]: Reducir réplicas durante tráfico activo mantiene disponibilidad SLA y converge sin caídas', async () => {
    await scaleClusterAndWait(5, { rootDir: ROOT_DIR, warmupUrl: BASE_URL });

    // Lanza tráfico continuo en paralelo mientras se reduce abruptamente el clúster de 5 a 2 réplicas
    let keepSending = true;
    let failedDuringScaleDown = 0;
    let totalDuringScaleDown = 0;

    const trafficLoop = (async () => {
      while (keepSending) {
        try {
          const res = await fetch(`${BASE_URL}/browse`, {
            headers: { Connection: 'close', 'Cache-Control': 'no-cache' },
          });
          await res.text();
          totalDuringScaleDown++;
          if (res.status !== 200) failedDuringScaleDown++;
        } catch {
          totalDuringScaleDown++;
          failedDuringScaleDown++;
        }
        await sleep(40);
      }
    })();

    await scaleClusterAndWait(2, { rootDir: ROOT_DIR, dnsSettleMs: 3500, warmupUrl: BASE_URL });
    keepSending = false;
    await trafficLoop;

    const duringTransitionAvailability =
      Math.round(((totalDuringScaleDown - failedDuringScaleDown) / Math.max(1, totalDuringScaleDown)) * 10000) / 100;

    // Verifica que tras el scale-down solo responden exactamente las 2 réplicas sobrevivientes con 100% disponibilidad
    const burstAfterScaleDown = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz'],
      concurrency: 10,
      totalRequests: 30,
    });

    expect(totalDuringScaleDown).toBeGreaterThan(5);
    // Durante la ventana transitoria de DNS (valid=2s) al retirar 3 nodos simultáneamente, se valida >= 90%
    expect(duringTransitionAvailability).toBeGreaterThanOrEqual(90);
    expect(burstAfterScaleDown.availabilityPct).toBe(100);
    expect(burstAfterScaleDown.uniqueReplicasCount).toBe(2);

    // Restaura a 3 réplicas y confirma convergencia al 100%
    await scaleClusterAndWait(3, { rootDir: ROOT_DIR, dnsSettleMs: 3500, warmupUrl: BASE_URL });
    const burstRestored = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz'],
      concurrency: 10,
      totalRequests: 30,
    });
    expect(burstRestored.availabilityPct).toBe(100);
    expect(burstRestored.uniqueReplicasCount).toBe(3);

    suiteEvidence.scenarios.scaleDown5to2 = {
      ...burstAfterScaleDown,
      continuousRequestsDuringScaleDown: totalDuringScaleDown,
      failedDuringScaleDown,
      duringTransitionAvailabilityPct: duringTransitionAvailability,
    };
  });

  it('BB-ESC-04 [Failover Bajo Carga]: Caída súbita de una réplica con tráfico concurrente mantiene servicio continuo', async () => {
    await scaleClusterAndWait(4, { rootDir: ROOT_DIR });
    const ids = runComposeCommand('ps -q playpal-webapp', ROOT_DIR).split(/\r?\n/).filter(Boolean);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    const victimId = ids[0];

    // Dispara la detención abrupta asíncrona de un contenedor mientras la ráfaga concurrente está en vuelo
    const stopPromise = (async () => {
      await sleep(10);
      await execAsync(`docker stop -t 1 ${victimId}`, { cwd: ROOT_DIR });
    })();

    const burstPromise = runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz', '/login', '/browse'],
      concurrency: 15,
      totalRequests: 45,
    });

    const [, failoverBurst] = await Promise.all([stopPromise, burstPromise]);
    // Espera 2.5s para que el resolver DNS de Nginx retire el nodo caído y re-verifica en estado estable
    await sleep(2500);
    const postFailoverBurst = await runConcurrentBurst({
      baseUrl: BASE_URL,
      endpoints: ['/healthz'],
      concurrency: 10,
      totalRequests: 30,
    });

    expect(failoverBurst.availabilityPct).toBeGreaterThanOrEqual(99);
    expect(postFailoverBurst.availabilityPct).toBe(100);
    expect(postFailoverBurst.uniqueReplicasCount).toBe(3);

    suiteEvidence.scenarios.failoverUnderLoad = failoverBurst;
    suiteEvidence.scenarios.postFailoverSteady = postFailoverBurst;
  });

  it('BB-ESC-05 [Contrato Monitor :3001]: El dashboard de métricas expone estructura válida y acepta eventos de escalabilidad', async () => {
    // Caja negra contra el puerto 3001: valida estructura de salida sin tocar PostgreSQL directamente
    const res = await fetch(`${HUB_URL}/api/metrics/dashboard`);
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload).toHaveProperty('kpis');
    expect(payload).toHaveProperty('procesosSqa');
    expect(Array.isArray(payload.procesosSqa)).toBe(true);
    expect(payload.procesosSqa).toHaveLength(6);
    expect(Array.isArray(payload.ciRuns)).toBe(true);
  });
});
