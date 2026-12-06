import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { loadDotEnv, readJsonIfExists } from './lib/env.mjs';

const ROOT_DIR = process.cwd();
loadDotEnv(ROOT_DIR);

const BASE_URL = (process.env.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ejecuta comandos de Docker Compose desde el directorio raíz del proyecto.
 * Permite escalar dinámicamente las réplicas de playpal-webapp durante la prueba caja gris.
 */
function runCompose(args) {
  return execSync(`docker compose ${args}`, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function getHealthyWebappCount() {
  const raw = runCompose('ps --format json playpal-webapp');
  if (!raw) return 0;
  const trimmed = raw.trim();
  const rows = trimmed.startsWith('[')
    ? JSON.parse(trimmed)
    : trimmed.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  return rows.filter((r) => String(r.Health || '').toLowerCase() === 'healthy').length;
}

async function waitForHealthyReplicas(expectedCount, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const healthy = getHealthyWebappCount();
    if (healthy >= expectedCount) {
      return healthy;
    }
    await sleep(1500);
  }
  throw new Error(`Timeout esperando ${expectedCount} réplicas saludables de playpal-webapp (actual: ${getHealthyWebappCount()})`);
}

/**
 * Sondea el clúster pasando por el balanceador Nginx para medir disponibilidad,
 * latencia P95 y distribución de tráfico entre réplicas mediante X-PlayPal-Replica.
 */
async function probeCluster(totalRequests, endpoint = '/healthz') {
  const replicaCounts = {};
  const latencies = [];
  let failedRequests = 0;

  for (let i = 0; i < totalRequests; i++) {
    const start = performance.now();
    try {
      const res = await fetch(`${BASE_URL}${endpoint}`, {
        headers: { Connection: 'close', 'Cache-Control': 'no-cache' },
      });
      const elapsed = Math.round((performance.now() - start) * 100) / 100;
      latencies.push(elapsed);
      if (res.status !== 200) {
        failedRequests++;
      }
      const replica = res.headers.get('x-playpal-replica') || 'unknown';
      replicaCounts[replica] = (replicaCounts[replica] || 0) + 1;
      await res.text();
    } catch {
      failedRequests++;
    }
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs = latencies.length
    ? Math.round((latencies.reduce((a, b) => a + b, 0) / latencies.length) * 100) / 100
    : 0;
  const p95LatencyMs = sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
    : 0;

  return {
    totalRequests,
    successfulRequests: totalRequests - failedRequests,
    failedRequests,
    availabilityPct: Math.round(((totalRequests - failedRequests) / totalRequests) * 10000) / 100,
    uniqueReplicasCount: Object.keys(replicaCounts).filter((k) => k !== 'unknown').length,
    replicaDistribution: replicaCounts,
    avgLatencyMs,
    p95LatencyMs,
  };
}

async function main() {
  console.log(`=== Verificación de Escalabilidad Horizontal y Failover (${BASE_URL}) ===`);

  const lbHealthRes = await fetch(`${BASE_URL}/lb-health`);
  if (lbHealthRes.status !== 200) {
    throw new Error(`El balanceador Nginx no respondió HTTP 200 en /lb-health (status=${lbHealthRes.status})`);
  }
  const lbHealth = await lbHealthRes.json();
  const lbStatusText = await (await fetch(`${BASE_URL}/lb-status`)).text();
  console.log(`Balanceador activo:`, lbHealth);

  // 1. Baseline 3 réplicas
  await waitForHealthyReplicas(3);
  const baseline = await probeCluster(30, '/healthz');
  console.log(`1) Baseline (3 réplicas): ${baseline.uniqueReplicasCount} réplicas activas, ${baseline.availabilityPct}% disponibilidad`, baseline.replicaDistribution);
  if (baseline.uniqueReplicasCount < 3 || baseline.failedRequests > 0) {
    throw new Error(`Baseline fallido: se esperaban 3 réplicas distintas y 0 errores.`);
  }

  // 2. Escalado horizontal en caliente 3 -> 5 réplicas
  console.log(`2) Escalando en caliente a 5 réplicas (docker compose up -d --scale playpal-webapp=5 --no-recreate)...`);
  runCompose('up -d --scale playpal-webapp=5 --no-recreate');
  await waitForHealthyReplicas(5);
  await sleep(3000); // convergencia de resolver DNS (valid=2s)
  const scaledUp = await probeCluster(50, '/healthz');
  console.log(`   Escalado (5 réplicas): ${scaledUp.uniqueReplicasCount} réplicas activas, ${scaledUp.availabilityPct}% disponibilidad`, scaledUp.replicaDistribution);
  if (scaledUp.uniqueReplicasCount < 5 || scaledUp.failedRequests > 0) {
    throw new Error(`Escalado a 5 réplicas fallido: réplicas detectadas=${scaledUp.uniqueReplicasCount}, errores=${scaledUp.failedRequests}`);
  }

  // 3. Prueba de Failover / Alta Disponibilidad (detener 1 contenedor bajo carga)
  const containerIds = runCompose('ps -q playpal-webapp').split(/\r?\n/).filter(Boolean);
  const victimId = containerIds[0];
  const victimShort = victimId.slice(0, 12);
  console.log(`3) Ejecutando prueba de failover: deteniendo contenedor ${victimShort}...`);
  execSync(`docker stop ${victimId}`, { cwd: ROOT_DIR, stdio: 'pipe' });
  await sleep(3000);

  const failover = await probeCluster(20, '/healthz');
  console.log(`   Failover (4 réplicas activas): ${failover.uniqueReplicasCount} réplicas activas, ${failover.availabilityPct}% disponibilidad`, failover.replicaDistribution);
  if (failover.failedRequests > 0 || failover.uniqueReplicasCount < 4) {
    throw new Error(`Failover fallido: errores=${failover.failedRequests}, réplicas=${failover.uniqueReplicasCount}`);
  }

  // 4. Restaurar clúster base a 3 réplicas
  console.log(`4) Restaurando clúster base a 3 réplicas...`);
  runCompose('up -d --scale playpal-webapp=3 --no-recreate');
  await waitForHealthyReplicas(3);
  await sleep(2500);
  const restored = await probeCluster(15, '/healthz');
  console.log(`   Clúster restaurado: ${restored.uniqueReplicasCount} réplicas activas`, restored.replicaDistribution);

  const evidence = {
    timestamp: new Date().toISOString(),
    baseUrl: BASE_URL,
    lbHealth,
    lbStatusSnapshot: lbStatusText.trim(),
    baseline3Replicas: baseline,
    scaled5Replicas: scaledUp,
    failoverTest: {
      stoppedContainerId: victimShort,
      ...failover,
    },
    restored3Replicas: restored,
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'scaling-evidence.json'), JSON.stringify(evidence, null, 2), 'utf8');
  generateMarkdownReport(evidence);
  console.log(`Evidencias generadas en reports/scaling-evidence.json y reports/EVIDENCIA_TAREA1_DOCKER_CICD.md`);
}

function generateMarkdownReport(scaling) {
  const eslint = readJsonIfExists(path.join(REPORTS_DIR, 'eslint-summary.json'));
  const vitest = readJsonIfExists(path.join(REPORTS_DIR, 'vitest-report.json'));
  const playwright = readJsonIfExists(path.join(REPORTS_DIR, 'playwright-report.json'));

  const lines = [
    '# Evidencia Técnica — Tarea 1: Entorno Docker Escalable y Pipeline CI/CD (PlayPal)',
    '',
    `- **Fecha de ejecución:** ${scaling.timestamp}`,
    `- **Punto de entrada balanceado:** \`${scaling.baseUrl}\` (\`playpal-nginx-lb\`)`,
    '',
    '## 1. Escalabilidad Horizontal (Docker Compose + Nginx Dynamic DNS)',
    '',
    '| Escenario | Peticiones | Réplicas distintas | Disponibilidad | Latencia prom. (ms) | P95 (ms) |',
    '| :--- | :---: | :---: | :---: | :---: | :---: |',
    `| Clúster base (3 réplicas) | ${scaling.baseline3Replicas.totalRequests} | ${scaling.baseline3Replicas.uniqueReplicasCount} | ${scaling.baseline3Replicas.availabilityPct}% | ${scaling.baseline3Replicas.avgLatencyMs} | ${scaling.baseline3Replicas.p95LatencyMs} |`,
    `| Escalado en caliente (5 réplicas) | ${scaling.scaled5Replicas.totalRequests} | ${scaling.scaled5Replicas.uniqueReplicasCount} | ${scaling.scaled5Replicas.availabilityPct}% | ${scaling.scaled5Replicas.avgLatencyMs} | ${scaling.scaled5Replicas.p95LatencyMs} |`,
    `| Failover (caída de \`${scaling.failoverTest.stoppedContainerId}\`) | ${scaling.failoverTest.totalRequests} | ${scaling.failoverTest.uniqueReplicasCount} | ${scaling.failoverTest.availabilityPct}% | ${scaling.failoverTest.avgLatencyMs} | ${scaling.failoverTest.p95LatencyMs} |`,
    `| Restauración (3 réplicas) | ${scaling.restored3Replicas.totalRequests} | ${scaling.restored3Replicas.uniqueReplicasCount} | ${scaling.restored3Replicas.availabilityPct}% | ${scaling.restored3Replicas.avgLatencyMs} | ${scaling.restored3Replicas.p95LatencyMs} |`,
    '',
    '### Distribución de carga verificada (5 réplicas)',
    '```json',
    JSON.stringify(scaling.scaled5Replicas.replicaDistribution, null, 2),
    '```',
    '',
  ];

  if (eslint) {
    lines.push('## 2. Auditoría Estática del SUT (ESLint)');
    lines.push(`- **Estado Quality Gate:** \`${eslint.qualityGateStatus}\` (${eslint.totalErrors} errores, ${eslint.totalWarnings} warnings en ${eslint.filesScanned} archivos)`);
    for (const f of eslint.findingsByFile) {
      lines.push(`  - \`${f.file}\`: ${f.errors} errores, ${f.warnings} warnings (${f.rules.join(', ')})`);
    }
    lines.push('');
  }

  if (vitest) {
    lines.push('## 3. Pruebas Unitarias (Vitest + React Testing Library)');
    lines.push(`- **Total:** ${vitest.numTotalTests} | **Pasaron:** ${vitest.numPassedTests} | **Fallaron:** ${vitest.numFailedTests}`);
    lines.push('');
  }

  if (playwright && playwright.stats) {
    const { expected = 0, unexpected = 0, skipped = 0 } = playwright.stats;
    lines.push('## 4. Pruebas E2E contra el Balanceador (Playwright)');
    lines.push(`- **Pasaron:** ${expected} | **Fallaron:** ${unexpected} | **Omitidas:** ${skipped}`);
    lines.push('');
  }

  fs.writeFileSync(path.join(REPORTS_DIR, 'EVIDENCIA_TAREA1_DOCKER_CICD.md'), lines.join('\n'), 'utf8');
}

main().catch((err) => {
  console.error('Error en verificación de escalabilidad:', err.message);
  process.exit(1);
});
