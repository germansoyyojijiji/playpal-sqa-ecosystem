-- Esquema de Base de Datos Separada para Métricas SQA de PlayPal (PostgreSQL 16)
-- Cumple con ISO/IEC 15939, IEEE 730 y trazabilidad ClickUp + CI/CD + Gobernanza IA

CREATE TABLE IF NOT EXISTS clickup_tasks (
    task_id VARCHAR(64) PRIMARY KEY,
    list_id VARCHAR(64) NOT NULL,
    name TEXT NOT NULL,
    status VARCHAR(64) NOT NULL,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    priority VARCHAR(32) NOT NULL DEFAULT 'normal',
    assignee_name VARCHAR(120) NOT NULL DEFAULT 'Sin asignar',
    role_sqa VARCHAR(64) NOT NULL DEFAULT 'Equipo SQA',
    sqa_process VARCHAR(32) NOT NULL DEFAULT 'Ejecución',
    iteration SMALLINT NOT NULL DEFAULT 2,
    date_created TIMESTAMPTZ,
    date_updated TIMESTAMPTZ,
    date_closed TIMESTAMPTZ,
    due_date TIMESTAMPTZ,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS baseline_items (
    item_id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(64) NOT NULL,
    name TEXT NOT NULL,
    status VARCHAR(64) NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sqa_defects (
    defect_id VARCHAR(64) PRIMARY KEY,
    code VARCHAR(64) NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(64) NOT NULL,
    is_closed BOOLEAN NOT NULL DEFAULT FALSE,
    severity VARCHAR(32) NOT NULL DEFAULT 'Medio',
    detection_phase VARCHAR(32) NOT NULL DEFAULT 'DINAMICA',
    linked_baseline_code VARCHAR(64),
    date_created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    date_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    date_closed TIMESTAMPTZ,
    resolution_hours NUMERIC(10, 2),
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ci_pipeline_runs (
    id SERIAL PRIMARY KEY,
    run_source VARCHAR(64) NOT NULL,
    branch VARCHAR(128) NOT NULL DEFAULT 'main',
    commit_sha VARCHAR(64) NOT NULL DEFAULT 'local',
    sut_loc INT NOT NULL DEFAULT 1188,
    eslint_errors INT NOT NULL DEFAULT 0,
    eslint_warnings INT NOT NULL DEFAULT 0,
    quality_gate VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
    unit_total INT NOT NULL DEFAULT 0,
    unit_passed INT NOT NULL DEFAULT 0,
    e2e_total INT NOT NULL DEFAULT 0,
    e2e_passed INT NOT NULL DEFAULT 0,
    docker_replicas_max INT NOT NULL DEFAULT 3,
    availability_pct NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
    p95_latency_ms NUMERIC(8, 2) NOT NULL DEFAULT 0.00,
    failover_passed BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_governance_logs (
    id SERIAL PRIMARY KEY,
    sqa_process VARCHAR(32) NOT NULL,
    agent_name VARCHAR(80) NOT NULL,
    mcp_tool VARCHAR(80) NOT NULL DEFAULT 'hitl_manual',
    artifact_ref VARCHAR(128) NOT NULL,
    proposal_summary TEXT NOT NULL,
    verdict VARCHAR(32) NOT NULL CHECK (
        verdict IN ('ACEPTADA', 'ACEPTADA_CON_AJUSTE', 'RECHAZADA_ALUCINACION', 'RECHAZADA_REGLA')
    ),
    is_rejected BOOLEAN NOT NULL DEFAULT FALSE,
    rejection_reason TEXT NOT NULL DEFAULT '',
    reviewer_role VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS realtime_events (
    id SERIAL PRIMARY KEY,
    event_source VARCHAR(64) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL DEFAULT '',
    summary TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clickup_tasks_role ON clickup_tasks(role_sqa);
CREATE INDEX IF NOT EXISTS idx_clickup_tasks_process ON clickup_tasks(sqa_process);
CREATE INDEX IF NOT EXISTS idx_sqa_defects_closed ON sqa_defects(is_closed);
CREATE INDEX IF NOT EXISTS idx_realtime_events_created ON realtime_events(created_at DESC);

-- Vista 1: Resumen Ejecutivo (lista para Power BI y tarjetas KPI)
CREATE OR REPLACE VIEW v_kpi_resumen_ejecutivo AS
WITH t_stats AS (
    SELECT
        COUNT(*) FILTER (WHERE iteration = 2) AS total_tareas_iter2,
        COUNT(*) FILTER (WHERE iteration = 2 AND is_completed) AS tareas_completadas_iter2,
        COUNT(*) AS total_tareas_global,
        COUNT(*) FILTER (WHERE is_completed) AS tareas_completadas_global,
        COUNT(*) FILTER (WHERE iteration = 2 AND NOT is_completed AND due_date IS NOT NULL AND due_date < NOW()) AS tareas_vencidas_iter2,
        COUNT(*) FILTER (WHERE iteration = 2 AND NOT is_completed) AS tareas_pendientes_iter2
    FROM clickup_tasks
),
d_stats AS (
    SELECT
        COUNT(*) AS total_defectos,
        COUNT(*) FILTER (WHERE NOT is_closed) AS defectos_abiertos,
        COUNT(*) FILTER (WHERE is_closed) AS defectos_cerrados,
        COALESCE(ROUND(AVG(resolution_hours) FILTER (WHERE is_closed), 2), 0.00) AS mttr_horas,
        COALESCE(
            ROUND(
                (COUNT(*) FILTER (WHERE detection_phase IN ('ESTATICA_DOC', 'ESTATICA_CODIGO')) * 100.0)
                / NULLIF(COUNT(*), 0),
                2
            ),
            0.00
        ) AS dre_pct,
        COALESCE(
            ROUND(
                AVG(EXTRACT(EPOCH FROM (NOW() - date_created)) / 3600.0) FILTER (WHERE NOT is_closed),
                2
            ),
            0.00
        ) AS edad_promedio_defectos_abiertos_h,
        COUNT(*) FILTER (WHERE linked_baseline_code IS NOT NULL AND BTRIM(linked_baseline_code) <> '') AS defectos_con_trazabilidad,
        COALESCE(
            ROUND(
                (COUNT(*) FILTER (WHERE linked_baseline_code IS NOT NULL AND BTRIM(linked_baseline_code) <> '') * 100.0)
                / NULLIF(COUNT(*), 0),
                2
            ),
            0.00
        ) AS cobertura_trazabilidad_pct
    FROM sqa_defects
),
ci_latest AS (
    SELECT
        sut_loc,
        availability_pct,
        p95_latency_ms
    FROM ci_pipeline_runs
    ORDER BY created_at DESC, id DESC
    LIMIT 1
),
ai_stats AS (
    SELECT
        COUNT(*) AS total_propuestas_ia,
        COUNT(*) FILTER (WHERE is_rejected) AS rechazos_ia
    FROM ai_governance_logs
)
SELECT
    t.total_tareas_iter2,
    t.tareas_completadas_iter2,
    COALESCE(ROUND((t.tareas_completadas_iter2 * 100.0) / NULLIF(t.total_tareas_iter2, 0), 2), 0.00) AS avance_iter2_pct,
    t.total_tareas_global,
    t.tareas_completadas_global,
    COALESCE(ROUND((t.tareas_completadas_global * 100.0) / NULLIF(t.total_tareas_global, 0), 2), 0.00) AS avance_global_pct,
    d.total_defectos,
    d.defectos_abiertos,
    d.defectos_cerrados,
    COALESCE(ROUND(c.sut_loc / 1000.0, 3), 1.188) AS sut_kloc,
    COALESCE(
        ROUND(d.total_defectos::NUMERIC / NULLIF(COALESCE(c.sut_loc / 1000.0, 1.188), 0), 2),
        0.00
    ) AS densidad_defectos_kloc,
    d.mttr_horas,
    d.dre_pct,
    COALESCE(c.availability_pct, 100.00) AS disponibilidad_docker_pct,
    COALESCE(c.p95_latency_ms, 0.00) AS latencia_p95_ms,
    a.total_propuestas_ia,
    a.rechazos_ia,
    COALESCE(ROUND((a.rechazos_ia * 100.0) / NULLIF(a.total_propuestas_ia, 0), 2), 0.00) AS tasa_rechazo_ia_pct,
    d.edad_promedio_defectos_abiertos_h,
    COALESCE(ROUND((d.edad_promedio_defectos_abiertos_h / 24.0), 2), 0.00) AS edad_promedio_defectos_abiertos_dias,
    d.defectos_con_trazabilidad,
    d.cobertura_trazabilidad_pct,
    t.tareas_vencidas_iter2,
    t.tareas_pendientes_iter2,
    COALESCE(ROUND((t.tareas_vencidas_iter2 * 100.0) / NULLIF(t.total_tareas_iter2, 0), 2), 0.00) AS tasa_vencidas_iter2_pct
FROM t_stats t
CROSS JOIN d_stats d
CROSS JOIN ai_stats a
LEFT JOIN ci_latest c ON TRUE;
-- Vista 2: Avance vs. Plan por Rol y Responsable
CREATE OR REPLACE VIEW v_avance_por_rol AS
SELECT
    role_sqa,
    assignee_name,
    COUNT(*) AS total_global,
    COUNT(*) FILTER (WHERE is_completed) AS completadas_global,
    COUNT(*) FILTER (WHERE iteration = 2) AS total_iter2,
    COUNT(*) FILTER (WHERE iteration = 2 AND is_completed) AS completadas_iter2,
    COUNT(*) FILTER (WHERE iteration = 2 AND status = 'en curso') AS en_curso_iter2,
    COUNT(*) FILTER (WHERE iteration = 2 AND status = 'pendiente') AS pendientes_iter2,
    COALESCE(
        ROUND(
            (COUNT(*) FILTER (WHERE iteration = 2 AND is_completed) * 100.0)
            / NULLIF(COUNT(*) FILTER (WHERE iteration = 2), 0),
            2
        ),
        0.00
    ) AS avance_iter2_pct
FROM clickup_tasks
GROUP BY role_sqa, assignee_name
ORDER BY avance_iter2_pct DESC, total_iter2 DESC;

-- Vista 3: Trazabilidad de Defectos (Lista B <-> Lista A)
CREATE OR REPLACE VIEW v_defectos_trazabilidad AS
SELECT
    d.defect_id,
    d.code,
    d.name,
    d.status,
    d.is_closed,
    d.severity,
    d.detection_phase,
    d.linked_baseline_code,
    b.name AS baseline_item_name,
    d.date_created,
    d.date_updated,
    d.date_closed,
    d.resolution_hours,
    CASE
        WHEN d.is_closed THEN COALESCE(d.resolution_hours, 0.00)
        ELSE ROUND(EXTRACT(EPOCH FROM (NOW() - d.date_created)) / 3600.0, 2)
    END AS edad_o_resolucion_horas
FROM sqa_defects d
LEFT JOIN baseline_items b ON d.linked_baseline_code = b.code
ORDER BY d.is_closed ASC, d.date_created DESC;

-- Vista 4: Cobertura de los 6 Procesos de Gestión SQA
CREATE OR REPLACE VIEW v_procesos_gestion_sqa AS
WITH procesos(sqa_process, orden, responsable_principal) AS (
    VALUES
        ('Planificación', 1, 'Líder General'),
        ('Dirección', 2, 'Líder General'),
        ('Ejecución', 3, 'Todos los roles'),
        ('Monitoreo', 4, 'Líder General + Métricas'),
        ('Control', 5, 'Líder General'),
        ('Evaluación', 6, 'Escriba / Auditor')
)
SELECT
    p.orden,
    p.sqa_process,
    p.responsable_principal,
    COUNT(t.task_id) AS total_tareas,
    COUNT(t.task_id) FILTER (WHERE t.is_completed) AS tareas_completadas,
    COUNT(t.task_id) FILTER (WHERE t.iteration = 2) AS tareas_iter2,
    COUNT(t.task_id) FILTER (WHERE t.iteration = 2 AND t.is_completed) AS completadas_iter2,
    COALESCE(
        ROUND(
            (COUNT(t.task_id) FILTER (WHERE t.is_completed) * 100.0)
            / NULLIF(COUNT(t.task_id), 0),
            2
        ),
        0.00
    ) AS progreso_pct,
    (SELECT COUNT(*) FROM ai_governance_logs g WHERE g.sqa_process = p.sqa_process) AS interacciones_ia
FROM procesos p
LEFT JOIN clickup_tasks t ON t.sqa_process = p.sqa_process
GROUP BY p.orden, p.sqa_process, p.responsable_principal
ORDER BY p.orden;

-- Vista 5: Auditoría y Tasa de Rechazo de IA
CREATE OR REPLACE VIEW v_auditoria_ia AS
SELECT
    sqa_process,
    agent_name,
    COUNT(*) AS total_propuestas,
    COUNT(*) FILTER (WHERE verdict = 'ACEPTADA') AS aceptadas,
    COUNT(*) FILTER (WHERE verdict = 'ACEPTADA_CON_AJUSTE') AS aceptadas_con_ajuste,
    COUNT(*) FILTER (WHERE is_rejected) AS rechazadas,
    COALESCE(ROUND((COUNT(*) FILTER (WHERE is_rejected) * 100.0) / NULLIF(COUNT(*), 0), 2), 0.00) AS tasa_rechazo_pct
FROM ai_governance_logs
GROUP BY sqa_process, agent_name
ORDER BY tasa_rechazo_pct DESC, total_propuestas DESC;
