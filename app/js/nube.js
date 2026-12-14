// =========================================================================
// ODONTOS · NUBE, USUARIOS Y GUARDADO
// - Cada clínica tiene varios usuarios (Dirección, Especialista, Secretaría).
// - Dirección invita por email y la persona entra con un código de 8 letras.
// - El estado se guarda por ítem (paciente, turno, cobro...) con versión:
//   si dos personas tocan cosas distintas, no se pisan; si tocan lo mismo,
//   se combinan los cambios campo por campo.
// - El cartel de guardado solo dice "Guardado" cuando la nube confirmó.
// =========================================================================

const SUPABASE_URL = 'https://djxgtdfzboeeksndmcdr.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_rzVU0T9wgxDY3DSedrM1Uw_jLEvr2VE';

// Staging usa la MISMA base que producción (ver docs/BASE.md, sección 2).
// Fuera de los dominios de producción se muestra un cartel fijo para que nadie
// confunda la versión de prueba con la de clientes.
const ODT_PROD_HOSTS = [
  'odontos.net.ar', 'www.odontos.net.ar',
  'proyecto-odon.vercel.app', 'proyecto-odon-agustin-kiehr.vercel.app',
  'proyecto-odon-git-main-agustin-kiehr.vercel.app'
];
if (!ODT_PROD_HOSTS.includes(location.hostname)) {
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div');
    b.id = 'odt-staging-banner';
    b.textContent = 'STAGING · usá solo la Clínica de prueba';
    b.style.cssText = 'position:fixed;bottom:8px;left:50%;transform:translateX(-50%);z-index:9999;' +
      'background:#F59E0B;color:#111827;font:600 12px Inter,sans-serif;padding:4px 12px;border-radius:9999px;' +
      'box-shadow:0 1px 4px rgba(0,0,0,.15);pointer-events:none;white-space:nowrap';
    document.body.appendChild(b);
  });
}

let sbClient = null;
let currentSession = null; // { email, userId, clinicId, clinicName, memberRole, isCloud, isDemo }

// Claves de la pantalla de cada usuario: nunca se suben a la nube
const LOCAL_KEYS = new Set([
  'role', 'currentView', 'activePatientId', 'activeRxId', 'patientSubTab', 'agendaMode', 'agendaCompact',
  'odontogramaViewMode', 'odontogramaTool', 'selectedTeeth', 'unsavedOdontograma', 'unsavedPerio'
]);
// Listas que se guardan elemento por elemento
const COLLECTIONS = ['patients', 'appointments', 'labOrders', 'team', 'cashMovements'];

const sync = {
  base: new Map(),     // clave -> { version, json, deleted }
  lastRev: 0,
  timer: null,
  pullTimer: null,
  inFlight: false,
  again: false,
  failures: 0,
  lastSavedAt: null,
  pendingRemoteRender: false,
  nudge: false,        // avisar a los demás equipos apenas se guarde (Llegó / Que pase)
  tick: 0
};

function odtMaxRole() {
  return currentSession && currentSession.isCloud ? (currentSession.memberRole || 'secretaria') : 'director';
}

function initSupabaseClient() {
  if (window.supabase) {
    sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true }
    });
    sbClient.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') showAuthPanel('recovery');
    });
  }
}

// -------------------------------------------------------------------------
// UTILIDADES
// -------------------------------------------------------------------------
function odtClone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function odtEq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function odtIsObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function odtNewId(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function odtEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function odtToast(msg, tone = 'info') {
  let box = document.getElementById('odt-toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'odt-toasts';
    box.className = 'no-print fixed bottom-4 right-4 z-[70] space-y-2 max-w-xs';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  const colors = tone === 'error' ? 'bg-rose-600' : tone === 'ok' ? 'bg-emerald-600' : 'bg-slate-900';
  el.className = `${colors} text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 5200);
}

// -------------------------------------------------------------------------
// ESTADO <-> ÍTEMS DE LA NUBE
// -------------------------------------------------------------------------
function odtItemKey(kind, id) { return kind + '|' + id; }

// Ordena los elementos nuevos sin perder el orden que el usuario ve (_n)
function odtAssignOrder(arr) {
  if (!Array.isArray(arr)) return;
  arr.forEach((el, i) => {
    if (!odtIsObj(el) || typeof el._n === 'number') return;
    const prev = arr.slice(0, i).reverse().find(x => odtIsObj(x) && typeof x._n === 'number');
    const next = arr.slice(i + 1).find(x => odtIsObj(x) && typeof x._n === 'number');
    if (!prev && !next) el._n = i;
    else if (!prev) el._n = next._n - 1;
    else if (!next) el._n = prev._n + 1;
    else el._n = (prev._n + next._n) / 2;
  });
}

function stateToItems(st) {
  const items = new Map();
  COLLECTIONS.forEach(k => {
    const arr = Array.isArray(st[k]) ? st[k] : [];
    odtAssignOrder(arr);
    arr.forEach(el => {
      if (!odtIsObj(el)) return;
      if (!el.id) el.id = odtNewId(k.slice(0, 3));
      if (k === 'patients' && Array.isArray(el.rxImages) && el.rxImages.some(r => r && r.dataUrl)) {
        // Las placas viajan aparte para que guardar un paciente no suba todas sus imágenes
        const light = odtClone(el);
        light.rxImages = el.rxImages.map(r => {
          if (!r) return r;
          if (!r.id) r.id = odtNewId('rx');
          if (r.dataUrl) items.set(odtItemKey('rx', el.id + ':' + r.id), { kind: 'rx', item_id: el.id + ':' + r.id, data: { dataUrl: r.dataUrl } });
          const { dataUrl, ...rest } = r;
          return rest;
        });
        items.set(odtItemKey(k, el.id), { kind: k, item_id: el.id, data: light });
      } else {
        items.set(odtItemKey(k, el.id), { kind: k, item_id: el.id, data: el });
      }
    });
  });
  Object.keys(st).forEach(key => {
    if (LOCAL_KEYS.has(key) || COLLECTIONS.includes(key)) return;
    if (st[key] === undefined) return;
    items.set(odtItemKey('meta', key), { kind: 'meta', item_id: key, data: { v: st[key] } });
  });
  return items;
}

// Arma el estado compartido a partir de los ítems (sin las claves locales)
function itemsToSharedState(itemsMap) {
  const st = {};
  COLLECTIONS.forEach(k => { st[k] = []; });
  const rx = new Map();
  itemsMap.forEach(it => {
    if (it.deleted || it.data == null) return;
    if (it.kind === 'meta') st[it.item_id] = odtClone(it.data.v);
    else if (it.kind === 'rx') rx.set(it.item_id, it.data.dataUrl);
    else if (COLLECTIONS.includes(it.kind)) st[it.kind].push(odtClone(it.data));
  });
  COLLECTIONS.forEach(k => st[k].sort((a, b) => (a._n ?? 0) - (b._n ?? 0)));
  st.patients.forEach(p => {
    (p.rxImages || []).forEach(r => {
      const url = rx.get(p.id + ':' + r.id);
      if (url) r.dataUrl = url;
    });
  });
  return st;
}

// Combina tres versiones: lo que había (base), lo mío (local) y lo de la nube (remote)
function odtMerge3(base, local, remote) {
  if (odtEq(local, base)) return odtClone(remote);
  if (odtEq(remote, base)) return odtClone(local);
  if (odtIsObj(local) && odtIsObj(remote)) {
    const b = odtIsObj(base) ? base : {};
    const out = odtClone(remote);
    new Set([...Object.keys(local), ...Object.keys(b)]).forEach(k => {
      if (odtEq(local[k], b[k])) return; // no lo toqué
      if (!(k in local)) { delete out[k]; return; }
      out[k] = odtMerge3(b[k], local[k], remote[k]);
    });
    return out;
  }
  const byId = a => Array.isArray(a) && a.every(x => odtIsObj(x) && x.id);
  if (byId(local) && byId(remote) && (base == null || byId(base))) {
    const bm = new Map((base || []).map(x => [x.id, x]));
    const lm = new Map(local.map(x => [x.id, x]));
    // Se parte del orden de la nube y se suman mis altas en el lugar donde las puse
    const out = [];
    remote.forEach(r => {
      const inB = bm.has(r.id), inL = lm.has(r.id);
      if (inL) out.push(odtMerge3(bm.get(r.id), lm.get(r.id), r));
      else if (!inB || !odtEq(r, bm.get(r.id))) out.push(odtClone(r)); // lo borré yo, salvo que allá lo hayan cambiado
    });
    local.forEach((l, i) => {
      if (out.some(x => x.id === l.id)) return;
      if (bm.has(l.id) && odtEq(l, bm.get(l.id))) return; // allá lo borraron y yo no lo toqué
      let at = 0;
      for (let k = i - 1; k >= 0; k--) {
        const idx = out.findIndex(x => x.id === local[k].id);
        if (idx >= 0) { at = idx + 1; break; }
      }
      out.splice(at, 0, odtClone(l));
    });
    return out;
  }
  return odtClone(local); // mismo dato tocado por los dos: gana el último que guarda
}

// -------------------------------------------------------------------------
// INDICADOR DE GUARDADO (honesto)
// -------------------------------------------------------------------------
function setSyncStatus(kind, text) {
  const dot = document.getElementById('sync-dot');
  const lbl = document.getElementById('sync-label');
  const colors = { ok: 'bg-emerald-500', saving: 'bg-amber-400', error: 'bg-rose-500', local: 'bg-slate-400' };
  if (dot) dot.className = 'w-2 h-2 rounded-full ' + (colors[kind] || colors.local);
  if (lbl) {
    lbl.textContent = text;
    lbl.className = kind === 'error' ? 'text-rose-600' : '';
  }
}

function odtPendingCount() {
  if (!currentSession?.isCloud) return 0;
  let n = 0;
  const items = stateToItems(state);
  items.forEach((it, key) => {
    const b = sync.base.get(key);
    if (!b || b.deleted || b.json !== JSON.stringify(it.data)) n++;
  });
  sync.base.forEach((b, key) => { if (!b.deleted && !items.has(key)) n++; });
  return n;
}

// -------------------------------------------------------------------------
// GUARDAR
// -------------------------------------------------------------------------
function saveState() {
  if (!currentSession) return;
  updateHeaderAndBadges();
  if (!currentSession.isCloud) {
    localStorage.setItem(currentSession.isDemo ? 'odontos_tenant_demo_v36' : 'odontos_tenant_' + currentSession.email, JSON.stringify(state));
    return;
  }
  odtWriteCache();
  setSyncStatus('saving', 'Guardando…');
  clearTimeout(sync.timer);
  sync.timer = setTimeout(syncNow, 900);
}

function odtCacheKey() { return 'odt_cache_' + currentSession.clinicId + '_' + currentSession.userId; }

function odtWriteCache() {
  try {
    const shared = {};
    Object.keys(state).forEach(k => { if (!LOCAL_KEYS.has(k)) shared[k] = state[k]; });
    localStorage.setItem(odtCacheKey(), JSON.stringify({
      shared, lastRev: sync.lastRev, base: [...sync.base.entries()], savedAt: Date.now()
    }));
  } catch (e) {
    // Si el navegador se queda sin espacio (muchas placas), seguimos: la nube es la copia buena
  }
}

async function syncNow() {
  if (!currentSession?.isCloud || !sbClient) return;
  if (sync.inFlight) { sync.again = true; return; }
  sync.inFlight = true;
  const nudge = sync.nudge;
  sync.nudge = false;
  try {
    for (let round = 0; round < 4; round++) {
      const items = stateToItems(state);
      const batch = [];
      items.forEach((it, key) => {
        const b = sync.base.get(key);
        const json = JSON.stringify(it.data);
        if (!b || b.deleted || b.json !== json) batch.push({ ...it, deleted: false, base_version: b ? b.version : 0, _json: json });
      });
      sync.base.forEach((b, key) => {
        if (!b.deleted && !items.has(key)) {
          const [kind, ...rest] = key.split('|');
          batch.push({ kind, item_id: rest.join('|'), data: null, deleted: true, base_version: b.version, _json: 'null' });
        }
      });
      if (batch.length === 0) break;

      // Tandas chicas para no mandar paquetes enormes
      const conflicts = [];
      for (let i = 0; i < batch.length; i += 40) {
        const chunk = batch.slice(i, i + 40);
        const payload = chunk.map(({ _json, ...x }) => x);
        const { data, error } = await sbClient.rpc('odt_save_items', { p_clinic: currentSession.clinicId, p_items: payload });
        if (error) throw error;
        (data.saved || []).forEach(s => {
          const sent = chunk.find(c => c.kind === s.kind && c.item_id === s.item_id);
          sync.base.set(odtItemKey(s.kind, s.item_id), { version: s.version, json: sent._json, deleted: sent.deleted });
        });
        conflicts.push(...(data.conflicts || []));
      }
      if (conflicts.length === 0) break;
      odtApplyRemote(conflicts, true);
    }
    sync.failures = 0;
    if (nudge) odtSendNudge();
    sync.lastSavedAt = new Date();
    odtWriteCache();
    setSyncStatus('ok', 'Guardado en la nube · ' + sync.lastSavedAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }));
  } catch (err) {
    sync.failures++;
    if (nudge) sync.nudge = true;
    const wait = Math.min(60, 5 * sync.failures);
    setSyncStatus('error', navigator.onLine ? `No se pudo guardar · reintento en ${wait}s` : 'Sin conexión · se guarda al volver');
    console.error('[OdontOS] Error al guardar en la nube', err);
    if (sync.failures === 1) odtToast('No se pudo guardar en la nube. Los cambios quedan en este equipo y se reintenta solo.', 'error');
    clearTimeout(sync.timer);
    sync.timer = setTimeout(syncNow, wait * 1000);
  } finally {
    sync.inFlight = false;
    if (sync.again) { sync.again = false; setTimeout(syncNow, 50); }
  }
}

// -------------------------------------------------------------------------
// TRAER CAMBIOS DE OTROS USUARIOS
// -------------------------------------------------------------------------
// rows: [{kind, item_id, data, deleted, version, rev}]
function odtApplyRemote(rows, fromConflict = false) {
  if (!rows.length) return false;
  const localItems = stateToItems(state);
  const merged = new Map(localItems);
  let touchedOthers = false;
  rows.forEach(r => {
    const key = odtItemKey(r.kind, r.item_id);
    const b = sync.base.get(key);
    if (b && b.version >= r.version && !fromConflict) return; // ya lo tengo
    const local = localItems.get(key);
    const baseData = b && !b.deleted ? JSON.parse(b.json) : undefined;
    const localData = local ? local.data : undefined;
    const localDirty = !odtEq(localData === undefined ? null : localData, baseData === undefined ? null : baseData);
    const remoteData = r.deleted ? undefined : r.data;
    let finalData;
    if (!localDirty) finalData = remoteData;
    else if (remoteData === undefined) finalData = localData; // lo borraron allá pero yo lo cambié: lo conservo
    else if (localData === undefined) finalData = undefined;   // lo borré yo
    else finalData = odtMerge3(baseData, localData, remoteData);
    if (finalData === undefined) merged.delete(key);
    else merged.set(key, { kind: r.kind, item_id: r.item_id, data: finalData });
    sync.base.set(key, { version: r.version, json: JSON.stringify(remoteData === undefined ? null : remoteData), deleted: !!r.deleted });
    touchedOthers = true;
  });
  if (!touchedOthers) return false;
  const shared = itemsToSharedState(merged);
  Object.keys(state).forEach(k => { if (!LOCAL_KEYS.has(k) && !(k in shared)) delete state[k]; });
  Object.assign(state, shared);
  if (state.activePatientId && !state.patients.some(p => p.id === state.activePatientId)) {
    state.activePatientId = state.patients[0]?.id || null;
    if (state.currentView === 'paciente') state.currentView = 'pacientes';
  }
  return true;
}

function odtUserIsBusy() {
  const a = document.activeElement;
  const typing = a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName);
  const modalOpen = [...document.querySelectorAll('.modal-backdrop')].some(m => !m.classList.contains('hidden'));
  return typing || modalOpen || state.unsavedOdontograma || state.unsavedPerio;
}

async function pullRemote(force = false) {
  if (!currentSession?.isCloud || !sbClient) return;
  if (document.hidden && !force) return;
  if (sync.inFlight) { if (force) setTimeout(() => pullRemote(true), 1500); return; }
  try {
    const rows = await odtFetchItems(sync.lastRev);
    if (rows.length === 0 || sync.inFlight) return;
    const before = JSON.stringify((state.appointments || []).map(a => [a.id, a.status, a.calledAt || '']));
    const changed = odtApplyRemote(rows);
    sync.lastRev = Math.max(sync.lastRev, ...rows.map(r => r.rev));
    if (!changed) { odtWriteCache(); return; }
    odtWriteCache();
    odtNotifyArrivals(before);
    if (odtUserIsBusy()) sync.pendingRemoteRender = true;
    else { sync.pendingRemoteRender = false; render(); }
    if (odtPendingCount() > 0) { clearTimeout(sync.timer); sync.timer = setTimeout(syncNow, 300); }
  } catch (e) {
    console.warn('[OdontOS] No se pudieron traer cambios', e);
  }
}

async function odtFetchItems(sinceRev = 0) {
  const all = [];
  const page = 500;
  for (let from = 0; ; from += page) {
    const { data, error } = await sbClient.from('odt_items')
      .select('kind,item_id,data,deleted,version,rev')
      .eq('clinic_id', currentSession.clinicId)
      .gt('rev', sinceRev)
      .order('rev', { ascending: true })
      .range(from, from + page - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < page) break;
  }
  return all;
}

// -------------------------------------------------------------------------
// AVISO DE LLEGADA (Secretaría → profesional)
// Secretaría toca "Llegó" y al profesional de ese turno le aparece al instante
// un aviso con sonido y el botón "Que pase". Cuando lo toca, Secretaría lo ve.
// No usa tablas nuevas: el dato viaja en el turno (calledAt / calledBy) y un
// mensaje en vivo de Supabase, sin datos del paciente, solo dice "traé los
// cambios ya". Si el mensaje en vivo no llega, la revisión cada 8 s lo cubre.
// -------------------------------------------------------------------------
const odtLlego = { channel: null, audio: null, repeat: null, titleBase: null };

function odtHoraAR() {
  return new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
}

// "Dra. Lucía Pérez" y "lucia perez" son la misma persona
function odtNormName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(dra|dr|od|odont|lic)\b\.?/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function odtMyDoctorKey() {
  return currentSession?.isCloud ? 'odt_mi_profesional_' + currentSession.clinicId + '_' + currentSession.userId : 'odt_mi_profesional_demo';
}

// Qué nombre de la agenda es el de este usuario
function odtMyDoctorName() {
  const team = state.team || [];
  const saved = localStorage.getItem(odtMyDoctorKey());
  if (saved && team.some(d => d.name === saved)) return saved;
  if (!currentSession?.isCloud) return state.clinicProfile?.ownerDoctor || '';
  const me = odtNormName(currentSession.displayName);
  if (!me) return '';
  const hit = team.find(d => {
    const n = odtNormName(d.name);
    return n && (n === me || n.includes(me) || me.includes(n));
  });
  return hit ? hit.name : '';
}

function odtSetMyDoctor(name) {
  if (name) localStorage.setItem(odtMyDoctorKey(), name);
  else localStorage.removeItem(odtMyDoctorKey());
  render();
}

function odtApptIsMine(a) {
  if (!a || state.role === 'secretaria') return false;
  if (!a.doctor) return state.role === 'director';
  const mine = odtMyDoctorName();
  return !!mine && odtNormName(a.doctor) === odtNormName(mine);
}

// ---- Sonido (el navegador lo permite después del primer toque en la página)
function odtUnlockAudio() {
  try {
    if (!odtLlego.audio) odtLlego.audio = new (window.AudioContext || window.webkitAudioContext)();
    if (odtLlego.audio.state === 'suspended') odtLlego.audio.resume();
  } catch (e) {}
}
document.addEventListener('pointerdown', odtUnlockAudio, { capture: true });
document.addEventListener('keydown', odtUnlockAudio, { capture: true });

function odtChime(tipo = 'llego') {
  const ctx = odtLlego.audio;
  if (!ctx || ctx.state !== 'running') return;
  const notes = tipo === 'pasa' ? [660, 990] : [880, 660, 880];
  notes.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    const t = ctx.currentTime + i * 0.24;
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.24);
  });
}

// Aviso del sistema si la pestaña está en segundo plano y el usuario lo permitió
function odtSystemNotify(title, body, tag) {
  try {
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    const n = new Notification(title, { body, tag, requireInteraction: true });
    n.onclick = () => { window.focus(); n.close(); };
  } catch (e) {}
}

async function odtActivarAvisos() {
  odtUnlockAudio();
  try {
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch (e) {}
  localStorage.setItem('odt_avisos_activos', '1');
  setTimeout(() => odtChime('llego'), 80);
  odtToast('Avisos activados en este equipo. Así va a sonar cuando llegue un paciente.', 'ok');
  render();
}

// Tarjeta en Inicio para el profesional: elegir su nombre en la agenda y activar el sonido
function odtLlegoSetupCard() {
  if (state.role === 'secretaria') return '';
  const team = state.team || [];
  const mine = odtMyDoctorName();
  const needName = team.length > 0 && !mine;
  const needSound = !localStorage.getItem('odt_avisos_activos');
  if (!needName && !needSound) return '';
  return `
    <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="text-xs text-slate-600">
        <p class="font-semibold text-slate-900 text-sm">🔔 Aviso de llegada de pacientes</p>
        <p class="mt-0.5">Cuando Secretaría toque "Llegó" en uno de tus turnos, te aparece acá con sonido y respondés "Que pase" sin salir del consultorio.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        ${needName ? `
          <label class="text-xs text-slate-500">¿Cuál sos en la agenda?</label>
          <select onchange="odtSetMyDoctor(this.value)" class="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white">
            <option value="">Elegir…</option>
            ${team.map(d => `<option value="${odtEsc(d.name)}">${odtEsc(d.name)}</option>`).join('')}
          </select>` : ''}
        ${needSound ? `<button onclick="odtActivarAvisos()" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Activar sonido en este equipo</button>` : ''}
      </div>
    </div>`;
}

// ---- Tarjetas de aviso (arriba al centro, encima de todo)
function odtLlegoBox() {
  let box = document.getElementById('odt-llego-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'odt-llego-box';
    box.className = 'no-print fixed top-3 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-1.5rem)] max-w-md space-y-2';
    document.body.appendChild(box);
  }
  return box;
}

function odtLlegoTitle() {
  const n = document.querySelectorAll('#odt-llego-box [data-llego="llego"]').length;
  if (odtLlego.titleBase === null) odtLlego.titleBase = document.title;
  document.title = n ? `(${n}) 🔔 Llegó · ${odtLlego.titleBase}` : odtLlego.titleBase;
  clearInterval(odtLlego.repeat);
  // Repite el sonido cada 20 s (hasta 3 veces) mientras haya alguien esperando respuesta
  if (n) {
    let veces = 0;
    odtLlego.repeat = setInterval(() => {
      if (++veces > 3 || !document.querySelector('#odt-llego-box [data-llego="llego"]')) return clearInterval(odtLlego.repeat);
      odtChime('llego');
    }, 20000);
  }
}

function odtShowLlegoAlert(a) {
  const box = odtLlegoBox();
  if (box.querySelector(`[data-ap="${CSS.escape(a.id)}"][data-llego="llego"]`)) return;
  const p = getPatientById(a.patientId);
  const nombre = p ? p.name : 'Paciente';
  const el = document.createElement('div');
  el.dataset.ap = a.id;
  el.dataset.llego = 'llego';
  el.className = 'bg-amber-50 border-2 border-amber-300 rounded-2xl shadow-xl p-4';
  el.innerHTML = `
    <p class="text-[11px] font-bold text-amber-800 uppercase tracking-wide">🔔 Llegó tu paciente</p>
    <p class="text-base font-bold text-slate-900 mt-1">${odtEsc(nombre)}</p>
    <p class="text-xs text-slate-600 mt-0.5">Turno ${odtEsc(a.time || '')} hs${a.chair ? ' · ' + odtEsc(a.chair) : ''}${a.arrivedAt ? ' · en sala desde ' + odtEsc(a.arrivedAt) : ''}</p>
    <div class="flex gap-2 mt-3">
      <button data-accion="pase" class="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">Que pase</button>
      <button data-accion="luego" class="px-3.5 py-2.5 rounded-xl bg-white border border-amber-200 text-amber-800 text-xs font-semibold">En un momento</button>
    </div>`;
  el.querySelector('[data-accion="pase"]').onclick = () => odtQuePase(a.id);
  el.querySelector('[data-accion="luego"]').onclick = () => { el.remove(); odtLlegoTitle(); };
  box.appendChild(el);
  odtChime('llego');
  odtSystemNotify('🔔 Llegó ' + nombre, `Turno ${a.time || ''} hs${a.chair ? ' · ' + a.chair : ''}`, 'odt-llego-' + a.id);
  odtLlegoTitle();
}

// Secretaría ve que el profesional respondió
function odtShowPaseAlert(a) {
  const box = odtLlegoBox();
  box.querySelectorAll(`[data-ap="${CSS.escape(a.id)}"]`).forEach(x => x.remove());
  const p = getPatientById(a.patientId);
  const nombre = p ? p.name : 'el paciente';
  const quien = a.calledBy || a.doctor || 'El profesional';
  const el = document.createElement('div');
  el.dataset.ap = a.id;
  el.dataset.llego = 'pasa';
  el.className = 'bg-emerald-50 border-2 border-emerald-300 rounded-2xl shadow-xl p-4';
  el.innerHTML = `
    <p class="text-[11px] font-bold text-emerald-800 uppercase tracking-wide">✅ ${odtEsc(quien)} lo leyó</p>
    <p class="text-base font-bold text-slate-900 mt-1">Que pase ${odtEsc(nombre)}</p>
    <p class="text-xs text-slate-600 mt-0.5">${a.chair ? odtEsc(a.chair) + ' · ' : ''}respondió a las ${odtEsc(a.calledAt || '')}</p>
    <div class="flex mt-3"><button data-accion="ok" class="flex-1 px-4 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-xs font-semibold">Listo</button></div>`;
  el.querySelector('[data-accion="ok"]').onclick = () => { el.remove(); odtLlegoTitle(); };
  box.appendChild(el);
  odtChime('pasa');
  odtSystemNotify('✅ Que pase ' + nombre, quien + (a.chair ? ' · ' + a.chair : ''), 'odt-pasa-' + a.id);
  setTimeout(() => { el.remove(); odtLlegoTitle(); }, 60000);
}

function odtCloseLlego(apId) {
  document.querySelectorAll(`#odt-llego-box [data-ap="${CSS.escape(apId)}"][data-llego="llego"]`).forEach(x => x.remove());
  odtLlegoTitle();
}

function odtClearLlegoAlerts() {
  const box = document.getElementById('odt-llego-box');
  if (box) box.innerHTML = '';
  clearInterval(odtLlego.repeat);
  if (odtLlego.titleBase !== null) document.title = odtLlego.titleBase;
}

// El profesional responde "Que pase"
function odtQuePase(apId) {
  const ap = (state.appointments || []).find(a => a.id === apId);
  odtCloseLlego(apId);
  if (!ap || ap.status !== 'en_sala') return;
  ap.calledAt = odtHoraAR();
  ap.calledBy = odtMyDoctorName() || currentSession?.displayName || ap.doctor || '';
  odtNudgeSoon();
  saveState();
  render();
}

// Se llama después de traer cambios de otros usuarios
function odtNotifyArrivals(beforeJson) {
  try {
    const before = new Map(JSON.parse(beforeJson).map(([id, st, called]) => [id, { st, called: called || '' }]));
    (state.appointments || []).forEach(a => {
      const b = before.get(a.id) || {};
      const p = getPatientById(a.patientId);
      const nombre = p ? p.name : 'un paciente';
      // Ya no está en sala o ya lo llamaron (por ejemplo desde otro equipo): cerrar el aviso
      if (a.status !== 'en_sala' || a.calledAt) odtCloseLlego(a.id);
      if (a.date !== TODAY_ISO || a.status !== 'en_sala') return;
      // Secretaría marcó que llegó
      if (b.st !== 'en_sala' && !a.calledAt) {
        if (odtApptIsMine(a)) odtShowLlegoAlert(a);
        else if (state.role === 'director') odtToast(`🔔 Llegó ${nombre} · ${a.time} hs · ${a.chair || ''} · ${a.doctor || ''}`, 'ok');
      }
      // El profesional respondió "Que pase"
      if (a.calledAt && a.calledAt !== b.called) {
        if (state.role === 'secretaria') odtShowPaseAlert(a);
        else if (!odtApptIsMine(a)) odtToast(`✅ ${a.calledBy || a.doctor || 'Profesional'}: que pase ${nombre}`, 'ok');
      }
    });
  } catch (e) {
    console.warn('[OdontOS] Aviso de llegada', e);
  }
}

// ---- Canal en vivo de la clínica (solo un "toque", sin datos)
// Marca que hay que avisar y sube ya, sin esperar la pausa normal de guardado
function odtNudgeSoon() {
  sync.nudge = true;
  setTimeout(() => {
    if (sync.nudge && currentSession?.isCloud) { clearTimeout(sync.timer); syncNow(); }
  }, 50);
}

function odtSendNudge() {
  try { if (odtLlego.channel) odtLlego.channel.send({ type: 'broadcast', event: 'cambio', payload: {} }); } catch (e) {}
}

function odtStartRealtime() {
  odtStopRealtime();
  if (!sbClient || typeof sbClient.channel !== 'function' || !currentSession?.isCloud) return;
  try {
    odtLlego.channel = sbClient.channel('odt-clinica-' + currentSession.clinicId, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'cambio' }, () => pullRemote(true))
      .subscribe(status => { if (status !== 'SUBSCRIBED') console.info('[OdontOS] Avisos en vivo:', status); });
  } catch (e) {
    console.warn('[OdontOS] No se pudo abrir el canal en vivo; se sigue revisando cada 8 s', e);
  }
}

function odtStopRealtime() {
  if (odtLlego.channel && sbClient) { try { sbClient.removeChannel(odtLlego.channel); } catch (e) {} }
  odtLlego.channel = null;
}

function odtStartPulling() {
  clearInterval(sync.pullTimer);
  sync.pullTimer = setInterval(() => {
    if (sync.pendingRemoteRender && !odtUserIsBusy()) { sync.pendingRemoteRender = false; render(); }
    // Con la pestaña en segundo plano también se revisa (más espaciado) para no perder un "Llegó"
    sync.tick++;
    pullRemote(sync.tick % 3 === 0);
  }, 8000);
}

window.addEventListener('focus', () => pullRemote());
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullRemote(); });
window.addEventListener('online', () => { if (currentSession?.isCloud) syncNow(); });
window.addEventListener('beforeunload', (e) => {
  if (currentSession?.isCloud && odtPendingCount() > 0) { e.preventDefault(); e.returnValue = ''; }
});

// -------------------------------------------------------------------------
// ABRIR UNA CLÍNICA
// -------------------------------------------------------------------------
function odtLocalDefaults(memberRole) {
  return {
    role: memberRole || 'director', currentView: 'inicio', activePatientId: null, activeRxId: null,
    patientSubTab: 'odontograma', agendaMode: 'semana', agendaCompact: false, odontogramaViewMode: 'completo',
    odontogramaTool: 'select', selectedTeeth: [], unsavedOdontograma: false, unsavedPerio: false
  };
}

async function openClinic(clinic, initialSharedState) {
  const { data: { session } } = await sbClient.auth.getSession();
  if (!session) return showAuthPanel('login');
  currentSession = {
    email: session.user.email, userId: session.user.id, clinicId: clinic.clinic_id,
    clinicName: clinic.name, memberRole: clinic.role, displayName: clinic.display_name, isCloud: true, isDemo: false
  };
  localStorage.setItem('odontos_active_session', JSON.stringify({ isCloud: true, clinicId: clinic.clinic_id }));
  sync.base = new Map(); sync.lastRev = 0; sync.failures = 0;

  showAuthPanel('loading');
  let rows = [];
  let offline = false;
  try {
    rows = await odtFetchItems(0);
  } catch (e) {
    offline = true;
  }

  let cache = null;
  try { cache = JSON.parse(localStorage.getItem(odtCacheKey()) || 'null'); } catch (e) {}

  state = odtLocalDefaults(clinic.role);
  if (offline) {
    if (!cache) { showAuthPanel('login'); return showAuthError('No hay conexión con la nube. Probá de nuevo en un rato.'); }
    sync.base = new Map(cache.base || []); sync.lastRev = cache.lastRev || 0;
    Object.assign(state, cache.shared);
  } else {
    rows.forEach(r => {
      sync.base.set(odtItemKey(r.kind, r.item_id), { version: r.version, json: JSON.stringify(r.deleted ? null : r.data), deleted: r.deleted });
      if (r.rev > sync.lastRev) sync.lastRev = r.rev;
    });
    const remoteMap = new Map(rows.map(r => [odtItemKey(r.kind, r.item_id), r]));
    Object.assign(state, itemsToSharedState(remoteMap));
    // Cambios hechos en este equipo que no llegaron a subir (por ejemplo, sin conexión)
    if (cache && cache.base) {
      const cacheBase = new Map(cache.base);
      const cachedItems = stateToItems({ ...odtLocalDefaults(), ...cache.shared });
      const pending = [];
      cachedItems.forEach((it, key) => {
        const cb = cacheBase.get(key);
        if (!cb || cb.json !== JSON.stringify(it.data)) pending.push(it);
      });
      if (pending.length) {
        const merged = stateToItems(state);
        pending.forEach(it => {
          const key = odtItemKey(it.kind, it.item_id);
          const cb = cacheBase.get(key);
          const baseData = cb && !cb.deleted ? JSON.parse(cb.json) : undefined;
          const remote = merged.get(key);
          merged.set(key, { ...it, data: remote ? odtMerge3(baseData, it.data, remote.data) : it.data });
        });
        Object.assign(state, itemsToSharedState(merged));
        odtToast(`Se recuperaron ${pending.length} cambio(s) que habían quedado sin subir.`, 'ok');
      }
    }
  }

  // Clínica recién creada: carga inicial
  if (!state.clinicProfile) {
    const fresh = initialSharedState || createBlankClinicState(clinic.name, clinic.display_name || 'Dirección', '', true);
    Object.keys(fresh).forEach(k => { if (!LOCAL_KEYS.has(k)) state[k] = fresh[k]; });
  }
  if (!state.catalog) state.catalog = getSuggested52Catalog();
  if (!state.team) state.team = [];
  if (!state.labOrders) state.labOrders = [];
  if (!state.dayNotes) state.dayNotes = {};
  ['patients', 'appointments', 'cashMovements'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  state.activePatientId = state.patients[0]?.id || null;

  enterAppShell();
  if (offline) setSyncStatus('error', 'Sin conexión · trabajando con la copia de este equipo');
  else setSyncStatus('ok', 'Guardado en la nube');
  if (odtPendingCount() > 0) syncNow();
  odtStartPulling();
  odtStartRealtime();
}

function enterAppShell() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('sidebar-clinic-name').textContent = state.clinicProfile?.name || currentSession.clinicName || 'OdontOS';
  document.getElementById('sidebar-user-email').textContent = currentSession.email;
  const roleNames = { director: 'Dirección', profesional: 'Especialista', secretaria: 'Secretaría' };
  document.getElementById('tenant-indicator').textContent = currentSession.isCloud
    ? `${currentSession.displayName || currentSession.email} · ${roleNames[currentSession.memberRole] || ''}`
    : (currentSession.isDemo ? 'Demo · solo en este navegador' : 'Cuenta local');
  const resetBtn = document.getElementById('btn-reset-demo');
  if (resetBtn) resetBtn.classList.toggle('hidden', !currentSession.isDemo);
  odtApplyRoleSelector();
  render();
}

// El selector de permisos solo muestra lo que el usuario puede usar
function odtApplyRoleSelector() {
  const sel = document.getElementById('role-selector');
  if (!sel) return;
  const rank = { secretaria: 0, profesional: 1, director: 2 };
  const max = odtMaxRole();
  [...sel.options].forEach(o => { o.disabled = rank[o.value] > rank[max]; o.hidden = o.disabled; });
  if (rank[state.role] > rank[max]) state.role = max;
  sel.value = state.role;
  sel.disabled = max === 'secretaria';
}

// Para el modo Demo y cuentas locales (sin nube)
function startSession(sessionObj, loadedState) {
  currentSession = sessionObj;
  if (!loadedState.catalog) loadedState.catalog = getSuggested52Catalog();
  if (!loadedState.team) loadedState.team = getInitialDemoState().team;
  if (!loadedState.labOrders) loadedState.labOrders = [];
  if (!loadedState.dayNotes) loadedState.dayNotes = {};
  if (!loadedState.clinicProfile) loadedState.clinicProfile = { name: sessionObj.clinicName, ownerDoctor: 'Dr. Titular', license: '' };
  state = loadedState;
  localStorage.setItem('odontos_active_session', JSON.stringify(sessionObj));
  enterAppShell();
  setSyncStatus('local', sessionObj.isDemo ? 'Demo · no se sube a la nube' : 'Guardado en este equipo');
}

function enterDemoAccount() {
  const raw = localStorage.getItem('odontos_tenant_demo_v36');
  const demoState = raw ? JSON.parse(raw) : getInitialDemoState();
  startSession({ email: 'demo@odontos.app', userId: 'demo', clinicName: 'Clínica Demo OdontOS', isCloud: false, isDemo: true }, demoState);
}

function resetDemoData() {
  if (!currentSession?.isDemo) return;
  if (!confirm('¿Volver la demo a los datos de ejemplo?')) return;
  localStorage.removeItem('odontos_tenant_demo_v36');
  enterDemoAccount();
}

async function logoutSession() {
  if (currentSession?.isCloud && odtPendingCount() > 0) {
    await syncNow();
    if (odtPendingCount() > 0 && !confirm('Hay cambios que todavía no se subieron a la nube. Si salís ahora, quedan guardados solo en este equipo hasta que vuelvas a entrar. ¿Salir igual?')) return;
  }
  clearInterval(sync.pullTimer);
  clearTimeout(sync.timer);
  odtStopRealtime();
  odtClearLlegoAlerts();
  if (currentSession?.isCloud && sbClient) await sbClient.auth.signOut();
  currentSession = null;
  localStorage.removeItem('odontos_active_session');
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  showAuthPanel('login');
}

// -------------------------------------------------------------------------
// PANTALLA DE INGRESO
// -------------------------------------------------------------------------
const AUTH_PANELS = ['login', 'register', 'join', 'forgot', 'recovery', 'setup', 'choose', 'loading'];

function showAuthPanel(name) {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app-shell').classList.add('hidden');
  AUTH_PANELS.forEach(p => {
    const el = document.getElementById('auth-panel-' + p);
    if (el) el.classList.toggle('hidden', p !== name);
  });
  const tabs = document.getElementById('auth-tabs');
  if (tabs) tabs.classList.toggle('hidden', !['login', 'register', 'join'].includes(name));
  ['login', 'register', 'join'].forEach(t => {
    const b = document.getElementById('tab-auth-' + t);
    if (b) b.className = t === name ? 'py-2 rounded-lg bg-white text-slate-900 shadow-2xs' : 'py-2 rounded-lg text-slate-600';
  });
  const demo = document.getElementById('auth-demo-box');
  if (demo) demo.classList.toggle('hidden', !['login', 'register', 'join'].includes(name));
  hideAuthMessages();
}
function switchAuthTab(tab) { showAuthPanel(tab); }

function hideAuthMessages() {
  ['auth-error', 'auth-info'].forEach(id => document.getElementById(id)?.classList.add('hidden'));
}
function showAuthError(msg) {
  const box = document.getElementById('auth-error');
  box.textContent = msg;
  box.classList.remove('hidden');
  document.getElementById('auth-info')?.classList.add('hidden');
}
function showAuthInfo(msg) {
  const box = document.getElementById('auth-info');
  box.textContent = msg;
  box.classList.remove('hidden');
  document.getElementById('auth-error')?.classList.add('hidden');
}

function odtFriendlyError(err) {
  const m = (err && (err.message || err.error_description || String(err))) || 'Error desconocido';
  if (/Invalid login credentials/i.test(m)) return 'Email o contraseña incorrectos.';
  if (/already registered|already been registered/i.test(m)) return 'Ese email ya tiene cuenta. Ingresá con tu contraseña.';
  if (/Password should be at least/i.test(m)) return 'La contraseña tiene que tener al menos 6 caracteres.';
  if (/Email not confirmed/i.test(m)) return 'Falta confirmar el email. Revisá tu casilla (y la carpeta de spam).';
  if (/rate limit|too many/i.test(m)) return 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión con el servidor. Revisá internet y probá de nuevo.';
  return m;
}

function odtBusy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Un momento…'; btn.disabled = true; btn.classList.add('opacity-70'); }
  else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; btn.classList.remove('opacity-70'); }
}

async function handleAuthLogin(e) {
  e.preventDefault();
  if (!sbClient) return showAuthError('No se pudo cargar la conexión con la nube. Recargá la página.');
  const btn = e.submitter;
  odtBusy(btn, true, 'Ingresando…');
  const email = document.getElementById('login-email').value.trim().toLowerCase();
  const pass = document.getElementById('login-pass').value;
  const { error } = await sbClient.auth.signInWithPassword({ email, password: pass });
  odtBusy(btn, false);
  if (error) return showAuthError(odtFriendlyError(error));
  await afterLogin();
}

async function handleAuthRegister(e) {
  e.preventDefault();
  if (!sbClient) return showAuthError('No se pudo cargar la conexión con la nube. Recargá la página.');
  const btn = e.submitter;
  const clinic = document.getElementById('reg-clinic').value.trim();
  const doctor = document.getElementById('reg-doctor').value.trim();
  const license = document.getElementById('reg-license').value.trim();
  const email = document.getElementById('reg-email').value.trim().toLowerCase();
  const pass = document.getElementById('reg-pass').value;
  const seedPrices = document.getElementById('reg-seed-prices').checked;
  odtBusy(btn, true, 'Creando consultorio…');
  try {
    const session = await odtSignUpOrIn(email, pass);
    if (!session) { odtBusy(btn, false); return showAuthInfo('Te mandamos un email para confirmar la cuenta. Confirmalo y después ingresá desde "Ingresar".'); }
    const { data: clinicId, error } = await sbClient.rpc('odt_create_clinic', { p_name: clinic, p_display_name: doctor });
    if (error) throw error;
    const fresh = createBlankClinicState(clinic, doctor, license, seedPrices);
    await openClinic({ clinic_id: clinicId, name: clinic, role: 'director', display_name: doctor }, fresh);
  } catch (err) {
    showAuthPanel('register');
    showAuthError(odtFriendlyError(err));
  } finally { odtBusy(btn, false); }
}

async function handleAuthJoin(e) {
  e.preventDefault();
  if (!sbClient) return showAuthError('No se pudo cargar la conexión con la nube. Recargá la página.');
  const btn = e.submitter;
  const name = document.getElementById('join-name').value.trim();
  const email = document.getElementById('join-email').value.trim().toLowerCase();
  const pass = document.getElementById('join-pass').value;
  const code = document.getElementById('join-code').value.trim();
  odtBusy(btn, true, 'Sumándote a la clínica…');
  try {
    const session = await odtSignUpOrIn(email, pass);
    if (!session) { odtBusy(btn, false); return showAuthInfo('Te mandamos un email para confirmar la cuenta. Confirmalo, ingresá y cargá el código.'); }
    await odtJoinWithCode(code, name);
  } catch (err) {
    showAuthPanel('join');
    showAuthError(odtFriendlyError(err));
  } finally { odtBusy(btn, false); }
}

async function odtJoinWithCode(code, name) {
  const { data: clinicId, error } = await sbClient.rpc('odt_accept_invite', { p_code: code });
  if (error) throw error;
  const { data: clinics, error: e2 } = await sbClient.rpc('odt_my_clinics');
  if (e2) throw e2;
  const c = clinics.find(x => x.clinic_id === clinicId);
  if (name && c && !c.display_name) c.display_name = name;
  await openClinic(c);
}

// Crea la cuenta; si ya existía, entra con esa contraseña
async function odtSignUpOrIn(email, pass) {
  const { data, error } = await sbClient.auth.signUp({
    email, password: pass, options: { emailRedirectTo: window.location.origin + '/' }
  });
  if (error && /already registered|already been registered/i.test(error.message)) {
    const r = await sbClient.auth.signInWithPassword({ email, password: pass });
    if (r.error) throw new Error('Ese email ya tiene cuenta y la contraseña no coincide. Usá "¿Olvidaste tu contraseña?" si no te acordás.');
    return r.data.session;
  }
  if (error) throw error;
  // Si el email ya existía, Supabase devuelve un usuario sin identidades y sin sesión
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    const r = await sbClient.auth.signInWithPassword({ email, password: pass });
    if (r.error) throw new Error('Ese email ya tiene cuenta y la contraseña no coincide. Usá "¿Olvidaste tu contraseña?" si no te acordás.');
    return r.data.session;
  }
  return data.session;
}

async function afterLogin() {
  showAuthPanel('loading');
  try {
    const { data: clinics, error } = await sbClient.rpc('odt_my_clinics');
    if (error) throw error;
    if (clinics.length === 1) return openClinic(clinics[0]);
    if (clinics.length > 1) return renderClinicChooser(clinics);
    await renderSetupPanel();
  } catch (err) {
    showAuthPanel('login');
    showAuthError(odtFriendlyError(err));
  }
}

function renderClinicChooser(clinics) {
  const roleNames = { director: 'Dirección', profesional: 'Especialista', secretaria: 'Secretaría' };
  document.getElementById('auth-choose-list').innerHTML = clinics.map((c, i) => `
    <button onclick='odtChooseClinic(${i})' class="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition">
      <span class="block font-semibold text-sm text-slate-900">${odtEsc(c.name)}</span>
      <span class="block text-[11px] text-slate-500">${roleNames[c.role] || c.role}</span>
    </button>`).join('');
  window.__odtClinics = clinics;
  showAuthPanel('choose');
}
function odtChooseClinic(i) { openClinic(window.__odtClinics[i]); }

let odtLegacyState = null;
async function renderSetupPanel() {
  const { data: { session } } = await sbClient.auth.getSession();
  odtLegacyState = null;
  try {
    const { data: row } = await sbClient.from('clinic_workspaces').select('clinic_name,state_json').eq('user_id', session.user.id).maybeSingle();
    if (row?.state_json) odtLegacyState = row.state_json;
  } catch (e) {}
  document.getElementById('setup-email').textContent = session.user.email;
  document.getElementById('setup-legacy').classList.toggle('hidden', !odtLegacyState);
  if (odtLegacyState) document.getElementById('setup-legacy-name').textContent = odtLegacyState.clinicProfile?.name || 'tu consultorio';
  showAuthPanel('setup');
}

async function handleSetupJoin(e) {
  e.preventDefault();
  const btn = e.submitter;
  odtBusy(btn, true, 'Sumándote…');
  try { await odtJoinWithCode(document.getElementById('setup-code').value.trim(), ''); }
  catch (err) { showAuthPanel('setup'); showAuthError(odtFriendlyError(err)); }
  finally { odtBusy(btn, false); }
}

async function handleSetupCreate(e) {
  e.preventDefault();
  const btn = e.submitter;
  const clinic = document.getElementById('setup-clinic').value.trim();
  const doctor = document.getElementById('setup-doctor').value.trim();
  odtBusy(btn, true, 'Creando…');
  try {
    const { data: clinicId, error } = await sbClient.rpc('odt_create_clinic', { p_name: clinic, p_display_name: doctor });
    if (error) throw error;
    await openClinic({ clinic_id: clinicId, name: clinic, role: 'director', display_name: doctor }, createBlankClinicState(clinic, doctor, '', true));
  } catch (err) { showAuthPanel('setup'); showAuthError(odtFriendlyError(err)); }
  finally { odtBusy(btn, false); }
}

async function handleSetupLegacy() {
  if (!odtLegacyState) return;
  const name = odtLegacyState.clinicProfile?.name || 'Mi consultorio';
  const doctor = odtLegacyState.clinicProfile?.ownerDoctor || '';
  try {
    showAuthPanel('loading');
    const { data: clinicId, error } = await sbClient.rpc('odt_create_clinic', { p_name: name, p_display_name: doctor });
    if (error) throw error;
    await openClinic({ clinic_id: clinicId, name, role: 'director', display_name: doctor }, odtLegacyState);
    odtToast('Listo: tu consultorio anterior quedó en la nube nueva.', 'ok');
  } catch (err) { showAuthPanel('setup'); showAuthError(odtFriendlyError(err)); }
}

async function handleForgot(e) {
  e.preventDefault();
  const email = document.getElementById('forgot-email').value.trim().toLowerCase();
  const { error } = await sbClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' });
  if (error) return showAuthError(odtFriendlyError(error));
  showAuthInfo('Si ese email tiene cuenta, te llega un link para crear una contraseña nueva. Revisá también spam.');
}

async function handleRecovery(e) {
  e.preventDefault();
  const pass = document.getElementById('recovery-pass').value;
  const { error } = await sbClient.auth.updateUser({ password: pass });
  if (error) return showAuthError(odtFriendlyError(error));
  odtToast('Contraseña actualizada.', 'ok');
  await afterLogin();
}

// -------------------------------------------------------------------------
// EQUIPO: USUARIOS Y ACCESOS (se muestra dentro de "Equipo y Horarios")
// -------------------------------------------------------------------------
const odtTeam = { loaded: false, loading: false, members: [], invites: [], lastCode: null };

async function odtLoadTeam() {
  if (!currentSession?.isCloud || odtTeam.loading) return;
  odtTeam.loading = true;
  try {
    const { data: members } = await sbClient.from('odt_members').select('user_id,email,role,display_name,created_at').eq('clinic_id', currentSession.clinicId).order('created_at');
    let invites = [];
    if (currentSession.memberRole === 'director') {
      const r = await sbClient.from('odt_invites').select('id,email,role,display_name,code,created_at,accepted_at').eq('clinic_id', currentSession.clinicId).is('accepted_at', null).order('created_at');
      invites = r.data || [];
    }
    odtTeam.members = members || [];
    odtTeam.invites = invites;
    odtTeam.loaded = true;
  } finally {
    odtTeam.loading = false;
    if (state.currentView === 'equipo') render();
  }
}

function odtInviteMessage(inv) {
  const url = window.location.origin + '/';
  return `Hola${inv.display_name ? ' ' + inv.display_name : ''}! Te sumé a ${state.clinicProfile?.name || 'la clínica'} en OdontOS.\n\n1. Entrá a ${url}\n2. Tocá "Tengo invitación"\n3. Usá este email: ${inv.email}\n4. Elegí una contraseña y poné el código: ${inv.code}`;
}

function renderAccesosSection() {
  if (!currentSession?.isCloud) {
    return `<div class="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-800">
      Estás en modo ${currentSession?.isDemo ? 'Demo' : 'local'}: los usuarios y accesos se manejan cuando la clínica está en la nube (ingresando con email).</div>`;
  }
  if (!odtTeam.loaded) { odtLoadTeam(); return `<div class="bg-white rounded-2xl border border-slate-200/90 p-5 text-xs text-slate-500">Cargando usuarios…</div>`; }
  const isDir = currentSession.memberRole === 'director';
  const roleNames = { director: '👔 Dirección', profesional: '🩺 Especialista', secretaria: '📋 Secretaría' };
  const roleSelect = (val, onchange) => `
    <select onchange="${onchange}" class="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white" ${isDir ? '' : 'disabled'}>
      ${Object.entries(roleNames).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${v}</option>`).join('')}
    </select>`;
  return `
    <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 class="font-bold text-slate-900">👥 Usuarios y accesos</h2>
          <p class="text-xs text-slate-500">Cada persona entra con su email y ve solo lo que su rol permite. Todos trabajan sobre los mismos datos.</p>
        </div>
        <button onclick="odtTeam.loaded=false; render();" class="text-xs text-blue-600 hover:underline">↻ Actualizar</button>
      </div>

      <div class="divide-y divide-slate-100 border border-slate-100 rounded-xl">
        ${odtTeam.members.map(m => `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3">
            <div class="min-w-0">
              <p class="text-sm font-semibold text-slate-800 truncate">${odtEsc(m.display_name || m.email)} ${m.user_id === currentSession.userId ? '<span class="text-[10px] text-blue-600 font-semibold">(vos)</span>' : ''}</p>
              <p class="text-[11px] text-slate-500 truncate">${odtEsc(m.email)}</p>
            </div>
            <div class="flex items-center gap-2">
              ${roleSelect(m.role, `odtSetMemberRole('${m.user_id}', this.value)`)}
              ${isDir && m.user_id !== currentSession.userId ? `<button onclick="odtRemoveMember('${m.user_id}')" class="text-[11px] text-rose-600 hover:underline">Quitar acceso</button>` : ''}
            </div>
          </div>`).join('')}
      </div>

      ${isDir ? `
        ${odtTeam.invites.length ? `
          <div class="space-y-2">
            <p class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Invitaciones pendientes</p>
            ${odtTeam.invites.map(inv => `
              <div class="flex flex-col md:flex-row md:items-center justify-between gap-2 p-3 rounded-xl bg-amber-50/60 border border-amber-200/70">
                <div class="min-w-0">
                  <p class="text-sm font-semibold text-slate-800 truncate">${odtEsc(inv.display_name || inv.email)} · <span class="font-normal text-slate-500">${roleNames[inv.role]}</span></p>
                  <p class="text-[11px] text-slate-500 truncate">${odtEsc(inv.email)} · código <strong class="font-mono text-slate-800">${inv.code}</strong></p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <button onclick="odtCopyInvite('${inv.id}')" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium">📋 Copiar mensaje</button>
                  <a href="https://wa.me/?text=${encodeURIComponent(odtInviteMessage(inv))}" target="_blank" rel="noopener" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold">📲 WhatsApp</a>
                  <button onclick="odtRevokeInvite('${inv.id}')" class="text-[11px] text-rose-600 hover:underline">Cancelar</button>
                </div>
              </div>`).join('')}
          </div>` : ''}

        <form onsubmit="odtSendInvite(event)" class="grid grid-cols-1 md:grid-cols-12 gap-2 pt-2 border-t border-slate-100 text-xs">
          <input id="inv-name" type="text" placeholder="Nombre (ej: Dra. Paula Ríos)" class="md:col-span-3 border border-slate-200 rounded-lg px-3 py-2" />
          <input id="inv-email" type="email" required placeholder="email@ejemplo.com" class="md:col-span-4 border border-slate-200 rounded-lg px-3 py-2" />
          <select id="inv-role" class="md:col-span-3 border border-slate-200 rounded-lg px-2 py-2 bg-white">
            <option value="profesional">🩺 Especialista</option>
            <option value="secretaria">📋 Secretaría / Recepción</option>
            <option value="director">👔 Dirección (acceso total)</option>
          </select>
          <button type="submit" class="md:col-span-2 px-3 py-2 rounded-lg bg-blue-600 text-white font-semibold">+ Invitar</button>
        </form>
        <p class="text-[11px] text-slate-400">La persona entra en ${odtEsc(window.location.origin)} → "Tengo invitación", con ese email y el código. El código sirve una sola vez.</p>
      ` : `<p class="text-[11px] text-slate-400">Solo Dirección puede invitar personas o cambiar permisos.</p>`}
    </div>`;
}

function renderClinicProfileCard() {
  const cp = state.clinicProfile || {};
  const f = (id, label, val, ph) => `
    <label class="block"><span class="block text-[11px] font-medium text-slate-600 mb-1">${label}</span>
    <input id="${id}" value="${odtEsc(val || '')}" placeholder="${ph}" class="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs" /></label>`;
  return `
    <form onsubmit="saveClinicProfile(event)" class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
      <div>
        <h2 class="font-bold text-slate-900">🏥 Datos de la clínica</h2>
        <p class="text-xs text-slate-500">Salen en recetas, órdenes, presupuestos y certificados.</p>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        ${f('cp-name', 'Nombre', cp.name, 'Clínica Dental …')}
        ${f('cp-address', 'Dirección', cp.address, 'Calle 1234 · Mar del Plata')}
        ${f('cp-phone', 'Teléfono', cp.phone, '(0223) 000-0000')}
        ${f('cp-owner', 'Profesional titular', cp.ownerDoctor, 'Dra. …')}
        ${f('cp-license', 'Matrícula del titular', cp.license, 'M.P. …')}
        <div class="flex items-end"><button type="submit" class="w-full px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">Guardar datos</button></div>
      </div>
    </form>`;
}

async function saveClinicProfile(e) {
  e.preventDefault();
  const v = id => document.getElementById(id).value.trim();
  state.clinicProfile = { ...(state.clinicProfile || {}), name: v('cp-name') || state.clinicProfile?.name, address: v('cp-address'), phone: v('cp-phone'), ownerDoctor: v('cp-owner'), license: v('cp-license') };
  saveState();
  if (currentSession?.isCloud && state.clinicProfile.name !== currentSession.clinicName) {
    await sbClient.rpc('odt_rename_clinic', { p_clinic: currentSession.clinicId, p_name: state.clinicProfile.name });
    currentSession.clinicName = state.clinicProfile.name;
  }
  document.getElementById('sidebar-clinic-name').textContent = state.clinicProfile.name;
  odtToast('Datos de la clínica guardados.', 'ok');
  render();
}

async function odtSendInvite(e) {
  e.preventDefault();
  const email = document.getElementById('inv-email').value.trim().toLowerCase();
  const name = document.getElementById('inv-name').value.trim();
  const role = document.getElementById('inv-role').value;
  const { data: code, error } = await sbClient.rpc('odt_invite', { p_clinic: currentSession.clinicId, p_email: email, p_role: role, p_display_name: name || null });
  if (error) return alert(odtFriendlyError(error));
  await odtLoadTeam();
  const inv = odtTeam.invites.find(i => i.email === email) || { email, code, display_name: name, role };
  try { await navigator.clipboard.writeText(odtInviteMessage(inv)); odtToast('Invitación creada. Copié el mensaje con el código para que lo mandes.', 'ok'); }
  catch (err) { odtToast('Invitación creada. Código: ' + code, 'ok'); }
}

async function odtCopyInvite(id) {
  const inv = odtTeam.invites.find(i => i.id === id);
  if (!inv) return;
  try { await navigator.clipboard.writeText(odtInviteMessage(inv)); odtToast('Mensaje copiado.', 'ok'); }
  catch (e) { prompt('Copiá este mensaje:', odtInviteMessage(inv)); }
}

async function odtRevokeInvite(id) {
  if (!confirm('¿Cancelar esta invitación? El código deja de servir.')) return;
  const { error } = await sbClient.rpc('odt_revoke_invite', { p_invite: id });
  if (error) return alert(odtFriendlyError(error));
  odtLoadTeam();
}

async function odtSetMemberRole(userId, role) {
  const { error } = await sbClient.rpc('odt_update_member', { p_clinic: currentSession.clinicId, p_user: userId, p_role: role, p_remove: false });
  if (error) alert(odtFriendlyError(error));
  odtLoadTeam();
}

async function odtRemoveMember(userId) {
  if (!confirm('¿Quitarle el acceso a esta persona? Deja de poder entrar a la clínica.')) return;
  const { error } = await sbClient.rpc('odt_update_member', { p_clinic: currentSession.clinicId, p_user: userId, p_role: 'secretaria', p_remove: true });
  if (error) return alert(odtFriendlyError(error));
  odtLoadTeam();
}

// -------------------------------------------------------------------------
// ARRANQUE
// -------------------------------------------------------------------------
(async function bootstrap() {
  initSupabaseClient();
  const params = new URLSearchParams(window.location.search);
  if (params.get('demo') === '1') return enterDemoAccount();

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('odontos_active_session') || 'null'); } catch (e) {}

  if (sbClient) {
    const { data: { session } } = await sbClient.auth.getSession();
    if (window.location.hash.includes('type=recovery')) return showAuthPanel('recovery');
    if (session) {
      try {
        const { data: clinics, error } = await sbClient.rpc('odt_my_clinics');
        if (error) throw error;
        const preferred = clinics.find(c => saved && c.clinic_id === saved.clinicId);
        if (preferred) return openClinic(preferred);
        if (clinics.length === 1) return openClinic(clinics[0]);
        if (clinics.length > 1) return renderClinicChooser(clinics);
        return renderSetupPanel();
      } catch (e) {
        // sin conexión: intentar con la copia local de la última clínica
        if (saved?.clinicId) return openClinic({ clinic_id: saved.clinicId, name: '', role: 'secretaria' });
      }
    }
  }
  if (saved && !saved.isCloud) {
    const raw = localStorage.getItem(saved.isDemo ? 'odontos_tenant_demo_v36' : 'odontos_tenant_' + saved.email);
    if (raw) return startSession(saved, JSON.parse(raw));
  }
  showAuthPanel('login');
})();
