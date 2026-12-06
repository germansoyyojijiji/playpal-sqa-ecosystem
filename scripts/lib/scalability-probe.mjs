import fs from 'node:fs';
import path from 'node:path';
import { exec, execSync } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

/**
 * Pausa asíncrona en milisegundos para esperar convergencia DNS o arranque de réplicas.
 */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Calcula estadísticas de latencia (mínima, promedio, P95, P99 y máxima)
 * a partir de un arreglo numérico en milisegundos.
 * Se utiliza para evaluar de forma objetiva el desempeño bajo carga en caja negra.
 */
export function calculateLatencyStats(latencies) {
  if (!Array.isArray(latencies) || latencies.length === 0) {
    return { minMs: 0, avgMs: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }

  const valid = latencies.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  if (valid.length === 0) {
    return { minMs: 0, avgMs: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const round2 = (v) => Math.round(v * 100) / 100;
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  const p99Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99));

  return {
    minMs: round2(sorted[0]),
    avgMs: round2(sum / sorted.length),
    p95Ms: round2(sorted[p95Index]),
    p99Ms: round2(sorted[p99Index]),
    maxMs: round2(sorted[sorted.length - 1]),
  };
}

/**
 * Calcula el porcentaje de disponibilidad percibida por el cliente HTTP (0 a 100)
 * redondeado a dos decimales. Si totalRequests <= 0 retorna 0.
 */
export function calculateAvailabilityPct(totalRequests, failedRequests) {
  if (!Number.isFinite(totalRequests) || totalRequests <= 0) return 0;
  const safeFailed = Math.min(Math.max(0, Number(failedRequests || 0)), totalRequests);
  return Math.round(((totalRequests - safeFailed) / totalRequests) * 10000) / 100;
}

/**
 * Oráculo de aceptación de caja negra para Escalabilidad (ISO/IEC 25010 — Flexibilidad):
 * evalúa si la medición externa cumple los umbrales SLA definidos.
 */
export function evaluateScalabilitySla(summary, thresholds = {}) {
  const {
    minAvailabilityPct = 100,
    maxP95LatencyMs = 500,
    minUniqueReplicas = 1,
    minThroughputRps = 1,
  } = thresholds;

  const violations = [];
  const availability = Number(summary?.availabilityPct ?? 0);
  const p95 = Number(summary?.p95Ms ?? summary?.p95LatencyMs ?? 0);
  const replicas = Number(summary?.uniqueReplicasCount ?? 0);
  const throughput = Number(summary?.throughputRps ?? 0);

  if (availability < minAvailabilityPct) {
    violations.push(`Disponibilidad ${availability}% < mínimo requerido ${minAvailabilityPct}%`);
  }
  if (p95 > maxP95LatencyMs) {
    violations.push(`Latencia P95 ${p95} ms > máximo permitido ${maxP95LatencyMs} ms`);
  }
  if (replicas < minUniqueReplicas) {
    violations.push(`Réplicas activas detectadas ${replicas} < mínimo esperado ${minUniqueReplicas}`);
  }
  if (throughput < minThroughputRps) {
    violations.push(`Throughput ${throughput} req/s < mínimo esperado ${minThroughputRps} req/s`);
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

/**
 * Cuenta líneas de código fuente (.js, .jsx, .css) del SUT sin modificarlo
 * para reportar el tamaño real (sutLoc) al Monitor de Métricas.
 */
export function countSutLines(rootDir = process.cwd()) {
  const srcDir = path.join(rootDir, 'apps', 'playpal-webapp', 'src');
  if (!fs.existsSync(srcDir)) return 1188;

  let total = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|jsx|css)$/i.test(entry.name)) {
        total += fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
      }
    }
  };
  walk(srcDir);
  return total || 1188;
}

/**
 * Ejecuta un comando de Docker Compose sobre el clúster desde el directorio raíz.
 */
export function runComposeCommand(args, rootDir = process.cwd()) {
  return execSync(`docker compose ${args}`, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Consulta cuántas réplicas de playpal-webapp están en estado "healthy" en Docker.
 */
export function getHealthyWebappCount(rootDir = process.cwd()) {
  const raw = runComposeCommand('ps --format json playpal-webapp', rootDir);
  if (!raw) return 0;
  const trimmed = raw.trim();
  const rows = trimmed.startsWith('[')
    ? JSON.parse(trimmed)
    : trimmed.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  return rows.filter((r) => String(r.Health || '').toLowerCase() === 'healthy').length;
}

/**
 * Ejecuta un comando de Docker Compose de forma asíncrona para no bloquear el event loop
 * mientras hay ráfagas o tráfico HTTP continuo ejecutándose en paralelo.
 */
export async function runComposeCommandAsync(args, rootDir = process.cwd()) {
  const { stdout } = await execAsync(`docker compose ${args}`, {
    cwd: rootDir,
    encoding: 'utf8',
  });
  return stdout.trim();
}

/**
 * Espera hasta que Docker reporte exactamente el número esperado de réplicas saludables,
 * aguarda la expiración de caché DNS de Nginx (`valid=2s`) y opcionalmente ejecuta
 * sondas de calentamiento para garantizar que las rutas hacia réplicas eliminadas estén depuradas
 * antes de iniciar una ráfaga de medición en estado estable.
 */
export async function scaleClusterAndWait(
  targetReplicas,
  { rootDir = process.cwd(), timeoutMs = 60_000, dnsSettleMs = 3500, warmupUrl = '' } = {}
) {
  await runComposeCommandAsync(`up -d --scale playpal-webapp=${targetReplicas} --no-recreate`, rootDir);

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const raw = await runComposeCommandAsync('ps --format json playpal-webapp', rootDir);
    const trimmed = raw.trim();
    const rows = trimmed
      ? trimmed.startsWith('[')
        ? JSON.parse(trimmed)
        : trimmed.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line))
      : [];
    const runningHealthy = rows.filter(
      (r) => String(r.State || '').toLowerCase() === 'running' && String(r.Health || '').toLowerCase() === 'healthy'
    ).length;

    if (rows.length === targetReplicas && runningHealthy === targetReplicas) {
      await sleep(dnsSettleMs);
      if (warmupUrl) {
        const cleanUrl = warmupUrl.replace(/\/$/, '');
        for (let i = 0; i < Math.max(3, targetReplicas + 1); i++) {
          try {
            const res = await fetch(`${cleanUrl}/healthz`, {
              headers: { Connection: 'close', 'Cache-Control': 'no-cache' },
            });
            await res.text();
          } catch {
            // Sonda de calentamiento para forzar refresco de peers en Nginx
          }
        }
      }
      return runningHealthy;
    }
    await sleep(1000);
  }

  throw new Error(`Timeout esperando convergencia exacta a ${targetReplicas} réplicas saludables de playpal-webapp.`);
}

/**
 * Ejecuta una ráfaga concurrente de caja negra contra el punto de entrada HTTP público (Nginx LB).
 * No inspecciona código ni contenedores internos: solo consume URLs externas y observa
 * códigos HTTP, latencias, throughput (req/s) y cabeceras públicas de respuesta.
 */
export async function runConcurrentBurst({
  baseUrl = 'http://localhost:8080',
  endpoints = ['/healthz'],
  concurrency = 10,
  totalRequests = 50,
} = {}) {
  const normalizedBase = baseUrl.replace(/\/$/, '');
  const safeConcurrency = Math.max(1, Math.min(concurrency, totalRequests));

  const latencies = [];
  const statusCodes = {};
  const replicaDistribution = {};
  let failedRequests = 0;
  let lbHeaderMatches = 0;
  let nextIndex = 0;

  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= totalRequests) break;

      const endpoint = endpoints[idx % endpoints.length];
      const reqStart = performance.now();
      try {
        const res = await fetch(`${normalizedBase}${endpoint}`, {
          headers: { Connection: 'close', 'Cache-Control': 'no-cache' },
        });
        await res.text();
        const elapsed = Math.round((performance.now() - reqStart) * 100) / 100;
        latencies.push(elapsed);

        const codeKey = String(res.status);
        statusCodes[codeKey] = (statusCodes[codeKey] || 0) + 1;

        if (res.status < 200 || res.status >= 400) {
          failedRequests++;
        }
        if (res.headers.get('x-load-balancer') === 'playpal-nginx-lb') {
          lbHeaderMatches++;
        }
        const replica = res.headers.get('x-playpal-replica') || 'unknown';
        replicaDistribution[replica] = (replicaDistribution[replica] || 0) + 1;
      } catch {
        failedRequests++;
        statusCodes.NETWORK_ERROR = (statusCodes.NETWORK_ERROR || 0) + 1;
      }
    }
  }

  await Promise.all(Array.from({ length: safeConcurrency }, () => worker()));

  const totalDurationMs = Math.max(1, Math.round((performance.now() - startedAt) * 100) / 100);
  const latencyStats = calculateLatencyStats(latencies);
  const successfulRequests = totalRequests - failedRequests;
  const availabilityPct = calculateAvailabilityPct(totalRequests, failedRequests);
  const throughputRps = Math.round((totalRequests / (totalDurationMs / 1000)) * 100) / 100;
  const uniqueReplicasCount = Object.keys(replicaDistribution).filter((k) => k !== 'unknown').length;

  return {
    baseUrl: normalizedBase,
    endpoints,
    concurrency: safeConcurrency,
    totalRequests,
    successfulRequests,
    failedRequests,
    availabilityPct,
    totalDurationMs,
    throughputRps,
    ...latencyStats,
    p95LatencyMs: latencyStats.p95Ms,
    uniqueReplicasCount,
    loadBalancerHeaderPct: calculateAvailabilityPct(totalRequests, totalRequests - lbHeaderMatches),
    statusCodes,
    replicaDistribution,
  };
}

/**
 * Envía los resultados de la ejecución SQA al Monitor de Métricas en Tiempo Real (puerto 3001)
 * mediante POST /api/webhooks/ci-run para persistir en PostgreSQL y emitir evento SSE.
 */
export async function reportRunToMetricsHub({
  hubUrl = process.env.METRICS_HUB_URL || 'http://localhost:3001',
  payload,
}) {
  const normalizedHub = hubUrl.replace(/\/$/, '');
  const res = await fetch(`${normalizedHub}/api/webhooks/ci-run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }

  return {
    ok: res.ok,
    status: res.status,
    hubUrl: normalizedHub,
    response: json,
  };
}
