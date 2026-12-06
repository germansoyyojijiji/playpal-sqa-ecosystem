# Evidencia de Pruebas Caja Negra — Escalabilidad (ISO/IEC 25010: Flexibilidad)

- **Fecha de ejecución:** 2026-12-06T18:30:49.546Z
- **Estándar aplicado:** ISO/IEC 25010 (Flexibilidad -> Escalabilidad) + ISO/IEC/IEEE 29119-4 (Caja Negra)
- **Punto de entrada balanceado:** `http://localhost:8080`
- **Monitor de métricas (puerto 3001):** `http://localhost:3001` (envío: `OK HTTP 201`)

## Resultados Comparativos por Escenario

| Escenario | Peticiones | Concurrencia | Réplicas activas | Disponibilidad | Throughput (req/s) | Prom. (ms) | P95 (ms) | P99 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Scale-Up (1 réplica) | 30 | 10 | 1 | 100% | 1203.85 | 7.33 | 12.9 | 13.44 |
| Scale-Up (3 réplicas) | 45 | 15 | 3 | 100% | 1270.11 | 10.92 | 17.46 | 17.88 |
| Scale-Up (5 réplicas) | 60 | 20 | 5 | 100% | 1551.19 | 11.71 | 17.86 | 18.85 |
| Ráfaga SPA rutas reales (5 réplicas) | 100 | 25 | 5 | 100% | 1554.97 | 15.07 | 31.58 | 33.72 |
| Scale-Down (5 → 2 réplicas) | 30 | 10 | 2 | 100% | 947.57 | 9.7 | 15.26 | 15.27 |
| Failover bajo carga concurrente | 45 | 15 | 4 | 100% | 2516.78 | 5.47 | 8.14 | 8.81 |
| Estabilidad post-failover (3 réplicas) | 30 | 10 | 3 | 100% | 1067.24 | 8.52 | 13.18 | 14.02 |

## Resumen de Casos de Prueba (Vitest Integration)
- **Total:** 5 | **Aprobados:** 5 | **Fallidos:** 0
