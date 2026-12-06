import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  VALID_ISO25010_CHARACTERISTICS,
  VALID_ISO29119_TECHNIQUES,
  validateSutFileAndLine,
  validateDefectProposal,
  validateTestCaseProposal,
} from '../../services/sqa-mcp-server/src/quality-gates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBAPP_ROOT = path.resolve(__dirname, '../../apps/playpal-webapp');

describe('Compuertas Deterministas Anti-Alucinaciones MCP (Caja Blanca — Tarea 3)', () => {
  it('UT-MCP-01: Acepta caso de prueba válido sobre Login.jsx con estándar ISO 29119 y Lista A', () => {
    const res = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Capacidad de interacción',
      technique: 'Transición de Estados',
      baselineCode: 'HU-01..02',
      targetFile: 'src/screens/Login.jsx',
      lineNumber: 107,
    });

    expect(res.valid).toBe(true);
    expect(res.verdict).toBe('ACEPTADA');
  });

  it('UT-MCP-02: Rechaza por alucinación archivo Java inexistente en el repo real', () => {
    const res = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Seguridad',
      technique: 'Partición de Equivalencia',
      baselineCode: 'RNF-2.4.1',
      targetFile: 'src/controllers/ReservationController.java',
      lineNumber: 42,
    });

    expect(res.valid).toBe(false);
    expect(res.verdict).toBe('RECHAZADA_ALUCINACION');
    expect(res.reason).toContain('Archivo inexistente');
  });

  it('UT-MCP-03: Rechaza por alucinación número de línea fuera de rango en App.jsx', () => {
    const res = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Adecuación funcional',
      technique: 'Tabla de Decisión',
      baselineCode: 'HU-03..05',
      targetFile: 'src/App.jsx',
      lineNumber: 999,
    });

    expect(res.valid).toBe(false);
    expect(res.verdict).toBe('RECHAZADA_ALUCINACION');
    expect(res.reason).toContain('fuera de rango');
  });

  it('UT-MCP-04: Rechaza por regla código de trazabilidad inexistente en Lista A', () => {
    const res = validateDefectProposal(WEBAPP_ROOT, {
      code: 'DEF-TEST-01',
      severity: 'Alto',
      linkedBaselineCode: 'HU-99',
      targetFile: 'src/components/custom/Sidebar.jsx',
      lineNumber: 26,
    });

    expect(res.valid).toBe(false);
    expect(res.verdict).toBe('RECHAZADA_REGLA');
    expect(res.reason).toContain('Lista A');
  });

  it('UT-MCP-05 [Caja Blanca — Anti-Traversal]: Bloquea intentos de salir del perímetro del SUT', () => {
    // Prueba la rama de seguridad path.resolve() en validateSutFileAndLine
    const resTraversal = validateSutFileAndLine(WEBAPP_ROOT, '../../package.json', 1);
    expect(resTraversal.valid).toBe(false);
    expect(resTraversal.verdict).toBe('RECHAZADA_REGLA');
    expect(resTraversal.reason).toContain('fuera del perímetro');

    // Prueba la rama de entrada vacía o no string
    const resEmpty = validateSutFileAndLine(WEBAPP_ROOT, '', 1);
    expect(resEmpty.valid).toBe(false);
    expect(resEmpty.verdict).toBe('RECHAZADA_ALUCINACION');
  });

  it('UT-MCP-06 [Caja Blanca — Reglas ISO]: Rechaza característica, técnica, código y severidad inválidos', () => {
    // Rama 1: característica fuera del catálogo ISO/IEC 25010
    const badChar = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Velocidad Mágica',
      technique: 'Partición de Equivalencia',
      baselineCode: 'HU-01..02',
      targetFile: 'src/App.jsx',
      lineNumber: 1,
    });
    expect(badChar.verdict).toBe('RECHAZADA_REGLA');

    // Rama 2: técnica fuera del catálogo ISO/IEC/IEEE 29119
    const badTech = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Flexibilidad',
      technique: 'Prueba Aleatoria Sin Estándar',
      baselineCode: 'RNF-2.1.1',
      targetFile: 'src/App.jsx',
      lineNumber: 1,
    });
    expect(badTech.verdict).toBe('RECHAZADA_REGLA');

    // Rama 3: código de defecto y severidad inválidos en validateDefectProposal
    const badCode = validateDefectProposal(WEBAPP_ROOT, {
      code: 'def_invalido',
      severity: 'Alto',
      linkedBaselineCode: 'RNF-2.1.1',
    });
    expect(badCode.verdict).toBe('RECHAZADA_REGLA');

    const badSeverity = validateDefectProposal(WEBAPP_ROOT, {
      code: 'DEF-ESC-01',
      severity: 'Extrema',
      linkedBaselineCode: 'RNF-2.1.1',
    });
    expect(badSeverity.verdict).toBe('RECHAZADA_REGLA');
  });

  it('UT-MCP-07 [Caja Blanca — Flexibilidad ISO 25010]: Acepta propuesta trazable de Escalabilidad sobre RNF-2.1.1', () => {
    // Verifica que el catálogo interno contempla Flexibilidad y Prueba de Carga y Escalabilidad
    expect(VALID_ISO25010_CHARACTERISTICS).toContain('Flexibilidad');
    expect(VALID_ISO29119_TECHNIQUES).toContain('Prueba de Carga y Escalabilidad');

    const res = validateTestCaseProposal(WEBAPP_ROOT, {
      characteristic: 'Flexibilidad',
      technique: 'Prueba de Carga y Escalabilidad',
      baselineCode: 'RNF-2.1.1',
      targetFile: 'src/App.jsx',
      lineNumber: 18,
    });
    expect(res.valid).toBe(true);
    expect(res.verdict).toBe('ACEPTADA');
  });
});
