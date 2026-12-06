# Evidencia Técnica — Tarea 1: Entorno Docker Escalable y Pipeline CI/CD (PlayPal)

- **Fecha de ejecución:** 2026-12-06T18:30:45.820Z
- **Punto de entrada balanceado:** `http://localhost:8080` (`playpal-nginx-lb`)

## 1. Escalabilidad Horizontal (Docker Compose + Nginx Dynamic DNS)

| Escenario | Peticiones | Réplicas distintas | Disponibilidad | Latencia prom. (ms) | P95 (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Clúster base (3 réplicas) | 30 | 3 | 100% | 0.9 | 1.8 |
| Escalado en caliente (5 réplicas) | 50 | 5 | 100% | 2.19 | 4.74 |
| Failover (caída de `090d373731a1`) | 20 | 4 | 100% | 3.17 | 5.28 |
| Restauración (3 réplicas) | 15 | 3 | 100% | 3.21 | 7.88 |

### Distribución de carga verificada (5 réplicas)
```json
{
  "090d373731a1": 10,
  "ad1cea2e30f3": 10,
  "b281df0cd689": 10,
  "acda2d2cc94e": 10,
  "0c3fd1880684": 10
}
```

## 2. Auditoría Estática del SUT (ESLint)
- **Estado Quality Gate:** `FAILED_QUALITY_GATE` (9 errores, 7 warnings en 21 archivos)
  - `src/components/custom/3dCanvasBalls.jsx`: 0 errores, 6 warnings (react-refresh/only-export-components, react-hooks/exhaustive-deps)
  - `src/components/custom/BallCanvas.jsx`: 1 errores, 1 warnings (react-hooks/exhaustive-deps, no-unused-vars)
  - `src/components/custom/SearchFilter.jsx`: 6 errores, 0 warnings (no-unused-vars)
  - `src/components/custom/Sidebar.jsx`: 1 errores, 0 warnings (no-unused-vars)
  - `src/screens/Login.jsx`: 1 errores, 0 warnings (no-unused-vars)

## 3. Pruebas Unitarias (Vitest + React Testing Library)
- **Total:** 17 | **Pasaron:** 17 | **Fallaron:** 0

## 4. Pruebas E2E contra el Balanceador (Playwright)
- **Pasaron:** 6 | **Fallaron:** 0 | **Omitidas:** 0
