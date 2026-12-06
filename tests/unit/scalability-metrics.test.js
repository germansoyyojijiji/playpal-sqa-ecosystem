import { describe, it, expect } from 'vitest';
import {
  calculateLatencyStats,
  calculateAvailabilityPct,
  evaluateScalabilitySla,
} from '../../scripts/lib/scalability-probe.mjs';

describe('Métricas y Oráculos de Escalabilidad (Pruebas Unitarias Caja Negra — ISO 25010 / 29119-4)', () => {
  it('UT-ESC-01 [Partición de Equivalencia]: calculateLatencyStats maneja arreglos vacíos, inválidos y válidos', () => {
    // Partición inválida / vacía
    expect(calculateLatencyStats([])).toEqual({
      minMs: 0,
      avgMs: 0,
      p95Ms: 0,
      p99Ms: 0,
      maxMs: 0,
    });
    expect(calculateLatencyStats([-5, NaN, null])).toEqual({
      minMs: 0,
      avgMs: 0,
      p95Ms: 0,
      p99Ms: 0,
      maxMs: 0,
    });

    // Partición válida ordenada dinámicamente
    const stats = calculateLatencyStats([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
    expect(stats.minMs).toBe(10);
    expect(stats.avgMs).toBe(55);
    expect(stats.p95Ms).toBe(100);
    expect(stats.p99Ms).toBe(100);
    expect(stats.maxMs).toBe(100);
  });

  it('UT-ESC-02 [Valores Límite]: calculateAvailabilityPct calcula fronteras 0%, parcial y 100%', () => {
    // Límite inferior: 0 peticiones
    expect(calculateAvailabilityPct(0, 0)).toBe(0);
    // Límite fallo total
    expect(calculateAvailabilityPct(50, 50)).toBe(0);
    // Límite fallo parcial con redondeo a 2 decimales
    expect(calculateAvailabilityPct(200, 1)).toBe(99.5);
    // Límite superior: 100% disponibilidad
    expect(calculateAvailabilityPct(120, 0)).toBe(100);
  });

  it('UT-ESC-03 [Valores Límite]: evaluateScalabilitySla acepta en el límite exacto y rechaza fuera de umbral', () => {
    const thresholds = {
      minAvailabilityPct: 99.5,
      maxP95LatencyMs: 150,
      minUniqueReplicas: 3,
      minThroughputRps: 20,
    };

    // Caso en el borde exacto permitido -> aprobado
    const okBoundary = evaluateScalabilitySla(
      {
        availabilityPct: 99.5,
        p95Ms: 150,
        uniqueReplicasCount: 3,
        throughputRps: 20,
      },
      thresholds
    );
    expect(okBoundary.passed).toBe(true);
    expect(okBoundary.violations).toEqual([]);

    // Caso justo fuera de límite en las 4 métricas -> rechazado con 4 violaciones explícitas
    const failBoundary = evaluateScalabilitySla(
      {
        availabilityPct: 99.49,
        p95Ms: 150.01,
        uniqueReplicasCount: 2,
        throughputRps: 19.99,
      },
      thresholds
    );
    expect(failBoundary.passed).toBe(false);
    expect(failBoundary.violations).toHaveLength(4);
  });
});
