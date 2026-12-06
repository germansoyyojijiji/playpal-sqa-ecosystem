# Evidencia de Pruebas Caja Negra — Escalabilidad (ISO/IEC 25010: Flexibilidad)

- **Fecha de ejecución:** 2026-12-06T18:14:34.636Z
- **Estándar aplicado:** ISO/IEC 25010 (Flexibilidad -> Escalabilidad) + ISO/IEC/IEEE 29119-4 (Caja Negra)
- **Punto de entrada balanceado:** `http://localhost:8080`
- **Monitor de métricas (puerto 3001):** `http://localhost:3001` (envío: `OK HTTP 201`)

## Resultados Comparativos por Escenario

| Escenario | Peticiones | Concurrencia | Réplicas activas | Disponibilidad | Throughput (req/s) | Prom. (ms) | P95 (ms) | P99 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Scale-Up (1 réplica) | 30 | 10 | 1 | 100% | 1272.8 | 6.97 | 10.54 | 10.54 |
| Scale-Up (3 réplicas) | 45 | 15 | 3 | 100% | 2533.78 | 5.19 | 8.04 | 9.19 |
| Scale-Up (5 réplicas) | 60 | 20 | 5 | 100% | 1931.12 | 9.07 | 15.21 | 16.75 |
| Ráfaga SPA rutas reales (5 réplicas) | 100 | 25 | 5 | 100% | 2055.5 | 10.99 | 20.05 | 22.6 |
| Scale-Down (5 → 2 réplicas) | 30 | 10 | 2 | 100% | 913.24 | 10.34 | 15.94 | 17.13 |
| Failover bajo carga concurrente | 45 | 15 | 4 | 100% | 2800.25 | 4.72 | 6.35 | 7.06 |
| Estabilidad post-failover (3 réplicas) | 30 | 10 | 3 | 100% | 889.15 | 9.91 | 16.82 | 17.74 |

## Resumen de Casos de Prueba (Vitest Integration)
- **Total:** 5 | **Aprobados:** 5 | **Fallidos:** 0
