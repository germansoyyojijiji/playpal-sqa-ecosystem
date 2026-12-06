const liveBadge = document.getElementById('liveBadge');
const liveText = document.getElementById('liveText');
const lastSyncLabel = document.getElementById('lastSyncLabel');
const syncNowBtn = document.getElementById('syncNowBtn');

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtTime(iso) {
  if (!iso) return '--';
  try {
    return new Date(iso).toLocaleString('es-VE', { hour12: false });
  } catch {
    return iso;
  }
}

function severityPill(sev) {
  const s = String(sev || '').toLowerCase();
  if (s.includes('crít') || s.includes('crit')) return `<span class="pill danger">${esc(sev)}</span>`;
  if (s.includes('alto')) return `<span class="pill warn">${esc(sev)}</span>`;
  return `<span class="pill info">${esc(sev)}</span>`;
}

function statusPill(status, isClosed) {
  if (isClosed) return `<span class="pill ok">${esc(status)}</span>`;
  if (String(status).toLowerCase().includes('correcci')) return `<span class="pill warn">${esc(status)}</span>`;
  return `<span class="pill danger">${esc(status)}</span>`;
}

function renderDashboard(data) {
  const k = data.kpis || {};
  lastSyncLabel.textContent = `Último sync: ${fmtTime(data.lastSyncAt || data.generatedAt)}`;

  document.getElementById('kpi-avance-val').textContent = `${k.avance_iter2_pct ?? 0}%`;
  document.getElementById('kpi-avance-global').textContent = `Global: ${k.avance_global_pct ?? 0}%`;
  document.getElementById('kpi-avance-sub').textContent = `${k.tareas_completadas_iter2 ?? 0} / ${k.total_tareas_iter2 ?? 0} tareas Iter. 2 completadas`;

  document.getElementById('kpi-densidad-val').textContent = `${k.densidad_defectos_kloc ?? 0}`;
  document.getElementById('kpi-kloc-pill').textContent = `${k.sut_kloc ?? 1.188} KLOC`;
  document.getElementById('kpi-densidad-sub').textContent = `${k.total_defectos ?? 0} defectos totales / ${k.sut_kloc ?? 1.188} KLOC`;

  document.getElementById('kpi-mttr-val').textContent = `${k.mttr_horas ?? 0} h`;
  const abiertos = Number(k.defectos_abiertos ?? 0);
  const abiertosPill = document.getElementById('kpi-abiertos-pill');
  abiertosPill.textContent = `${abiertos} abiertos`;
  abiertosPill.className = `pill ${abiertos > 0 ? 'warn' : 'ok'}`;
  document.getElementById('kpi-mttr-sub').textContent = `${k.defectos_cerrados ?? 0} cerrados · Tiempo medio de resolución`;

  document.getElementById('kpi-dre-val').textContent = `${k.dre_pct ?? 0}%`;

  document.getElementById('kpi-docker-val').textContent = `${k.disponibilidad_docker_pct ?? 100}%`;
  document.getElementById('kpi-docker-sub').textContent = `Latencia P95: ${k.latencia_p95_ms ?? 0} ms`;

  document.getElementById('kpi-ia-val').textContent = `${k.tasa_rechazo_ia_pct ?? 0}%`;
  document.getElementById('kpi-ia-pill').textContent = `${k.rechazos_ia ?? 0} rechazos`;
  document.getElementById('kpi-ia-sub').textContent = `${k.total_propuestas_ia ?? 0} propuestas auditadas (HITL)`;

  // MET-PRD-04: Edad promedio defectos abiertos
  const edadH = Number(k.edad_promedio_defectos_abiertos_h ?? 0);
  const edadD = Number(k.edad_promedio_defectos_abiertos_dias ?? 0);
  document.getElementById('kpi-aging-val').textContent = `${edadH} h`;
  const agingPill = document.getElementById('kpi-aging-pill');
  agingPill.textContent = edadH > 72 ? 'Alerta > 72h' : 'MET-PRD-04';
  agingPill.className = `pill ${edadH > 72 ? 'danger' : edadH > 24 ? 'warn' : 'ok'}`;
  document.getElementById('kpi-aging-sub').textContent = `${edadD} días promedio · ${k.defectos_abiertos ?? 0} abiertos`;

  // MET-PRC-04: Cobertura de trazabilidad defecto-línea base
  const traza = Number(k.cobertura_trazabilidad_pct ?? 0);
  document.getElementById('kpi-traza-val').textContent = `${traza}%`;
  const trazaPill = document.getElementById('kpi-traza-pill');
  trazaPill.textContent = traza === 100 ? '100% trazado' : 'MET-PRC-04';
  trazaPill.className = `pill ${traza === 100 ? 'ok' : traza >= 80 ? 'warn' : 'danger'}`;
  document.getElementById('kpi-traza-sub').textContent = `${k.defectos_con_trazabilidad ?? 0} / ${k.total_defectos ?? 0} defectos con traza (Lista B ↔ A)`;

  // MET-PRY-05: Tasa tareas vencidas Iteración 2
  const vencPct = Number(k.tasa_vencidas_iter2_pct ?? 0);
  document.getElementById('kpi-vencidas-val').textContent = `${vencPct}%`;
  const vencPill = document.getElementById('kpi-vencidas-pill');
  vencPill.textContent = vencPct === 0 ? 'Al día' : 'MET-PRY-05';
  vencPill.className = `pill ${vencPct === 0 ? 'ok' : vencPct > 20 ? 'danger' : 'warn'}`;
  document.getElementById('kpi-vencidas-sub').textContent = `${k.tareas_vencidas_iter2 ?? 0} vencidas / ${k.tareas_pendientes_iter2 ?? 0} pendientes Iter. 2`;

  // 6 Procesos SQA
  const procEl = document.getElementById('procesosGrid');
  procEl.innerHTML = (data.procesosSqa || [])
    .map(
      (p) => `
      <div class="proc-card">
        <div class="proc-title">${esc(p.orden)}. ${esc(p.sqa_process)}</div>
        <div class="proc-owner">${esc(p.responsable_principal)}</div>
        <div class="proc-metrics">
          <span>${esc(p.tareas_completadas)}/${esc(p.total_tareas)} tareas</span>
          <strong>${esc(p.progreso_pct)}%</strong>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Number(p.progreso_pct || 0)}%"></div></div>
        <div class="proc-owner" style="margin-top:0.35rem;margin-bottom:0">IA auditada: ${esc(p.interacciones_ia)} evento(s)</div>
      </div>`
    )
    .join('');

  // Avance por Rol
  const rolesEl = document.getElementById('rolesBars');
  rolesEl.innerHTML = (data.avancePorRol || [])
    .map(
      (r) => `
      <div class="role-row">
        <div class="role-top">
          <strong>${esc(r.role_sqa)} · ${esc(r.assignee_name)}</strong>
          <span>Iter.2: ${esc(r.completadas_iter2)}/${esc(r.total_iter2)} (<strong>${esc(r.avance_iter2_pct)}%</strong>) · Global: ${esc(r.completadas_global)}/${esc(r.total_global)}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Number(r.avance_iter2_pct || 0)}%"></div></div>
      </div>`
    )
    .join('');

  // Defectos Lista B <-> Lista A
  const defBody = document.getElementById('defectsBody');
  defBody.innerHTML = (data.defectos || [])
    .map(
      (d) => `
      <tr>
        <td><code>${esc(d.code)}</code></td>
        <td>${esc(d.name)}</td>
        <td>${severityPill(d.severity)}</td>
        <td><span class="tag">${esc(d.detection_phase)}</span></td>
        <td>${d.linked_baseline_code ? `<code>${esc(d.linked_baseline_code)}</code>` : '--'}</td>
        <td>${statusPill(d.status, d.is_closed)}</td>
        <td>${esc(d.edad_o_resolucion_horas ?? 0)} h</td>
      </tr>`
    )
    .join('');

  // Auditoría IA
  const aiBody = document.getElementById('aiAuditBody');
  aiBody.innerHTML = (data.auditoriaIa || [])
    .map(
      (a) => `
      <tr>
        <td>${esc(a.sqa_process)}</td>
        <td>${esc(a.agent_name)}</td>
        <td>${esc(a.total_propuestas)}</td>
        <td>${esc(a.rechazadas)}</td>
        <td><strong>${esc(a.tasa_rechazo_pct)}%</strong></td>
      </tr>`
    )
    .join('');

  const aiLogsEl = document.getElementById('aiLogsList');
  aiLogsEl.innerHTML = (data.recentLogsIa || [])
    .slice(0, 6)
    .map(
      (l) => `
      <li>
        <div class="event-meta">
          <span><strong>${esc(l.verdict)}</strong> · ${esc(l.agent_name)}</span>
          <span>${esc(l.reviewer_role)}</span>
        </div>
        <div>${esc(l.proposal_summary)}</div>
      </li>`
    )
    .join('');

  // Eventos en tiempo real
  const eventsEl = document.getElementById('eventsFeed');
  eventsEl.innerHTML = (data.recentEvents || [])
    .map(
      (ev, idx) => `
      <li class="${idx === 0 ? 'flash' : ''}">
        <div class="event-meta">
          <span><strong>${esc(ev.event_source)}</strong> · ${esc(ev.event_type)}</span>
          <span>${fmtTime(ev.created_at)}</span>
        </div>
        <div>${esc(ev.summary)}</div>
      </li>`
    )
    .join('');

  // Ejecuciones CI/CD
  const ciEl = document.getElementById('ciRunsList');
  ciEl.innerHTML = (data.ciRuns || []).length
    ? data.ciRuns
        .slice(0, 4)
        .map(
          (c) => `
          <div class="ci-chip">
            <span><strong>${esc(c.run_source)}</strong> (<code>${esc(c.commit_sha)}</code>)</span>
            <span>Unit: ${esc(c.unit_passed)}/${esc(c.unit_total)} · E2E: ${esc(c.e2e_passed)}/${esc(c.e2e_total)}</span>
            <span>Docker: ${esc(c.availability_pct)}% (P95 ${esc(c.p95_latency_ms)} ms)</span>
          </div>`
        )
        .join('')
    : '<div class="ci-chip">Sin corridas CI/CD registradas aún en PostgreSQL.</div>';
}

async function fetchSnapshot() {
  const res = await fetch('/api/metrics/dashboard');
  if (res.ok) {
    renderDashboard(await res.json());
  }
}

function connectSse() {
  const es = new EventSource('/api/stream');
  es.addEventListener('open', () => {
    liveBadge.classList.remove('connecting');
    liveText.textContent = 'EN VIVO (PostgreSQL 16 + SSE)';
  });
  es.addEventListener('snapshot', (e) => {
    liveBadge.classList.remove('connecting');
    liveText.textContent = 'EN VIVO (PostgreSQL 16 + SSE)';
    renderDashboard(JSON.parse(e.data));
  });
  es.addEventListener('metrics_update', (e) => {
    const payload = JSON.parse(e.data);
    if (payload.dashboard) {
      renderDashboard(payload.dashboard);
    }
  });
  es.addEventListener('error', () => {
    liveBadge.classList.add('connecting');
    liveText.textContent = 'Reconectando SSE...';
  });
}

syncNowBtn.addEventListener('click', async () => {
  syncNowBtn.disabled = true;
  syncNowBtn.textContent = 'Sincronizando...';
  try {
    await fetch('/api/sync/clickup', { method: 'POST' });
    await fetchSnapshot();
  } finally {
    syncNowBtn.disabled = false;
    syncNowBtn.textContent = 'Sincronizar ClickUp Ahora';
  }
});

fetchSnapshot();
connectSse();
