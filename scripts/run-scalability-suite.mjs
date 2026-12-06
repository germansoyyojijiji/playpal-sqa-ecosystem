import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadDotEnv, readJsonIfExists } from './lib/env.mjs';

const ROOT_DIR = process.cwd();
loadDotEnv(ROOT_DIR);

const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });

/**
 * Ejecuta la suite de integración de caja negra para Escalabilidad (ISO/IEC 25010)
 * y genera el informe Markdown consolidado junto con la verificación de envío al puerto 3001.
 */
function main() {
  console.log('=== Ejecutando Suite de Caja Negra: Flexibilidad / Escalabilidad (ISO/IEC 25010) ===');

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const res = spawnSync(npxCmd, ['vitest', 'run', '--config', 'vitest.integration.config.js'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const metrics = readJsonIfExists(path.join(REPORTS_DIR, 'blackbox-scalability-metrics.json'));
  const vitestIntegration = readJsonIfExists(path.join(REPORTS_DIR, 'integration-scalability-report.json'));

  if (metrics) {
    generateMarkdownEvidence(metrics, vitestIntegration);
    console.log('Evidencia generada en: reports/EVIDENCIA_ESCALABILIDAD_CAJA_NEGRA.md');
    if (metrics.hubReportResult?.ok) {
      console.log(`Resultados enviados correctamente al Monitor SQA (${metrics.hubReportResult.hubUrl}/api/webhooks/ci-run).`);
    } else {
      console.warn('Advertencia: no se pudo confirmar el envío al Monitor SQA en :3001.', metrics.hubReportResult);
    }
  }

  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

/**
 * Construye una tabla Markdown comparativa con los escenarios 1 -> 3 -> 5 réplicas,
 * ráfagas SPA, scale-down 5 -> 2 y failover bajo carga concurrente.
 */
function generateMarkdownEvidence(metrics, vitestReport) {
  const s = metrics.scenarios || {};
  const rows = [
    ['Scale-Up (1 réplica)', s.scaleUp1],
    ['Scale-Up (3 réplicas)', s.scaleUp3],
    ['Scale-Up (5 réplicas)', s.scaleUp5],
    ['Ráfaga SPA rutas reales (5 réplicas)', s.spaConcurrentBurst5],
    ['Scale-Down (5 → 2 réplicas)', s.scaleDown5to2],
    ['Failover bajo carga concurrente', s.failoverUnderLoad],
    ['Estabilidad post-failover (3 réplicas)', s.postFailoverSteady],
  ].filter(([, data]) => Boolean(data));

  const lines = [
    '# Evidencia de Pruebas Caja Negra — Escalabilidad (ISO/IEC 25010: Flexibilidad)',
    '',
    `- **Fecha de ejecución:** ${metrics.timestamp}`,
    `- **Estándar aplicado:** ${metrics.standard}`,
    `- **Punto de entrada balanceado:** \`${metrics.baseUrl}\``,
    `- **Monitor de métricas (puerto 3001):** \`${metrics.hubUrl}\` (envío: \`${metrics.hubReportResult?.ok ? 'OK HTTP ' + metrics.hubReportResult.status : 'NO ENVIADO'}\`)`,
    '',
    '## Resultados Comparativos por Escenario',
    '',
    '| Escenario | Peticiones | Concurrencia | Réplicas activas | Disponibilidad | Throughput (req/s) | Prom. (ms) | P95 (ms) | P99 (ms) |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |',
  ];

  for (const [label, data] of rows) {
    lines.push(
      `| ${label} | ${data.totalRequests} | ${data.concurrency} | ${data.uniqueReplicasCount} | ${data.availabilityPct}% | ${data.throughputRps} | ${data.avgMs} | ${data.p95Ms} | ${data.p99Ms} |`
    );
  }

  if (vitestReport) {
    lines.push(
      '',
      '## Resumen de Casos de Prueba (Vitest Integration)',
      `- **Total:** ${vitestReport.numTotalTests} | **Aprobados:** ${vitestReport.numPassedTests} | **Fallidos:** ${vitestReport.numFailedTests}`
    );
  }

  fs.writeFileSync(path.join(REPORTS_DIR, 'EVIDENCIA_ESCALABILIDAD_CAJA_NEGRA.md'), lines.join('\n') + '\n', 'utf8');
}

main();
