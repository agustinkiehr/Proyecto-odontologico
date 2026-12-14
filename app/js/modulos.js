// =========================================================================
// ODONTOS · MÓDULOS OPERATIVOS (ex patch v3.7, ahora parte fija de la app)
// Suma: 1) Gestión completa de Turnos (Editar/Reprogramar/Ausente/Eliminar)
//       2) Cobro independiente de Saldos/Entregas (sin ensuciar Historia Clínica)
//       3) Armador real de Presupuestos por Ítems (Descuento + PDF + WhatsApp)
//       4) PIN de 4 dígitos para proteger Dirección Médica y Caja
// =========================================================================

(function initOdontOSv37() {
  // 1. Inyectar Modales Nuevos en el DOM al cargar
  const modalsHtml = `
    <!-- Modal 1: Gestión de Turno Existente (Editar, Reprogramar, Ausente, Borrar) -->
    <div id="modal-edit-turno" class="modal-backdrop hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
        <div class="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div>
            <span class="text-[10px] uppercase tracking-wider text-blue-300 font-bold">Gestión de Turno</span>
            <h3 id="et-patient-title" class="font-bold text-base">—</h3>
          </div>
          <button onclick="closeModal('modal-edit-turno')" class="text-slate-400 hover:text-white text-lg">✕</button>
        </div>

        <form onsubmit="saveEditedAppointment(event)" class="p-6 space-y-4 text-sm">
          <input type="hidden" id="et-id" />

          <!-- Botonera rápida de acceso directo -->
          <div class="flex flex-wrap gap-2 pb-3 border-b border-slate-100">
            <button type="button" onclick="jumpFromApptToPatient()" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">
              🦷 Abrir Ficha y Odontograma
            </button>
            <a id="et-wa-btn" href="#" target="_blank" class="px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-semibold">
              📲 Recordar por WhatsApp
            </a>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label class="block font-medium text-slate-700 mb-1">Fecha</label>
              <input type="date" id="et-date" required class="w-full border border-slate-200 rounded-lg px-3 py-2" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="block font-medium text-slate-700 mb-1">Hora</label>
                <input type="time" id="et-time" required class="w-full border border-slate-200 rounded-lg px-2.5 py-2" />
              </div>
              <div>
                <label class="block font-medium text-slate-700 mb-1">Duración</label>
                <select id="et-duration" class="w-full border border-slate-200 rounded-lg px-2 py-2 bg-white">
                  <option value="20">20m</option>
                  <option value="30">30m</option>
                  <option value="45">45m</option>
                  <option value="60">1h</option>
                  <option value="90">1h 30m</option>
                  <option value="120">2h</option>
                </select>
              </div>
            </div>

            <div>
              <label class="block font-medium text-slate-700 mb-1">Sillón Físico</label>
              <select id="et-chair" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
                <option value="Sillón 1">Sillón 1 · Principal</option>
                <option value="Sillón 2">Sillón 2 · Cirugía / Implantes</option>
                <option value="Sillón 3">Sillón 3 · Especialidades</option>
              </select>
            </div>

            <div>
              <label class="block font-medium text-slate-700 mb-1">Estado de Asistencia</label>
              <select id="et-status" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white font-semibold">
                <option value="confirmado">🔵 Confirmado / En agenda</option>
                <option value="en_sala">🟡 Llegó · En sala de espera</option>
                <option value="atendido">🟢 Atendido en sillón</option>
                <option value="ausente">🔴 Ausente sin aviso</option>
                <option value="cancelado">⚪ Cancelado / A reprogramar</option>
              </select>
            </div>

            <div>
              <label class="block font-medium text-slate-700 mb-1">Profesional</label>
              <select id="et-doctor" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white"></select>
            </div>

            <div>
              <label class="block font-medium text-slate-700 mb-1">Semáforo Laboratorio</label>
              <select id="et-lab" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
                <option value="no_aplica">No requiere laboratorio</option>
                <option value="en_clinica">🟢 Recibido en clínica</option>
                <option value="pendiente">🟠 Pendiente en protésico</option>
              </select>
            </div>

            <div class="sm:col-span-2">
              <label class="block font-medium text-slate-700 mb-1">Práctica / Tarea</label>
              <input type="text" id="et-task" required class="w-full border border-slate-200 rounded-lg px-3 py-2" />
            </div>
          </div>

          <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <button type="button" onclick="deleteAppointmentConfirm()" class="px-3 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-semibold">
              🗑️ Eliminar turno
            </button>
            <div class="flex gap-2">
              <button type="button" onclick="closeModal('modal-edit-turno')" class="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs">Cerrar</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Guardar cambios</button>
            </div>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal 2: Cobrar Saldo / Entrega a Cuenta (Separado de Evolución Médica) -->
    <div id="modal-cobrar-saldo" class="modal-backdrop hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
        <div class="px-6 py-4 bg-emerald-700 text-white flex items-center justify-between">
          <div>
            <span class="text-[10px] uppercase tracking-wider text-emerald-200 font-bold">Recepción y Caja</span>
            <h3 class="font-bold text-base">💵 Cobrar Saldo / Entrega a Cuenta</h3>
          </div>
          <button onclick="closeModal('modal-cobrar-saldo')" class="text-emerald-100 hover:text-white text-lg">✕</button>
        </div>

        <form onsubmit="submitStandalonePayment(event)" class="p-6 space-y-3.5 text-xs">
          <div id="cs-patient-summary" class="p-3 rounded-xl bg-slate-50 border border-slate-200"></div>

          <div>
            <label class="block font-medium text-slate-700 mb-1">Monto que abona hoy ($ ARS)</label>
            <input type="number" id="cs-amount" required min="100" step="500" class="w-full border border-emerald-300 bg-emerald-50/40 rounded-xl px-3.5 py-2.5 text-base font-bold text-emerald-950" />
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-medium text-slate-700 mb-1">Medio de pago</label>
              <select id="cs-method" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
                <option>Efectivo</option>
                <option>Transferencia</option>
                <option>MercadoPago</option>
                <option>Tarjeta Débito/Crédito</option>
              </select>
            </div>
            <div>
              <label class="block font-medium text-slate-700 mb-1">Profesional que devenga</label>
              <select id="cs-doctor" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white"></select>
            </div>
          </div>

          <div>
            <label class="block font-medium text-slate-700 mb-1">Concepto administrativo (no ensucia evolución médica)</label>
            <input type="text" id="cs-concept" placeholder="Ej: Cancelación saldo pendiente corona p.16 / Cuota 2" required class="w-full border border-slate-200 rounded-lg px-3 py-2" />
            <p class="text-[11px] text-slate-400 mt-1">Nota: Como el laboratorio ya se descontó en la sesión inicial, este cobro devenga limpio sin duplicar descuento de laboratorio.</p>
          </div>

          <div class="pt-2 flex justify-end gap-2">
            <button type="button" onclick="closeModal('modal-cobrar-saldo')" class="px-4 py-2 rounded-xl border border-slate-200 text-slate-600">Cancelar</button>
            <button type="submit" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs">Registrar cobro en Caja</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal 3: Configurar / Ingresar PIN de Dirección Médica -->
    <div id="modal-pin" class="modal-backdrop hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xs w-full p-6 space-y-4 text-center">
        <div class="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center mx-auto text-lg">🔐</div>
        <div>
          <h3 id="pin-modal-title" class="font-bold text-sm text-slate-900">PIN de Dirección Médica</h3>
          <p id="pin-modal-desc" class="text-xs text-slate-500 mt-0.5">Ingresá tu clave de 4 dígitos para desbloquear Caja y Aranceles.</p>
        </div>
        <input type="password" id="pin-input" maxlength="4" inputmode="numeric" placeholder="••••" class="w-36 mx-auto block text-center tracking-[0.5em] text-xl font-bold border border-slate-300 rounded-xl py-2 focus:outline-none focus:ring-2 focus:ring-blue-600" />
        <div class="flex gap-2 justify-center pt-1">
          <button onclick="cancelPinModal()" class="px-4 py-2 rounded-xl border border-slate-200 text-xs text-slate-600">Cancelar</button>
          <button onclick="confirmPinModal()" class="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">Confirmar</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalsHtml);

  // Agregar botón de candado PIN al lado del selector de rol en el Header
  const roleSel = document.getElementById('role-selector');
  if (roleSel && roleSel.parentElement) {
    const pinBtn = document.createElement('button');
    pinBtn.id = 'btn-config-pin';
    pinBtn.type = 'button';
    pinBtn.onclick = () => openPinSetup();
    pinBtn.className = 'text-xs px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600';
    pinBtn.title = 'Configurar PIN de 4 dígitos para bloquear modo Secretaría';
    pinBtn.textContent = '🔐 PIN';
    roleSel.parentElement.insertBefore(pinBtn, roleSel.nextSibling);
  }
})();

// =========================================================================
// 1. GESTIÓN COMPLETA DE TURNOS EN AGENDA (EDITAR / AUSENTE / BORRAR)
// =========================================================================
window.openEditTurnoModal = function(apptId) {
  const ap = state.appointments.find(a => a.id === apptId);
  if (!ap) return;
  const pt = getPatientById(ap.patientId);

  document.getElementById('et-id').value = ap.id;
  document.getElementById('et-patient-title').textContent = pt ? `${pt.name} (${pt.insurance})` : 'Turno agendado';
  document.getElementById('et-date').value = ap.date || TODAY_ISO;
  document.getElementById('et-time').value = ap.time || '10:00';
  document.getElementById('et-duration').value = String(ap.duration || 60);
  document.getElementById('et-chair').value = ap.chair || 'Sillón 1';
  document.getElementById('et-status').value = ap.status || 'confirmado';
  document.getElementById('et-doctor').innerHTML = state.team.map(d => `<option value="${d.name}" ${d.name === ap.doctor ? 'selected' : ''}>${d.name}</option>`).join('');
  document.getElementById('et-lab').value = ap.labStatus || 'no_aplica';
  document.getElementById('et-task').value = ap.task || '';

  if (pt) {
    const msg = `Hola ${pt.name.split(' ')[0]}! Te recordamos tu turno en ${state.clinicProfile.name} el ${ap.date} a las ${ap.time} hs con ${ap.doctor} (${ap.task}). Confirmar recepción por favor.`;
    document.getElementById('et-wa-btn').href = `https://wa.me/${pt.phone}?text=${encodeURIComponent(msg)}`;
  }
  openModal('modal-edit-turno');
};

window.jumpFromApptToPatient = function() {
  const id = document.getElementById('et-id').value;
  const ap = state.appointments.find(a => a.id === id);
  closeModal('modal-edit-turno');
  if (ap) openPatientDetail(ap.patientId, 'odontograma');
};

window.saveEditedAppointment = function(e) {
  e.preventDefault();
  const id = document.getElementById('et-id').value;
  const ap = state.appointments.find(a => a.id === id);
  if (!ap) return;

  ap.date = document.getElementById('et-date').value;
  ap.time = document.getElementById('et-time').value;
  ap.duration = Number(document.getElementById('et-duration').value);
  ap.chair = document.getElementById('et-chair').value;
  const newStatus = document.getElementById('et-status').value;
  if (newStatus === 'en_sala' && ap.status !== 'en_sala') {
    ap.arrivedAt = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    ap.calledAt = '';
    ap.calledBy = '';
  }
  if (newStatus !== ap.status && typeof odtNudgeSoon === 'function') odtNudgeSoon();
  ap.status = newStatus;
  ap.doctor = document.getElementById('et-doctor').value;
  ap.labStatus = document.getElementById('et-lab').value;
  ap.task = document.getElementById('et-task').value.trim();

  saveState();
  closeModal('modal-edit-turno');
  render();
};

window.deleteAppointmentConfirm = function() {
  const id = document.getElementById('et-id').value;
  if (!confirm('¿Eliminar definitivamente este turno de la agenda?')) return;
  state.appointments = state.appointments.filter(a => a.id !== id);
  saveState();
  closeModal('modal-edit-turno');
  render();
};

// Sobrescribir renderAgendaView para que cada bloque abra el gestor completo y pinte estado (Atendido / Ausente / Cancelado)
window.renderAgendaView = function() {
  const hours = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'];
  const weekDays = getWeekDates(agendaWeekOffset);
  const currentRealHour = String(new Date().getHours()).padStart(2, '0') + ':00';

  const cols = state.agendaMode === 'sillones'
    ? [
        { key: 'Sillón 1', title: `Sillón 1 · Hoy (${TODAY_ISO.slice(5)})`, dateISO: TODAY_ISO, isToday: true },
        { key: 'Sillón 2', title: `Sillón 2 · Cirugía / Implantes`, dateISO: TODAY_ISO, isToday: true },
        { key: 'Sillón 3', title: `Sillón 3 · Especialidades`, dateISO: TODAY_ISO, isToday: true }
      ]
    : weekDays.map(d => ({ key: d.iso, title: d.isToday ? `${d.label} (Hoy)` : d.label, dateISO: d.iso, isToday: d.isToday }));

  const rowHeight = state.agendaCompact ? 'h-12' : 'h-16';
  const rangeTitle = `${weekDays[0].label} al ${weekDays[5].label}`;

  const statusColor = (st) => {
    if (st === 'en_sala') return 'bg-amber-400 hover:bg-amber-500 text-slate-900 ring-2 ring-amber-200';
    if (st === 'atendido') return 'bg-emerald-600 hover:bg-emerald-700 text-white';
    if (st === 'ausente') return 'bg-rose-600 hover:bg-rose-700 text-white';
    if (st === 'cancelado') return 'bg-slate-300 hover:bg-slate-400 text-slate-700 line-through';
    return 'bg-blue-600 hover:bg-blue-700 text-white';
  };

  return `
    <div class="space-y-4">
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <h1 class="text-xl font-bold text-slate-900">📅 Agenda</h1>
          ${state.agendaMode === 'semana' ? `
            <div class="inline-flex items-center rounded-xl bg-white border border-slate-200 p-0.5 text-xs">
              <button onclick="agendaWeekOffset--; render();" class="px-2.5 py-1 hover:bg-slate-100 rounded-lg font-bold">‹</button>
              <button onclick="agendaWeekOffset=0; render();" class="px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50">${rangeTitle}</button>
              <button onclick="agendaWeekOffset++; render();" class="px-2.5 py-1 hover:bg-slate-100 rounded-lg font-bold">›</button>
            </div>
          ` : ''}
          <span class="text-[11px] text-slate-400">Tocá un turno para reprogramar, marcar asistencia o abrir ficha.</span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-xs">
            <button onclick="state.agendaMode='semana'; saveState(); render();" class="px-3 py-1.5 rounded-lg font-medium ${state.agendaMode === 'semana' ? 'bg-slate-900 text-white' : 'text-slate-600'}">Semana</button>
            <button onclick="state.agendaMode='sillones'; saveState(); render();" class="px-3 py-1.5 rounded-lg font-medium ${state.agendaMode === 'sillones' ? 'bg-slate-900 text-white' : 'text-slate-600'}">Hoy por Sillones (1·2·3)</button>
          </div>
          <button onclick="state.agendaCompact=!state.agendaCompact; saveState(); render();" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700">
            ${state.agendaCompact ? '↕ Normal' : '▤ Compacto'}
          </button>
          <button onclick="openNewTurnoModal()" class="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Turno</button>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 overflow-x-auto shadow-2xs">
        <div class="min-w-[780px]">
          <div class="grid border-b border-slate-200 bg-slate-50/70" style="grid-template-columns: 68px repeat(${cols.length}, minmax(0, 1fr));">
            <div class="p-2.5 text-[11px] text-slate-400 font-medium text-center border-r border-slate-100">Hora</div>
            ${cols.map(c => `<div class="p-2.5 text-center border-r border-slate-100 last:border-r-0 ${c.isToday ? 'bg-blue-50/60' : ''}"><span class="text-xs font-bold ${c.isToday ? 'text-blue-700' : 'text-slate-700'}">${c.title}</span></div>`).join('')}
          </div>

          ${state.agendaMode === 'semana' ? `
            <div class="grid border-b border-slate-200 bg-white" style="grid-template-columns: 68px repeat(${cols.length}, minmax(0, 1fr));">
              <div class="p-2 text-[10px] text-slate-400 text-center border-r border-slate-100">📝 Nota</div>
              ${cols.map(c => `<div class="p-1.5 border-r border-slate-100 last:border-r-0"><input type="text" value="${state.dayNotes[c.dateISO] || ''}" onchange="state.dayNotes['${c.dateISO}']=this.value; saveState();" placeholder="+ Nota..." class="w-full text-[11px] text-slate-600 px-1.5 py-0.5 rounded focus:bg-blue-50/50 focus:outline-none" /></div>`).join('')}
            </div>
          ` : ''}

          <div class="divide-y divide-slate-100 relative">
            ${hours.map(h => {
              const isOffHours = h === '08:00' || h === '19:00';
              const isLiveLine = h === currentRealHour && agendaWeekOffset === 0;
              return `
                <div class="grid relative" style="grid-template-columns: 68px repeat(${cols.length}, minmax(0, 1fr));">
                  ${isLiveLine ? `<div class="pointer-events-none absolute left-[68px] right-0 top-1/2 z-10 flex items-center"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 -ml-1.5"></span><div class="h-[2px] bg-rose-500 w-full"></div></div>` : ''}
                  <div class="${rowHeight} px-2 py-1.5 text-[11px] text-slate-400 text-right border-r border-slate-100 bg-white">${h}</div>
                  ${cols.map(c => {
                    const matching = state.appointments.filter(ap => {
                      const sameHour = ap.time.slice(0, 2) === h.slice(0, 2);
                      return state.agendaMode === 'sillones'
                        ? sameHour && ap.date === TODAY_ISO && ap.chair === c.key
                        : sameHour && ap.date === c.dateISO;
                    });
                    return `
                      <div onclick="openNewTurnoModal('${h}', '${c.key}', '${c.dateISO}')" class="${rowHeight} p-1 border-r border-slate-100 last:border-r-0 cursor-pointer ${isOffHours ? 'bg-slate-100/65' : 'bg-white hover:bg-blue-50/40'}">
                        ${matching.map(ap => {
                          const pt = getPatientById(ap.patientId);
                          if (!pt) return '';
                          const labDot = ap.labStatus === 'en_clinica' ? '🟢' : ap.labStatus === 'pendiente' ? '🟠' : '';
                          return `
                            <div onclick="event.stopPropagation(); openEditTurnoModal('${ap.id}')" class="h-full rounded-lg px-2 py-1 text-[11px] leading-tight overflow-hidden transition shadow-2xs ${statusColor(ap.status)}">
                              <div class="font-semibold truncate">${labDot} ${ap.time} · ${pt.name}</div>
                              <div class="text-[10px] opacity-90 truncate">${ap.chair} · ${ap.task}</div>
                            </div>
                          `;
                        }).join('')}
                      </div>
                    `;
                  }).join('')}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
};

// =========================================================================
// 2. COBRO INDEPENDIENTE DE SALDOS + 3. PRESUPUESTADOR FORMAL POR ÍTEMS
// =========================================================================
window.getPatientFinancials = function(patient) {
  if (!patient) return { billed: 0, paid: 0, patientDebt: 0, pendingEstimate: 0, osDebt: 0 };
  let billed = 0, paid = 0;
  (patient.evolutions || []).forEach(ev => {
    billed += Number(ev.fee || 0);
    paid += Number(ev.paid || 0);
  });
  (patient.accountPayments || []).forEach(pay => {
    paid += Number(pay.amount || 0);
  });
  const patientDebt = Math.max(0, billed - paid);

  // Si tiene ítems formales en su Presupuesto, usar ese total real con descuento; si no, estimar por azul del odontograma
  let pendingEstimate = 0;
  const openQuoteItems = (patient.quoteItems || []).filter(q => q.status !== 'realizado');
  if (openQuoteItems.length > 0) {
    const subtotal = openQuoteItems.reduce((acc, q) => acc + Number(q.price || 0), 0);
    const disc = Number(patient.quoteDiscountPct || 0);
    pendingEstimate = Math.round(subtotal * (1 - disc / 100));
  } else {
    pendingEstimate = odontogramaPendingItems(patient).reduce((acc, i) => acc + i.price, 0);
  }
  return { billed, paid, patientDebt, pendingEstimate, osDebt: Number(patient.osDebt || 0) };
};

window.openCobrarSaldoModal = function(patientId) {
  const p = getPatientById(patientId || state.activePatientId);
  if (!p) return;
  state.activePatientId = p.id;
  const fin = getPatientFinancials(p);

  document.getElementById('cs-patient-summary').innerHTML = `
    <div class="flex justify-between items-center">
      <strong class="text-slate-900">${p.name}</strong>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${fin.patientDebt > 0 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">
        Saldo actual: ${formatARS(fin.patientDebt)}
      </span>
    </div>
  `;
  document.getElementById('cs-amount').value = fin.patientDebt > 0 ? fin.patientDebt : 50000;
  document.getElementById('cs-doctor').innerHTML = state.team.map(d => `<option value="${d.name}">${d.name} (${d.commissionPct}%)</option>`).join('');
  document.getElementById('cs-concept').value = fin.patientDebt > 0 ? 'Pago de saldo pendiente en cuenta corriente' : 'Entrega a cuenta de tratamiento';
  openModal('modal-cobrar-saldo');
};

window.submitStandalonePayment = function(e) {
  e.preventDefault();
  const p = getPatientById(state.activePatientId);
  if (!p) return;
  const amount = Number(document.getElementById('cs-amount').value || 0);
  const method = document.getElementById('cs-method').value;
  const doctor = document.getElementById('cs-doctor').value;
  const concept = document.getElementById('cs-concept').value.trim();
  const docObj = state.team.find(d => d.name === doctor);
  const commPct = docObj ? docObj.commissionPct : 100;

  if (!p.accountPayments) p.accountPayments = [];
  p.accountPayments.unshift({
    id: 'pay_' + Date.now(),
    date: new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
    amount,
    method,
    doctor,
    concept
  });

  state.cashMovements.unshift({
    id: 'c_' + Date.now(),
    date: TODAY_ISO,
    concept: `${concept} · ${p.name}`,
    type: 'ingreso',
    method,
    amount,
    doctor,
    labDeduct: 0, // No vuelve a descontar laboratorio en cuotas posteriores
    commPct
  });

  saveState();
  closeModal('modal-cobrar-saldo');
  render();
};


// =========================================================================
// PRESUPUESTO CONECTADO AL ODONTOGRAMA
// Lo que se marca en azul en la carta dental se convierte en ítems del presupuesto.
// =========================================================================
function odtCatalogItem(code) {
  return (state.catalog || []).find(c => c.code === code) || null;
}
function odtToothKind(num) {
  const n = Number(num) % 10;
  const primary = Number(num) >= 51;
  if (primary) return n >= 4 ? 'molar' : 'anterior';
  if (n >= 6) return 'molar';
  if (n >= 4) return 'premolar';
  return 'anterior';
}
// Devuelve las prestaciones que marca el odontograma (pieza + código + precio)
function odontogramaPendingItems(p) {
  const out = [];
  const add = (tooth, code, fallbackName, fallbackPrice) => {
    const c = odtCatalogItem(code);
    out.push({ key: tooth + '-' + code, tooth: String(tooth), code, name: c ? c.name : fallbackName, price: c ? Number(c.price || 0) : fallbackPrice, lab: c ? Number(c.lab || 0) : 0 });
  };
  Object.entries(p.teeth || {}).forEach(([num, t]) => {
    if (!t) return;
    if (t.crown === 'planned_blue') add(num, '04.02', 'Corona libre de metal Zirconio / E-Max', 420000);
    if (t.root === 'endo_blue') {
      const k = odtToothKind(num);
      if (k === 'molar') add(num, '03.03', 'Endodoncia multirradicular (Molar)', 185000);
      else if (k === 'premolar') add(num, '03.02', 'Endodoncia birradicular (Premolar)', 148000);
      else add(num, '03.01', 'Endodoncia unirradicular', 125000);
    }
    const blueFaces = Object.values(t.surfaces || {}).filter(s => s === 'blue' || s === 'blue_planned' || s === 'defect').length;
    if (blueFaces === 1) add(num, '02.01', 'Obturación resina simple (1 cara)', 48000);
    else if (blueFaces === 2) add(num, '02.02', 'Obturación resina compuesta (2 caras)', 58000);
    else if (blueFaces >= 3) add(num, '02.03', 'Reconstrucción coronaria compleja (3+ caras)', 74000);
  });
  return out.sort((a, b) => Number(a.tooth) - Number(b.tooth));
}
// Ítems del odontograma que todavía no están en el presupuesto
function odontogramaMissingInQuote(p) {
  const inQuote = new Set((p.quoteItems || []).map(q => q.odKey || (q.tooth + '-' + q.code)));
  return odontogramaPendingItems(p).filter(i => !inQuote.has(i.key));
}
function addOdontogramaToQuote() {
  const p = getPatientById(state.activePatientId);
  if (!p) return;
  const missing = odontogramaMissingInQuote(p);
  if (!p.quoteItems) p.quoteItems = [];
  missing.forEach((m, i) => p.quoteItems.push({
    id: 'qi_' + Date.now().toString(36) + i, tooth: m.tooth, code: m.code, name: m.name, lab: m.lab, price: m.price,
    status: 'pendiente', odKey: m.key
  }));
  saveState();
  render();
}
function odtCurrentDoctorName() {
  if (typeof currentSession !== 'undefined' && currentSession?.isCloud && currentSession.memberRole !== 'secretaria' && currentSession.displayName) return currentSession.displayName;
  return state.clinicProfile?.ownerDoctor || '';
}

// Pestaña dedicada: ARMADOR DE PRESUPUESTO FORMAL POR ÍTEMS
window.renderPresupuestoTab = function(p) {
  if (!p.quoteItems) p.quoteItems = [];
  if (typeof p.quoteDiscountPct !== 'number') p.quoteDiscountPct = 0;

  const openItems = p.quoteItems.filter(i => i.status !== 'realizado');
  const subtotal = openItems.reduce((acc, i) => acc + Number(i.price || 0), 0);
  const discountAmount = Math.round(subtotal * (p.quoteDiscountPct / 100));
  const finalTotal = subtotal - discountAmount;

  const fromOdonto = odontogramaMissingInQuote(p);
  const fromOdontoTotal = fromOdonto.reduce((a, i) => a + i.price, 0);

  return `
    <div class="space-y-5">
      ${fromOdonto.length ? `
        <div class="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="text-xs text-blue-900">
            <p class="font-semibold">🦷 El odontograma marca ${fromOdonto.length} prestación(es) que no están en este presupuesto (${formatARS(fromOdontoTotal)})</p>
            <p class="text-blue-800/80 mt-0.5">${fromOdonto.slice(0, 4).map(i => `p.${i.tooth} ${i.name}`).join(' · ')}${fromOdonto.length > 4 ? ' · …' : ''}</p>
          </div>
          <button onclick="addOdontogramaToQuote()" class="shrink-0 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Sumar al presupuesto</button>
        </div>` : ''}
      <!-- Agregar ítem del catálogo al presupuesto -->
      <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm text-slate-900">💳 Armador de Presupuesto Formal por Ítems</h3>
            <p class="text-[11px] text-slate-500">Armá el plan exacto desde tus ${state.catalog.length} prácticas, aplicá bonificación contado y pasá ítems a Realizado en 1 clic.</p>
          </div>
          <div class="flex gap-2">
            <button onclick="printCleanBudget()" class="px-3.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700">🖨️ Imprimir PDF</button>
            <button onclick="sendDetailedBudgetWhatsApp()" class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">📲 Enviar detalle por WhatsApp</button>
          </div>
        </div>

        <form onsubmit="addQuoteItemToPatient(event)" class="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
          <div class="md:col-span-2">
            <input type="text" id="qt-tooth" placeholder="Pieza (ej: 16)" value="${state.selectedTeeth[0] || ''}" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          </div>
          <div class="md:col-span-6">
            <select id="qt-proc" onchange="document.getElementById('qt-price').value = state.catalog[this.value].price" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
              ${state.catalog.map((n, idx) => `<option value="${idx}">${n.code} · ${n.name} (${formatARS(n.price)})</option>`).join('')}
            </select>
          </div>
          <div class="md:col-span-2">
            <input type="number" id="qt-price" value="${state.catalog[0]?.price || 25000}" class="w-full border border-slate-200 rounded-lg px-3 py-2 font-bold" />
          </div>
          <div class="md:col-span-2">
            <button type="submit" class="w-full h-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold">+ Sumar ítem</button>
          </div>
        </form>
      </div>

      <!-- Tabla del Presupuesto -->
      <div class="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead>
              <tr class="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th class="p-3.5">Pieza</th>
                <th class="p-3.5">Prestación presupuestada</th>
                <th class="p-3.5">Estado</th>
                <th class="p-3.5">Arancel</th>
                <th class="p-3.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${p.quoteItems.length === 0 ? `
                <tr><td colspan="5" class="p-8 text-center text-slate-400">Todavía no agregaste ítems formales a este presupuesto. Sumalos arriba en 1 clic.</td></tr>
              ` : p.quoteItems.map(item => `
                <tr class="${item.status === 'realizado' ? 'bg-slate-50/70 text-slate-400' : ''}">
                  <td class="p-3.5 font-bold">${item.tooth || 'Gral'}</td>
                  <td class="p-3.5 font-semibold ${item.status === 'realizado' ? 'line-through' : 'text-slate-900'}">${item.code} · ${item.name}</td>
                  <td class="p-3.5">
                    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${item.status === 'realizado' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}">
                      ${item.status === 'realizado' ? '✓ Realizado' : '🔵 Pendiente'}
                    </span>
                  </td>
                  <td class="p-3.5 font-bold">${formatARS(item.price)}</td>
                  <td class="p-3.5 text-right space-x-2">
                    ${item.status !== 'realizado' ? `
                      <button onclick="markQuoteItemDone('${item.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700">✓ Pasar a Realizado</button>
                    ` : ''}
                    <button onclick="removeQuoteItem('${item.id}')" class="text-rose-500 hover:underline">Quitar</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- Pie con Descuento Contado y Total Neto -->
        <div class="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div class="flex items-center gap-2">
            <label class="font-medium text-slate-700">Bonificación pago contado (%):</label>
            <input type="number" min="0" max="50" value="${p.quoteDiscountPct}" onchange="updateQuoteDiscount(this.value)" class="w-16 border border-slate-200 bg-white rounded-lg px-2 py-1 font-bold text-center" />
          </div>
          <div class="flex flex-wrap items-center gap-4">
            <span class="text-slate-500">Subtotal pendiente: <strong>${formatARS(subtotal)}</strong></span>
            ${discountAmount > 0 ? `<span class="text-emerald-700">Descuento (${p.quoteDiscountPct}%): <strong>- ${formatARS(discountAmount)}</strong></span>` : ''}
            <span class="text-base font-bold text-slate-900">Total a abonar: ${formatARS(finalTotal)}</span>
          </div>
        </div>
      </div>
    </div>
  `;
};

window.addQuoteItemToPatient = function(e) {
  e.preventDefault();
  const p = getPatientById(state.activePatientId);
  const proc = state.catalog[document.getElementById('qt-proc').value];
  const tooth = document.getElementById('qt-tooth').value.trim() || 'Gral';
  const price = Number(document.getElementById('qt-price').value || 0);
  if (!p.quoteItems) p.quoteItems = [];
  p.quoteItems.push({
    id: 'qi_' + Date.now(),
    tooth,
    code: proc.code,
    name: proc.name,
    lab: proc.lab || 0,
    price,
    status: 'pendiente'
  });
  saveState();
  render();
};

window.updateQuoteDiscount = function(val) {
  const p = getPatientById(state.activePatientId);
  p.quoteDiscountPct = Math.max(0, Math.min(50, Number(val || 0)));
  saveState();
  render();
};

window.removeQuoteItem = function(itemId) {
  const p = getPatientById(state.activePatientId);
  p.quoteItems = (p.quoteItems || []).filter(i => i.id !== itemId);
  saveState();
  render();
};

window.markQuoteItemDone = function(itemId) {
  const p = getPatientById(state.activePatientId);
  const item = (p.quoteItems || []).find(i => i.id === itemId);
  if (!item) return;
  item.status = 'realizado';
  // Si vino del odontograma, la pieza pasa de azul (a realizar) a rojo (ya hecho)
  const t = p.teeth && p.teeth[item.tooth];
  if (t) {
    if (/^04\./.test(item.code) && t.crown === 'planned_blue') t.crown = 'red';
    if (/^03\.0[1-3]/.test(item.code) && t.root === 'endo_blue') t.root = 'endo_red';
    if (/^02\.0[1-3]/.test(item.code) && t.surfaces) {
      Object.keys(t.surfaces).forEach(f => { if (['blue', 'blue_planned', 'defect'].includes(t.surfaces[f])) t.surfaces[f] = 'red'; });
    }
  }

  // Asentar automáticamente en Evoluciones con cargo a cuenta corriente (el cobro se hace con el botón Cobrar Saldo o en el acto)
  p.evolutions.unshift({
    id: 'ev_' + Date.now(),
    date: new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
    doctor: odtCurrentDoctorName(),
    tooth: item.tooth,
    treatment: `${item.code} · ${item.name}`,
    note: 'Prestación completada desde Presupuesto aprobado.',
    fee: item.price,
    labCost: item.lab || 0,
    paid: 0,
    payMethod: 'Cuenta Corriente',
    commissionPctSnapshot: 100,
    signedHash: null,
    previousVersions: []
  });
  saveState();
  render();
};

window.sendDetailedBudgetWhatsApp = function() {
  const p = getPatientById(state.activePatientId);
  let openItems = (p.quoteItems || []).filter(i => i.status !== 'realizado');
  if (!openItems.length && odontogramaMissingInQuote(p).length) {
    addOdontogramaToQuote(); // arma el presupuesto con lo marcado en el odontograma
    openItems = (p.quoteItems || []).filter(i => i.status !== 'realizado');
  }
  if (!openItems.length) return alert('Este paciente no tiene prestaciones pendientes en el presupuesto ni en el odontograma.');

  const subtotal = openItems.reduce((a, i) => a + Number(i.price || 0), 0);
  const disc = p.quoteDiscountPct || 0;
  const total = Math.round(subtotal * (1 - disc / 100));
  const lines = openItems.map(i => `• Pieza ${i.tooth}: ${i.name} (${formatARS(i.price)})`).join('\n');
  const text = `Hola ${p.name.split(' ')[0]}! Te compartimos desde *${state.clinicProfile.name}* el presupuesto detallado de tu tratamiento:\n\n${lines}\n\n${disc > 0 ? `Subtotal: ${formatARS(subtotal)}\nBonificación ${disc}%: -${formatARS(subtotal - total)}\n` : ''}*Total: ${formatARS(total)}*\n\nQuedamos a disposición para coordinar tu próximo turno.`;
  window.open(`https://wa.me/${p.phone}?text=${encodeURIComponent(text)}`, '_blank');
};

window.printCleanBudget = function() {
  const p = getPatientById(state.activePatientId);
  const openItems = (p.quoteItems || []).filter(i => i.status !== 'realizado');
  const subtotal = openItems.reduce((a, i) => a + Number(i.price || 0), 0);
  const disc = p.quoteDiscountPct || 0;
  const total = Math.round(subtotal * (1 - disc / 100));

  printHtmlSheet(`
    <div style="max-width:680px;margin:0 auto;font-family:Inter,sans-serif;border:1px solid #CBD5E1;border-radius:16px;padding:32px;">
      <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0F172A;padding-bottom:14px;margin-bottom:18px;">
        <div>
          <h1 style="font-size:20px;font-weight:700;margin:0;">${state.clinicProfile.name}</h1>
          <p style="font-size:12px;color:#475569;margin:4px 0 0 0;">Presupuesto y Plan de Tratamiento Odontológico</p>
        </div>
        <div style="text-align:right;font-size:12px;">
          <strong>Fecha:</strong> ${new Date().toLocaleDateString('es-AR')}<br/>
          <strong>${state.clinicProfile.ownerDoctor}</strong> (${state.clinicProfile.license})
        </div>
      </div>
      <p style="font-size:13px;margin-bottom:16px;"><strong>Paciente:</strong> ${p.name} &nbsp;|&nbsp; <strong>DNI:</strong> ${p.dni} &nbsp;|&nbsp; <strong>Cobertura:</strong> ${p.insurance}</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px;">
        <thead>
          <tr style="border-bottom:1px solid #CBD5E1;text-align:left;">
            <th style="padding:8px 4px;">Pieza</th>
            <th style="padding:8px 4px;">Prestación</th>
            <th style="padding:8px 4px;text-align:right;">Arancel</th>
          </tr>
        </thead>
        <tbody>
          ${openItems.map(i => `<tr style="border-bottom:1px solid #F1F5F9;"><td style="padding:8px 4px;">${i.tooth}</td><td style="padding:8px 4px;">${i.code} · ${i.name}</td><td style="padding:8px 4px;text-align:right;font-weight:600;">${formatARS(i.price)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div style="text-align:right;font-size:14px;space-y:4px;">
        ${disc > 0 ? `<div>Subtotal: ${formatARS(subtotal)} | Bonificación (${disc}%): -${formatARS(subtotal - total)}</div>` : ''}
        <div style="font-size:18px;font-weight:700;margin-top:6px;">Total Presupuestado: ${formatARS(total)}</div>
      </div>
      <p style="font-size:11px;color:#64748B;margin-top:28px;">Validez del presupuesto: 15 días. Firma de conformidad del paciente: ___________________________</p>
    </div>
  `);
};

// Reemplazar cabecera de Vista Paciente para incluir la pestaña "Presupuesto" y el botón directo "💵 Cobrar Saldo"
window.renderPacienteDetailView = function() {
  const p = getPatientById(state.activePatientId);
  if (!p) return '<div class="p-8 text-center text-sm text-slate-500">Creá un paciente primero.</div>';
  const fin = getPatientFinancials(p);

  const activeAlerts = [];
  if (p.alerts.anesthesiaAllergy) activeAlerts.push('ALERGIA A ANESTESIA LOCAL');
  if (p.alerts.latexAllergy) activeAlerts.push('ALERGIA AL LÁTEX (Usar Nitrilo)');
  if (p.alerts.anticoagulants) activeAlerts.push('ANTICOAGULADO');
  if (p.alerts.bisphosphonates) activeAlerts.push('BISFOSFONATOS');
  if (p.alerts.antibioticProphylaxis) activeAlerts.push('PROFILAXIS ANTIBIÓTICA');
  if (p.alerts.pregnant) activeAlerts.push('EMBARAZO');
  if (p.alerts.customText) activeAlerts.push(p.alerts.customText);

  const vitalBanner = activeAlerts.length > 0 ? `
    <div class="bg-rose-600 text-white px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2">
      <span class="text-xs font-bold">🚨 ALERTA VITAL: ${activeAlerts.join(' · ')}</span>
      <button onclick="switchPatientTab('ficha')" class="text-[11px] underline text-rose-100">Editar alertas</button>
    </div>
  ` : p.cleanHistoryVerifiedAt ? `
    <div class="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2 rounded-xl flex items-center justify-between text-xs">
      <span>✓ Declaró <strong>sin antecedentes médicos ni alergias</strong> (${p.cleanHistoryVerifiedAt})</span>
      <button onclick="switchPatientTab('ficha')" class="underline font-medium">Editar</button>
    </div>
  ` : '';

  const openQuoteCount = (p.quoteItems || []).filter(q => q.status !== 'realizado').length;

  return `
    <div class="space-y-4">
      ${vitalBanner}
      <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-2xs">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div class="flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-xl font-bold text-slate-900">${p.name}</h1>
              <span class="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">${p.insurance}</span>
              <span class="text-xs text-slate-400">DNI ${p.dni} · ${p.signerInfo}</span>
            </div>
            <div class="mt-2 flex items-center gap-2">
              <span class="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">📌 Nota fija:</span>
              <input type="text" value="${p.permanentNote || ''}" onchange="getPatientById(state.activePatientId).permanentNote=this.value; saveState();" placeholder="Nota permanente antes de atender..." class="flex-1 text-xs text-slate-700 border-b border-transparent focus:border-blue-400 focus:outline-none py-0.5" />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2.5 shrink-0">
            <div class="grid grid-cols-3 gap-2 text-center bg-slate-50 p-2.5 rounded-xl border border-slate-200/70">
              <div class="px-2"><span class="block text-[10px] uppercase text-slate-400 font-semibold">Facturado</span><span class="text-xs font-bold">${formatARS(fin.billed)}</span></div>
              <div class="px-2 border-x border-slate-200"><span class="block text-[10px] uppercase text-slate-400 font-semibold">Debe Paciente</span><span class="text-xs font-bold ${fin.patientDebt > 0 ? 'text-rose-600' : 'text-emerald-600'}">${formatARS(fin.patientDebt)}</span></div>
              <div class="px-2"><span class="block text-[10px] uppercase text-slate-400 font-semibold">Pagado</span><span class="text-xs font-bold text-slate-700">${formatARS(fin.paid)}</span></div>
            </div>
            <button onclick="openCobrarSaldoModal('${p.id}')" class="px-3.5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs">
              💵 Cobrar Saldo
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div class="flex flex-wrap gap-1 text-xs">
            ${[
              { id: 'odontograma', label: '🦷 Carta Dental' },
              { id: 'presupuesto', label: `💳 Presupuesto (${openQuoteCount})` },
              { id: 'evoluciones', label: `📋 Evoluciones y Voz (${p.evolutions.length})` },
              { id: 'ficha', label: '🩺 Ficha Médica' },
              { id: 'estomatologico', label: '🔍 Estomatológico + IHOS', hideFor: 'secretaria' },
              { id: 'recetas', label: `💊 Recetas Rp/ (${(p.recetas || []).length})`, hideFor: 'secretaria' },
              { id: 'especialidades', label: '🔬 Endo · Perio · Implantes' },
              { id: 'estudios', label: `🩻 Placas Rx (${(p.rxImages || []).length})` }
            ].filter(t => t.hideFor !== state.role).map(t => `<button onclick="switchPatientTab('${t.id}')" class="px-3.5 py-2 rounded-xl font-semibold ${state.patientSubTab === t.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}">${t.label}</button>`).join('')}
          </div>
          <button onclick="sendDetailedBudgetWhatsApp()" class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
            📲 Enviar Presupuesto (${formatARS(fin.pendingEstimate)})
          </button>
        </div>
      </div>

      <div>
        ${state.patientSubTab === 'odontograma' ? renderOdontogramaTab(p) : ''}
        ${state.patientSubTab === 'presupuesto' ? renderPresupuestoTab(p) : ''}
        ${state.patientSubTab === 'evoluciones' ? renderEvolucionesTab(p) : ''}
        ${state.patientSubTab === 'ficha' ? renderFichaMedicaTab(p) : ''}
        ${state.patientSubTab === 'especialidades' ? renderEspecialidadesTab(p) : ''}
        ${state.patientSubTab === 'estudios' ? renderImagingOrdersPanel(p) + renderEstudiosRxTab(p) : ''}
        ${state.patientSubTab === 'estomatologico' ? renderEstomatologicoTab(p) : ''}
        ${state.patientSubTab === 'recetas' ? renderRecetasTab(p) : ''}
      </div>
    </div>
  `;
};

// =========================================================================
// 4. BLOQUEO CON PIN DE 4 DÍGITOS PARA DIRECCIÓN MÉDICA Y CAJA
// =========================================================================
let pinFlowMode = 'unlock'; // 'unlock' | 'setup'
let pendingTargetRole = 'director';

window.openPinSetup = function() {
  if (state.role !== 'director') {
    alert('Primero volvé al rol Dirección para cambiar o configurar el PIN.');
    return;
  }
  pinFlowMode = 'setup';
  document.getElementById('pin-modal-title').textContent = state.directorPin ? 'Cambiar PIN de Dirección' : 'Crear PIN de 4 dígitos';
  document.getElementById('pin-modal-desc').textContent = 'Cuando pases el sistema a modo Secretaría, pedirá este PIN para volver a ver Caja o Precios.';
  document.getElementById('pin-input').value = '';
  openModal('modal-pin');
  setTimeout(() => document.getElementById('pin-input').focus(), 80);
};

const ROLE_RANK = { secretaria: 0, profesional: 1, director: 2 };

window.changeRole = function(newRole) {
  // Con usuarios reales, nadie puede subir por encima del rol que le dio Dirección
  const maxRole = (typeof odtMaxRole === 'function') ? odtMaxRole() : 'director';
  if (ROLE_RANK[newRole] > ROLE_RANK[maxRole]) {
    alert('Tu usuario tiene permisos de ' + (maxRole === 'secretaria' ? 'Secretaría' : 'Especialista') + '. Pedile a Dirección que cambie tu rol desde Equipo y Horarios.');
    document.getElementById('role-selector').value = state.role;
    return;
  }
  // Si está en Secretaría y hay un PIN activo, exigir el PIN antes de subir permisos
  if (state.role === 'secretaria' && newRole !== 'secretaria' && state.directorPin) {
    pinFlowMode = 'unlock';
    pendingTargetRole = newRole;
    document.getElementById('pin-modal-title').textContent = 'Desbloquear ' + (newRole === 'director' ? 'Dirección Médica' : 'Especialista');
    document.getElementById('pin-modal-desc').textContent = 'Ingresá el PIN de 4 dígitos del consultorio.';
    document.getElementById('pin-input').value = '';
    openModal('modal-pin');
    setTimeout(() => document.getElementById('pin-input').focus(), 80);
    return;
  }
  state.role = newRole;
  saveState();
  render();
};

window.cancelPinModal = function() {
  document.getElementById('role-selector').value = state.role;
  closeModal('modal-pin');
};

window.confirmPinModal = function() {
  const val = document.getElementById('pin-input').value.trim();
  if (pinFlowMode === 'setup') {
    if (!/^\d{4}$/.test(val)) return alert('El PIN debe tener exactamente 4 números (ej: 2580).');
    state.directorPin = val;
    saveState();
    closeModal('modal-pin');
    alert('✓ PIN activado. Ahora podés dejar la PC en modo Secretaría con total tranquilidad.');
  } else {
    if (val !== state.directorPin) {
      alert('PIN incorrecto.');
      document.getElementById('role-selector').value = state.role;
      return;
    }
    state.role = pendingTargetRole;
    document.getElementById('role-selector').value = pendingTargetRole;
    saveState();
    closeModal('modal-pin');
    render();
  }
};


// =========================================================================
// RECETAS Rp/ (recuperado de la versión del 30/10, ahora guardado en la ficha)
// =========================================================================
const RECETAS_COMBOS = [
  { id: 'c1', droga: 'Amoxicilina 875 mg + Ác. Clavulánico 125 mg', comp: 'Amoxicilina / Clavulanato · Envase × 14 comp.', dosis: '1 comprimido cada 12 hs durante 7 días', ind: 'Tratamiento de infección odontogénica aguda.' },
  { id: 'c2', droga: 'Clindamicina 300 mg', comp: 'Clindamicina Clorhidrato · Envase × 16 cápsulas', dosis: '1 cápsula cada 8 hs durante 7 días', ind: 'Antibiótico de elección en alérgicos a Penicilina.' },
  { id: 'c3', droga: 'Ibuprofeno 600 mg', comp: 'Ibuprofeno · Envase × 10 comp.', dosis: '1 comprimido cada 8 hs si hay dolor (máx. 3 días)', ind: 'Tomar con comida.' },
  { id: 'c4', droga: 'Ketorolac Trometamina 10 mg Sublingual', comp: 'Ketorolac SL · Envase × 10 comp.', dosis: '1 comprimido sublingual cada 8 hs si hay dolor (máx. 3 días)', ind: 'Analgesia post-endodoncia o exodoncia.' },
  { id: 'c5', droga: 'Digluconato de Clorhexidina 0,12% Colutorio', comp: 'Solución bucal × 250 ml', dosis: '15 ml en buches de 30 seg cada 12 hs durante 10 días', ind: 'No comer ni beber por 30 minutos después.' }
];

function odtDoctorForDocs() {
  const name = odtCurrentDoctorName();
  const t = (state.team || []).find(d => d.name === name);
  return { name, license: t?.license || (name === state.clinicProfile?.ownerDoctor ? state.clinicProfile?.license : '') || '', specialty: t?.specialty || '' };
}
function odtPenicillinAllergy(p) {
  return /penicil|amoxi/i.test([p.alerts?.customText, ...(p.systemic || []), p.permanentNote].join(' '));
}

let recetaSelId = null;
function renderRecetasTab(p) {
  if (!p.recetas) p.recetas = [];
  const sel = p.recetas.find(r => r.id === recetaSelId) || p.recetas[0] || null;
  const allergy = odtPenicillinAllergy(p);
  const doc = odtDoctorForDocs();
  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div class="lg:col-span-5 space-y-4">
        ${allergy ? `<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">⚠️ La ficha menciona alergia a Penicilina / Amoxicilina. Revisá antes de indicar betalactámicos.</div>` : ''}
        <form onsubmit="saveReceta(event)" class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-2.5 text-xs shadow-2xs">
          <h3 class="font-bold text-sm text-slate-900">💊 Nueva receta Rp/</h3>
          <p class="text-[11px] text-slate-500">Firma: ${odtEsc(doc.name)} ${doc.license ? '· ' + odtEsc(doc.license) : ''}</p>
          <select onchange="fillRecetaCombo(this.value)" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
            <option value="">Elegir un combo frecuente…</option>
            ${RECETAS_COMBOS.map(c => `<option value="${c.id}">${c.droga}</option>`).join('')}
          </select>
          <input id="rx-droga" required placeholder="Medicamento / droga" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          <input id="rx-comp" placeholder="Presentación y cantidad" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          <input id="rx-dosis" required placeholder="Posología (ej: 1 comprimido cada 8 hs por 7 días)" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          <input id="rx-ind" placeholder="Indicaciones adicionales" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          <input id="rx-trat" placeholder="Tratamiento asociado (opcional)" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          <button type="submit" class="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold">Generar receta</button>
        </form>
        <div class="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-2 shadow-2xs">
          <p class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Recetas emitidas (${p.recetas.length})</p>
          ${p.recetas.length === 0 ? '<p class="text-xs text-slate-400">Todavía no hay recetas.</p>' : p.recetas.map(r => `
            <button onclick="recetaSelId='${r.id}'; render();" class="w-full text-left p-2.5 rounded-xl border ${sel && sel.id === r.id ? 'border-blue-400 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'}">
              <span class="block text-xs font-semibold text-slate-800">${odtEsc(r.droga)}</span>
              <span class="block text-[11px] text-slate-500">${odtEsc(r.fecha)} · ${odtEsc(r.pro)}</span>
            </button>`).join('')}
        </div>
      </div>
      <div class="lg:col-span-7">
        ${sel ? `
          <div class="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-4">
            <div class="flex flex-wrap justify-between items-center gap-2">
              <span class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Vista previa</span>
              <div class="flex gap-2">
                <button onclick="printReceta('${sel.id}')" class="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold">🖨️ Imprimir / PDF</button>
                <button onclick="sendRecetaWhatsApp('${sel.id}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold">📲 WhatsApp</button>
                <button onclick="deleteReceta('${sel.id}')" class="px-2 py-1.5 text-xs text-rose-600 hover:underline">Anular</button>
              </div>
            </div>
            ${recetaSheetHtml(p, sel)}
          </div>` : `<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-400">Generá una receta para ver la hoja membretada.</div>`}
      </div>
    </div>`;
}
function fillRecetaCombo(id) {
  const c = RECETAS_COMBOS.find(x => x.id === id);
  if (!c) return;
  document.getElementById('rx-droga').value = c.droga;
  document.getElementById('rx-comp').value = c.comp;
  document.getElementById('rx-dosis').value = c.dosis;
  document.getElementById('rx-ind').value = c.ind;
}
function saveReceta(e) {
  e.preventDefault();
  const p = getPatientById(state.activePatientId);
  const droga = document.getElementById('rx-droga').value.trim();
  if (odtPenicillinAllergy(p) && /amoxi|penicil|ampicil|cefalex/i.test(droga) && !confirm('La ficha menciona alergia a Penicilina. ¿Emitir igual?')) return;
  const doc = odtDoctorForDocs();
  if (!p.recetas) p.recetas = [];
  const r = {
    id: 'rp_' + Date.now().toString(36),
    fecha: new Date().toLocaleDateString('es-AR'),
    droga,
    comp: document.getElementById('rx-comp').value.trim(),
    dosis: document.getElementById('rx-dosis').value.trim(),
    ind: document.getElementById('rx-ind').value.trim(),
    trat: document.getElementById('rx-trat').value.trim(),
    pro: doc.name, mat: doc.license, esp: doc.specialty
  };
  p.recetas.unshift(r);
  recetaSelId = r.id;
  saveState();
  render();
}
function deleteReceta(id) {
  if (!confirm('¿Anular esta receta? Se borra de la ficha.')) return;
  const p = getPatientById(state.activePatientId);
  p.recetas = (p.recetas || []).filter(r => r.id !== id);
  saveState();
  render();
}
function recetaSheetHtml(p, r) {
  const cp = state.clinicProfile || {};
  return `
    <div style="font-family:Inter,sans-serif;border:1px solid #CBD5E1;border-radius:16px;padding:28px;color:#0F172A;max-width:680px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;gap:12px;border-bottom:2px solid #0F172A;padding-bottom:14px;margin-bottom:14px;">
        <div>
          <div style="font-size:18px;font-weight:700;">${odtEsc(cp.name || '')}</div>
          <div style="font-size:13px;font-weight:600;color:#1D4ED8;margin-top:2px;">${odtEsc(r.pro)}</div>
          ${r.esp ? `<div style="font-size:11px;color:#475569;">${odtEsc(r.esp)}</div>` : ''}
          ${r.mat ? `<div style="font-size:11px;color:#475569;">Matrícula: ${odtEsc(r.mat)}</div>` : ''}
          ${cp.address || cp.phone ? `<div style="font-size:11px;color:#64748B;">${odtEsc([cp.address, cp.phone].filter(Boolean).join(' · '))}</div>` : ''}
        </div>
        <div style="text-align:right;font-size:12px;"><strong>${odtEsc(r.fecha)}</strong></div>
      </div>
      <div style="font-size:12px;padding-bottom:10px;border-bottom:1px solid #E2E8F0;">
        <strong>Paciente:</strong> ${odtEsc(p.name)} &nbsp; <strong>DNI:</strong> ${odtEsc(p.dni || '—')} &nbsp; <strong>Cobertura:</strong> ${odtEsc(p.insurance || 'Particular')}
        ${r.trat ? `<div style="margin-top:4px;"><strong>Tratamiento:</strong> ${odtEsc(r.trat)}</div>` : ''}
      </div>
      <div style="font-size:30px;font-weight:700;font-style:italic;margin:14px 0 6px;">Rp/</div>
      <div style="font-size:15px;font-weight:700;">${odtEsc(r.droga)}</div>
      ${r.comp ? `<div style="font-size:12px;color:#475569;margin-top:2px;">${odtEsc(r.comp)}</div>` : ''}
      <div style="margin-top:12px;padding:10px 12px;background:#F8FAFC;border-left:3px solid #2563EB;font-size:12.5px;">
        <strong>Indicaciones:</strong> ${odtEsc(r.dosis)}${r.ind ? `<br><span style="color:#475569;">${odtEsc(r.ind)}</span>` : ''}
      </div>
      <div style="margin-top:48px;display:flex;justify-content:flex-end;">
        <div style="text-align:center;border-top:1px solid #0F172A;padding-top:6px;min-width:220px;font-size:11px;">
          ${odtEsc(r.pro)}${r.mat ? ' · ' + odtEsc(r.mat) : ''}<br>Firma y sello
        </div>
      </div>
    </div>`;
}
function printReceta(id) {
  const p = getPatientById(state.activePatientId);
  const r = (p.recetas || []).find(x => x.id === id);
  if (r) printHtmlSheet(recetaSheetHtml(p, r));
}
function sendRecetaWhatsApp(id) {
  const p = getPatientById(state.activePatientId);
  const r = (p.recetas || []).find(x => x.id === id);
  if (!r) return;
  const text = `Hola ${p.name.split(' ')[0]}! Te dejo la indicación de ${state.clinicProfile?.name || 'la clínica'}:\n\n*Rp/ ${r.droga}*${r.comp ? '\n' + r.comp : ''}\n${r.dosis}${r.ind ? '\n' + r.ind : ''}\n\n${r.pro}${r.mat ? ' · ' + r.mat : ''}`;
  window.open(`https://wa.me/${p.phone || ''}?text=${encodeURIComponent(text)}`, '_blank');
}

// =========================================================================
// EXAMEN ESTOMATOLÓGICO POR EXCEPCIÓN + IHOS (recuperado de la versión del 30/10)
// =========================================================================
const EST_STRUCTS = [
  { k: 'labios', n: 'Labios', sug: 'Ej: queilitis angular leve' },
  { k: 'surcos', n: 'Surcos vestibulares', sug: 'Ej: fondo de surco reducido' },
  { k: 'lengua', n: 'Lengua', sug: 'Ej: saburral / indentación lateral' },
  { k: 'encia', n: 'Encía', sug: 'Ej: gingivitis marginal anteroinferior' },
  { k: 'frenillos', n: 'Frenillos', sug: 'Ej: inserción baja de frenillo labial' },
  { k: 'paladar', n: 'Paladar', sug: 'Ej: paladar ojival' },
  { k: 'mucosa', n: 'Mucosa yugal', sug: 'Ej: línea alba marcada' },
  { k: 'piso', n: 'Piso de boca', sug: 'Ej: sin particularidades' }
];
const IHOS_TEETH = ['16 (55)', '11 (51)', '26 (65)', '46 (85)', '31 (71)', '36 (75)'];

function odtEnsureEstoma(p) {
  if (!p.estoma) p.estoma = {};
  EST_STRUCTS.forEach(s => { if (!p.estoma[s.k]) p.estoma[s.k] = { ok: true, obs: '' }; });
  if (!p.ihos) p.ihos = { pdb: [0, 0, 0, 0, 0, 0], pdd: [0, 0, 0, 0, 0, 0], date: null };
}
function ihosValues(p) {
  const avg = arr => arr.reduce((a, b) => a + Number(b || 0), 0) / 6;
  const pdb = avg(p.ihos.pdb), pdd = avg(p.ihos.pdd), total = pdb + pdd;
  const sem = total <= 1.2 ? ['bg-emerald-50 text-emerald-700 border-emerald-200', 'Higiene adecuada (0,0 a 1,2)']
    : total <= 3 ? ['bg-amber-50 text-amber-800 border-amber-200', 'Higiene regular · indicar tartrectomía (1,3 a 3,0)']
    : ['bg-rose-50 text-rose-700 border-rose-200', 'Higiene deficiente · indicar periodoncia (3,1 a 6,0)'];
  return { pdb: pdb.toFixed(2), pdd: pdd.toFixed(2), total: total.toFixed(2), totalNum: total, sem };
}
function renderEstomatologicoTab(p) {
  odtEnsureEstoma(p);
  const v = ihosValues(p);
  const readOnly = state.role === 'secretaria';
  const cell = (type, i) => `
    <div class="p-2 rounded-xl border border-slate-200 bg-white text-center">
      <span class="block text-[11px] font-bold text-slate-700 mb-1">${IHOS_TEETH[i]}</span>
      <div class="flex justify-center gap-1">
        ${[0, 1, 2, 3].map(n => `<button ${readOnly ? 'disabled' : ''} onclick="setIhos('${type}', ${i}, ${n})" class="w-7 h-7 rounded-lg text-xs font-bold ${p.ihos[type][i] === n ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${n}</button>`).join('')}
      </div>
    </div>`;
  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
        <div>
          <h3 class="font-bold text-sm text-slate-900">🔍 Examen estomatológico (por excepción)</h3>
          <p class="text-[11px] text-slate-500">Todo figura Normal. Tocá una estructura solo si tiene un hallazgo.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${EST_STRUCTS.map(st => { const e = p.estoma[st.k]; return `
            <div class="p-3 rounded-xl border ${e.ok ? 'border-slate-200' : 'border-amber-300 bg-amber-50/50'}">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-semibold text-slate-800">${st.n}</span>
                <button ${readOnly ? 'disabled' : ''} onclick="toggleEstoma('${st.k}')" class="px-2 py-0.5 rounded-lg text-[11px] font-semibold ${e.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-200 text-amber-900'}">${e.ok ? 'Normal' : 'Con hallazgo'}</button>
              </div>
              ${e.ok ? '' : `<input ${readOnly ? 'disabled' : ''} value="${odtEsc(e.obs)}" onchange="setEstomaObs('${st.k}', this.value)" placeholder="${st.sug}" class="mt-2 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white" />`}
            </div>`; }).join('')}
        </div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm text-slate-900">🪥 Índice de Higiene Oral Simplificado (IHOS)</h3>
            <p class="text-[11px] text-slate-500">Marcá de 0 a 3 en los 6 dientes testigo. ${p.ihos.date ? 'Último registro: ' + odtEsc(p.ihos.date) : ''}</p>
          </div>
          <span class="px-2.5 py-1 rounded-full border text-xs font-bold ${v.sem[0]}">IHOS ${v.total}</span>
        </div>
        <p class="text-[11px] font-semibold text-slate-500 uppercase">Placa blanda (PDB) · promedio ${v.pdb}</p>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${[0, 1, 2, 3, 4, 5].map(i => cell('pdb', i)).join('')}</div>
        <p class="text-[11px] font-semibold text-slate-500 uppercase pt-1">Placa dura / cálculo (PDD) · promedio ${v.pdd}</p>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${[0, 1, 2, 3, 4, 5].map(i => cell('pdd', i)).join('')}</div>
        <div class="p-3 rounded-xl border ${v.sem[0]} flex flex-wrap items-center justify-between gap-2 text-xs">
          <strong>${v.sem[1]}</strong>
          ${v.totalNum > 1.2 && !readOnly ? `<button onclick="addTartrectomiaToQuote()" class="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold">+ Sumar tartrectomía al presupuesto</button>` : ''}
        </div>
      </div>
    </div>`;
}
function toggleEstoma(k) { const p = getPatientById(state.activePatientId); odtEnsureEstoma(p); p.estoma[k].ok = !p.estoma[k].ok; saveState(); render(); }
function setEstomaObs(k, val) { const p = getPatientById(state.activePatientId); odtEnsureEstoma(p); p.estoma[k].obs = val; saveState(); }
function setIhos(type, i, n) {
  const p = getPatientById(state.activePatientId); odtEnsureEstoma(p);
  p.ihos[type][i] = n; p.ihos.date = new Date().toLocaleDateString('es-AR');
  saveState(); render();
}
function addTartrectomiaToQuote() {
  const p = getPatientById(state.activePatientId);
  const c = odtCatalogItem('05.01') || { code: '05.01', name: 'Tartrectomía y profilaxis por ultrasonido', price: 45000, lab: 0 };
  if (!p.quoteItems) p.quoteItems = [];
  if (p.quoteItems.some(q => q.code === c.code && q.status !== 'realizado')) return alert('La tartrectomía ya está en el presupuesto.');
  p.quoteItems.push({ id: 'qi_' + Date.now().toString(36), tooth: 'Gral', code: c.code, name: c.name, lab: c.lab || 0, price: Number(c.price || 0), status: 'pendiente' });
  saveState();
  odtToast('Tartrectomía sumada al presupuesto.', 'ok');
  render();
}

// =========================================================================
// ÓRDENES DE ESTUDIOS (Dental Scan): quedan registradas en la ficha
// y avisan si todavía no se cargó la placa.
// =========================================================================
function odtRegisterImagingOrder() {
  const p = getPatientById(state.activePatientId);
  if (!p) return;
  const studies = Array.from(document.querySelectorAll('.ds-check:checked')).map(c => c.value);
  if (!studies.length) return;
  if (!p.imagingOrders) p.imagingOrders = [];
  const zone = document.getElementById('ds-zone').value.trim();
  const diag = document.getElementById('ds-diag').value.trim();
  const today = new Date().toLocaleDateString('es-AR');
  const dup = p.imagingOrders.find(o => o.date === today && o.studies.join('|') === studies.join('|') && o.zone === zone);
  if (dup) return;
  p.imagingOrders.unshift({ id: 'io_' + Date.now().toString(36), date: today, ts: Date.now(), studies, zone, diag, doctor: odtCurrentDoctorName(), status: 'pedida' });
  saveState();
}
function renderImagingOrdersPanel(p) {
  const orders = p.imagingOrders || [];
  if (!orders.length) return '';
  const lastRxTs = Math.max(0, ...(p.rxImages || []).map(r => Number(String(r.id).replace(/\D/g, '').slice(0, 13)) || 0));
  return `
    <div class="bg-white rounded-2xl border border-slate-200/90 p-4 mb-5 space-y-2 shadow-2xs">
      <p class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Órdenes de estudios pedidas</p>
      ${orders.map(o => {
        const pending = o.status !== 'recibida' && lastRxTs < (o.ts || 0);
        return `<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl ${pending ? 'bg-amber-50 border border-amber-200' : 'bg-slate-50 border border-slate-200'} text-xs">
          <span><strong>${odtEsc(o.date)}</strong> · ${odtEsc(o.studies.join(' + '))}${o.zone ? ' · ' + odtEsc(o.zone) : ''} <span class="text-slate-500">(${odtEsc(o.doctor || '')})</span></span>
          ${pending ? `<span class="flex items-center gap-2"><span class="font-semibold text-amber-800">Falta cargar la placa</span><button onclick="markImagingReceived('${o.id}')" class="px-2 py-1 rounded-lg border border-amber-300 bg-white">Marcar recibida</button></span>` : '<span class="font-semibold text-emerald-700">✓ Recibida</span>'}
        </div>`;
      }).join('')}
    </div>`;
}
function markImagingReceived(id) {
  const p = getPatientById(state.activePatientId);
  const o = (p.imagingOrders || []).find(x => x.id === id);
  if (o) { o.status = 'recibida'; saveState(); render(); }
}
// Al imprimir o mandar la orden, queda registrada en la ficha del paciente
(function hookImagingOrders() {
  const wrap = name => {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function(...args) { odtRegisterImagingOrder(); return orig.apply(this, args); };
  };
  wrap('printCleanDentalScan');
  wrap('sendDentalScanWhatsApp');
})();
