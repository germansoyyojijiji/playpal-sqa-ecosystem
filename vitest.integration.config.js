import { defineConfig } from 'vitest/config';

/**
 * Configuración separada de Vitest para pruebas de integración y caja negra de escalabilidad.
 * Permite ejecutar `npm run test:integration` sin ralentizar `npm run test:unit`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.js'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    reporters: ['default', 'json'],
    outputFile: './reports/integration-scalability-report.json',
  },
});
