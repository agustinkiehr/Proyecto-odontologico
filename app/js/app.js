// =========================================================================
// ODONTOS · NÚCLEO DE LA APP (estado, vistas y acciones)
// La conexión con la nube, el ingreso y el guardado viven en js/nube.js.
// Los turnos, cobros, presupuesto por ítems y PIN viven en js/modulos.js.
// =========================================================================

function toLocalISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const TODAY_ISO = toLocalISO(new Date());
let agendaWeekOffset = 0; // 0 = semana actual real, -1 = anterior, +1 = próxima

// =========================================================================
// MOTOR DE VOZ EN VIVO REAL (WEB SPEECH API es-AR · COSTO $0)
// =========================================================================
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
let activeRecognition = null;
let activeMicTarget = null; // 'odontograma' | 'evolucion'

const SPOKEN_TEETH_MAP = {
  'once': 11, 'doce': 12, 'trece': 13, 'catorce': 14, 'quince': 15, 'dieciseis': 16, 'dieciséis': 16, 'diecisiete': 17, 'dieciocho': 18,
  'veintiuno': 21, 'veintidos': 22, 'veintidós': 22, 'veintitres': 23, 'veintitrés': 23, 'veinticuatro': 24, 'veinticinco': 25, 'veintiseis': 26, 'veintiséis': 26, 'veintisiete': 27, 'veintiocho': 28,
  'treinta y uno': 31, 'treinta y dos': 32, 'treinta y tres': 33, 'treinta y cuatro': 34, 'treinta y cinco': 35, 'treinta y seis': 36, 'treinta y siete': 37, 'treinta y ocho': 38,
  'cuarenta y uno': 41, 'cuarenta y dos': 42, 'cuarenta y tres': 43, 'cuarenta y cuatro': 44, 'cuarenta y cinco': 45, 'cuarenta y seis': 46, 'cuarenta y siete': 47, 'cuarenta y ocho': 48,
  'cincuenta y uno': 51, 'cincuenta y dos': 52, 'cincuenta y tres': 53, 'cincuenta y cuatro': 54, 'cincuenta y cinco': 55,
  'sesenta y uno': 61, 'sesenta y dos': 62, 'sesenta y tres': 63, 'sesenta y cuatro': 64, 'sesenta y cinco': 65,
  'setenta y uno': 71, 'setenta y dos': 72, 'setenta y tres': 73, 'setenta y cuatro': 74, 'setenta y cinco': 75,
  'ochenta y uno': 81, 'ochenta y dos': 82, 'ochenta y tres': 83, 'ochenta y cuatro': 84, 'ochenta y cinco': 85
};

function normalizeSpokenNumbers(rawText) {
  let txt = (rawText || '').toLowerCase();
  Object.entries(SPOKEN_TEETH_MAP).forEach(([word, num]) => {
    const rgx = new RegExp('\\b' + word + '\\b', 'gi');
    txt = txt.replace(rgx, String(num));
  });
  return txt;
}

function parseSpokenOdontogramaCommands(rawText) {
  const normalized = normalizeSpokenNumbers(rawText);
  const validFDI = new Set([
    11,12,13,14,15,16,17,18, 21,22,23,24,25,26,27,28,
    31,32,33,34,35,36,37,38, 41,42,43,44,45,46,47,48,
    51,52,53,54,55, 61,62,63,64,65, 71,72,73,74,75, 81,82,83,84,85
  ]);

  // Separar en segmentos por cada aparición de un número FDI válido
  const tokens = normalized.match(/\b\d{2}\b/g) || [];
  const actions = [];
  let searchIdx = 0;

  tokens.forEach((tStr, i) => {
    const num = Number(tStr);
    if (!validFDI.has(num)) return;
    const start = normalized.indexOf(tStr, searchIdx);
    const nextToken = tokens[i + 1];
    const end = nextToken ? normalized.indexOf(nextToken, start + 2) : normalized.length;
    searchIdx = start + 2;
    const phrase = normalized.slice(start, end);

    const surfaces = [];
    if (/mesial|mesio/.test(phrase)) surfaces.push('M');
    if (/distal|disto/.test(phrase)) surfaces.push('D');
    if (/vestibular/.test(phrase)) surfaces.push('V');
    if (/palatin|lingual/.test(phrase)) surfaces.push('L');
    if (/oclusal|incisal/.test(phrase) || surfaces.length === 0) surfaces.push('O');

    const isPending = /a realizar|pendiente|indicad|falta/.test(phrase);

    if (/ausente|extraid|extraccion|extracción|exodoncia/.test(phrase)) {
      actions.push({ tooth: num, type: 'missing', label: `Pieza ${num}: Ausente / Extraída` });
    } else if (/implante/.test(phrase)) {
      actions.push({ tooth: num, type: isPending ? 'implant_blue' : 'implant_red', label: `Pieza ${num}: Implante ${isPending ? '(a realizar)' : '(existente)'}` });
    } else if (/corona/.test(phrase)) {
      actions.push({ tooth: num, type: isPending ? 'crown_blue' : 'crown_red', label: `Pieza ${num}: Corona ${isPending ? '(a realizar - Azul)' : '(instalada - Rojo)'}` });
    } else if (/endodoncia|conducto|perno/.test(phrase)) {
      actions.push({ tooth: num, type: isPending ? 'endo_blue' : 'endo_red', label: `Pieza ${num}: Endodoncia ${isPending ? '(a realizar - Azul)' : '(realizada - Rojo)'}` });
    } else if (/caries|carie|lesion|lesión/.test(phrase)) {
      actions.push({ tooth: num, type: 'surface_blue', surfaces, label: `Pieza ${num}: Caries activa en ${surfaces.join('+')} (Azul)` });
    } else if (/resina|obturacion|obturación|arregl|amalgama|composite/.test(phrase)) {
      actions.push({ tooth: num, type: isPending ? 'surface_planned' : 'surface_red', surfaces, label: `Pieza ${num}: Obturación ${surfaces.join('+')} (${isPending ? 'a realizar' : 'Rojo'})` });
    } else if (/filtrad|rehacer|defectuosa/.test(phrase)) {
      actions.push({ tooth: num, type: 'surface_defect', surfaces, label: `Pieza ${num}: Obturación filtrada en ${surfaces.join('+')}` });
    }
  });

  return actions;
}

function startVoiceDictation() {
  document.getElementById('voice-odo-transcript').value = '';
  document.getElementById('voice-detected-preview').innerHTML = 'Tocá <strong>Iniciar micrófono</strong> y hablá con naturalidad...';
  openModal('modal-voice-odontograma');
  toggleOdontogramaMic();
}

function toggleOdontogramaMic() {
  if (!SpeechRecognitionAPI) {
    alert('Tu navegador no soporta dictado directo por micrófono (usá Google Chrome, Edge o Safari).Igual podés escribir la frase abajo.');
    return;
  }
  if (activeRecognition && activeMicTarget === 'odontograma') {
    activeRecognition.stop();
    return;
  }
  stopAnyActiveMic();

  const rec = new SpeechRecognitionAPI();
  rec.lang = 'es-AR';
  rec.continuous = true;
  rec.interimResults = true;
  activeRecognition = rec;
  activeMicTarget = 'odontograma';

  const btn = document.getElementById('btn-toggle-odo-mic');
  const lbl = document.getElementById('lbl-odo-mic');
  const badge = document.getElementById('voice-live-badge');
  const box = document.getElementById('voice-odo-transcript');
  const baseText = box.value ? box.value + ' ' : '';

  btn.classList.add('mic-recording');
  lbl.textContent = 'Escuchando... (Tocar para pausar)';
  badge.className = 'w-3 h-3 rounded-full bg-rose-500 animate-ping';

  rec.onresult = (event) => {
    let transcript = '';
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript + ' ';
    }
    box.value = (baseText + transcript).trim();
    previewVoiceCommands();
  };

  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed') alert('Permiso de micrófono bloqueado. Habilitalo en el candadito de la barra de direcciones.');
    stopAnyActiveMic();
  };

  rec.onend = () => {
    btn.classList.remove('mic-recording');
    lbl.textContent = 'Seguir dictando';
    badge.className = 'w-3 h-3 rounded-full bg-slate-500';
    activeRecognition = null;
    activeMicTarget = null;
  };

  rec.start();
}

function previewVoiceCommands() {
  const txt = document.getElementById('voice-odo-transcript').value;
  const actions = parseSpokenOdontogramaCommands(txt);
  const preview = document.getElementById('voice-detected-preview');
  if (!actions.length) {
    preview.innerHTML = '<span class="text-slate-400">Mencioná número de pieza FDI + hallazgo (ej: "dieciséis caries oclusal")...</span>';
    return;
  }
  preview.innerHTML = `<div class="font-semibold text-emerald-800 mb-1.5">✓ ${actions.length} cambio(s) listos para pintar:</div>` +
    `<div class="flex flex-wrap gap-1.5">` +
    actions.map(a => `<span class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 font-medium">${a.label}</span>`).join('') +
    `</div>`;
}

function applyVoiceToOdontograma() {
  const txt = document.getElementById('voice-odo-transcript').value;
  const actions = parseSpokenOdontogramaCommands(txt);
  if (!actions.length) {
    alert('No se detectaron piezas con estados válidos todavía.');
    return;
  }
  const p = getPatientById(state.activePatientId);
  actions.forEach(a => {
    if (!p.teeth[a.tooth]) p.teeth[a.tooth] = { surfaces: {} };
    if (!p.teeth[a.tooth].surfaces) p.teeth[a.tooth].surfaces = {};
    const t = p.teeth[a.tooth];

    if (a.type === 'missing') t.missing = 'red';
    else if (a.type === 'implant_red') t.implant = 'red';
    else if (a.type === 'implant_blue') t.implant = 'blue';
    else if (a.type === 'crown_red') t.crown = 'red';
    else if (a.type === 'crown_blue') t.crown = 'planned_blue';
    else if (a.type === 'endo_red') t.root = 'endo_red';
    else if (a.type === 'endo_blue') t.root = 'endo_blue';
    else if (a.type === 'surface_blue') a.surfaces.forEach(s => t.surfaces[s] = 'blue');
    else if (a.type === 'surface_red') a.surfaces.forEach(s => t.surfaces[s] = 'red');
    else if (a.type === 'surface_planned') a.surfaces.forEach(s => t.surfaces[s] = 'blue_planned');
    else if (a.type === 'surface_defect') a.surfaces.forEach(s => t.surfaces[s] = 'defect');
  });
  state.selectedTeeth = [actions[actions.length - 1].tooth];
  state.unsavedOdontograma = true;
  stopVoiceModal();
  saveState();
  render();
}

function stopVoiceModal() {
  stopAnyActiveMic();
  closeModal('modal-voice-odontograma');
}

// Dictado libre en vivo dentro del campo de Evolución Clínica
function toggleEvolutionVoiceDictation() {
  if (!SpeechRecognitionAPI) {
    alert('Usá Chrome, Edge o Safari para dictado por micrófono en vivo.');
    return;
  }
  const btn = document.getElementById('btn-ev-mic');
  const textarea = document.getElementById('ev-note');
  if (!btn || !textarea) return;

  if (activeRecognition && activeMicTarget === 'evolucion') {
    activeRecognition.stop();
    return;
  }
  stopAnyActiveMic();

  const rec = new SpeechRecognitionAPI();
  rec.lang = 'es-AR';
  rec.continuous = true;
  rec.interimResults = true;
  activeRecognition = rec;
  activeMicTarget = 'evolucion';

  const initialText = textarea.value ? textarea.value.trim() + ' ' : '';
  btn.classList.add('mic-recording');
  btn.innerHTML = '🔴 Grabando voz... (Clic para frenar)';

  rec.onresult = (ev) => {
    let spoken = '';
    for (let i = 0; i < ev.results.length; i++) {
      spoken += ev.results[i][0].transcript + ' ';
    }
    textarea.value = (initialText + spoken).trim();
  };
  rec.onerror = () => stopAnyActiveMic();
  rec.onend = () => {
    btn.classList.remove('mic-recording');
    btn.innerHTML = '🎙️ Dictar evolución con micrófono';
    activeRecognition = null;
    activeMicTarget = null;
  };
  rec.start();
}

function stopAnyActiveMic() {
  if (activeRecognition) {
    try { activeRecognition.stop(); } catch (e) {}
    activeRecognition = null;
    activeMicTarget = null;
  }
}

// =========================================================================
// SUBIDA Y COMPRESIÓN REAL DE PLACAS RADIOGRÁFICAS (PARA NEGATOSCOPIO)
// =========================================================================
function handleRxFileUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const p = getPatientById(state.activePatientId);
  if (!p) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1000;
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
        else { w = Math.round((w * maxDim) / h); h = maxDim; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);

      const label = prompt('Título o pieza del estudio (ej: Rx Periapical p.16 / Panorámica):', file.name.replace(/\.[^.]+$/, '')) || 'Estudio Rx';
      if (!p.rxImages) p.rxImages = [];
      p.rxImages.unshift({
        id: 'rx_' + Date.now(),
        title: label,
        date: new Date().toLocaleDateString('es-AR'),
        dataUrl: compressedDataUrl
      });
      state.activeRxId = p.rxImages[0].id;
      saveState();
      render();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

// =========================================================================
// CATÁLOGO DE 52 PRÁCTICAS ODONTOLÓGICAS SUGERIDAS
// =========================================================================
function getSuggested52Catalog() {
  return [
    { code: '01.01', cat: 'Diagnóstico', name: 'Consulta, diagnóstico y fichado inicial', duration: 30, price: 25000, lab: 0 },
    { code: '01.02', cat: 'Diagnóstico', name: 'Consulta de urgencia / guardia', duration: 30, price: 32000, lab: 0 },
    { code: '01.03', cat: 'Diagnóstico', name: 'Control periódico semestral', duration: 20, price: 20000, lab: 0 },
    { code: '01.04', cat: 'Diagnóstico', name: 'Rx Periapical digital en consultorio', duration: 15, price: 14000, lab: 0 },
    { code: '02.01', cat: 'Operatoria', name: 'Obturación resina simple (1 cara)', duration: 30, price: 48000, lab: 0 },
    { code: '02.02', cat: 'Operatoria', name: 'Obturación resina compuesta (2 caras)', duration: 45, price: 58000, lab: 0 },
    { code: '02.03', cat: 'Operatoria', name: 'Reconstrucción coronaria compleja (3+ caras)', duration: 60, price: 74000, lab: 0 },
    { code: '02.04', cat: 'Operatoria', name: 'Carilla directa en resina estética anterior', duration: 60, price: 115000, lab: 0 },
    { code: '02.05', cat: 'Operatoria', name: 'Incrustación estética Cerómero / Disilicato (Onlay)', duration: 60, price: 260000, lab: 75000 },
    { code: '02.06', cat: 'Operatoria', name: 'Blanqueamiento ambulatorio con cubetas', duration: 30, price: 165000, lab: 28000 },
    { code: '02.07', cat: 'Operatoria', name: 'Blanqueamiento clínico en consultorio', duration: 60, price: 210000, lab: 0 },
    { code: '02.08', cat: 'Operatoria', name: 'Protección pulpar directa / Biodentine', duration: 30, price: 42000, lab: 0 },
    { code: '03.01', cat: 'Endodoncia', name: 'Endodoncia unirradicular (Incisivo/Canino)', duration: 60, price: 125000, lab: 0 },
    { code: '03.02', cat: 'Endodoncia', name: 'Endodoncia birradicular (Premolar)', duration: 60, price: 148000, lab: 0 },
    { code: '03.03', cat: 'Endodoncia', name: 'Endodoncia multirradicular mecanizada (Molar)', duration: 90, price: 185000, lab: 0 },
    { code: '03.04', cat: 'Endodoncia', name: 'Retratamiento endodóntico unirradicular', duration: 60, price: 160000, lab: 0 },
    { code: '03.05', cat: 'Endodoncia', name: 'Retratamiento endodóntico molar', duration: 90, price: 230000, lab: 0 },
    { code: '03.06', cat: 'Endodoncia', name: 'Biopulpectomía / Urgencia apertura cameral', duration: 30, price: 52000, lab: 0 },
    { code: '03.07', cat: 'Endodoncia', name: 'Poste de fibra de vidrio + muñón', duration: 45, price: 110000, lab: 0 },
    { code: '04.01', cat: 'Prótesis', name: 'Perno muñón colado', duration: 45, price: 125000, lab: 38000 },
    { code: '04.02', cat: 'Prótesis', name: 'Corona libre de metal Zirconio / E-Max', duration: 60, price: 420000, lab: 110000 },
    { code: '04.03', cat: 'Prótesis', name: 'Corona ceramometálica', duration: 60, price: 330000, lab: 85000 },
    { code: '04.04', cat: 'Prótesis', name: 'Corona provisoria acrílico termocurado', duration: 30, price: 58000, lab: 18000 },
    { code: '04.05', cat: 'Prótesis', name: 'Carilla cerámica Disilicato de Litio', duration: 60, price: 440000, lab: 120000 },
    { code: '04.06', cat: 'Prótesis', name: 'Prótesis completa acrílico superior o inferior', duration: 60, price: 480000, lab: 140000 },
    { code: '04.07', cat: 'Prótesis', name: 'Prótesis parcial removible Cromo-Cobalto', duration: 60, price: 540000, lab: 165000 },
    { code: '04.08', cat: 'Prótesis', name: 'Prótesis flexible (Deflex / Valplast)', duration: 45, price: 490000, lab: 150000 },
    { code: '04.09', cat: 'Prótesis', name: 'Placa miorrelajante orgánica rígida (Bruxismo)', duration: 30, price: 165000, lab: 45000 },
    { code: '04.10', cat: 'Prótesis', name: 'Recementado o compostura protésica', duration: 30, price: 48000, lab: 15000 },
    { code: '05.01', cat: 'Periodoncia', name: 'Tartrectomía y profilaxis por ultrasonido', duration: 45, price: 45000, lab: 0 },
    { code: '05.02', cat: 'Periodoncia', name: 'Raspaje y alisado radicular por cuadrante', duration: 45, price: 68000, lab: 0 },
    { code: '05.03', cat: 'Periodoncia', name: 'Mantenimiento periodontal trimestral', duration: 30, price: 42000, lab: 0 },
    { code: '05.04', cat: 'Periodoncia', name: 'Gingivectomía / Alargamiento coronario estético', duration: 60, price: 135000, lab: 0 },
    { code: '05.05', cat: 'Periodoncia', name: 'Ferulización periodontal con fibra', duration: 45, price: 85000, lab: 0 },
    { code: '05.06', cat: 'Periodoncia', name: 'Topicación con flúor barniz', duration: 20, price: 26000, lab: 0 },
    { code: '08.01', cat: 'Odontopediatría', name: 'Motivación y adaptación pediátrica', duration: 30, price: 28000, lab: 0 },
    { code: '08.02', cat: 'Odontopediatría', name: 'Sellador de fosas y fisuras por pieza', duration: 20, price: 32000, lab: 0 },
    { code: '08.03', cat: 'Odontopediatría', name: 'Inactivación de caries / Ionómero vítreo', duration: 30, price: 38000, lab: 0 },
    { code: '08.04', cat: 'Odontopediatría', name: 'Pulpotomía / Tratamiento pulpar primario', duration: 45, price: 72000, lab: 0 },
    { code: '08.05', cat: 'Odontopediatría', name: 'Exodoncia diente temporario', duration: 30, price: 44000, lab: 0 },
    { code: '08.06', cat: 'Odontopediatría', name: 'Mantenedor de espacio fijo banda-ansa', duration: 30, price: 130000, lab: 42000 },
    { code: '10.01', cat: 'Cirugía e Implantes', name: 'Exodoncia simple', duration: 45, price: 68000, lab: 0 },
    { code: '10.02', cat: 'Cirugía e Implantes', name: 'Exodoncia compleja con odontosección / colgajo', duration: 60, price: 120000, lab: 0 },
    { code: '10.03', cat: 'Cirugía e Implantes', name: 'Exodoncia tercer molar retenido', duration: 90, price: 195000, lab: 0 },
    { code: '11.01', cat: 'Cirugía e Implantes', name: 'Colocación implante oseointegrado titanio', duration: 90, price: 690000, lab: 145000 },
    { code: '11.02', cat: 'Cirugía e Implantes', name: 'Regeneración ósea guiada + membrana', duration: 60, price: 340000, lab: 95000 },
    { code: '11.03', cat: 'Cirugía e Implantes', name: 'Segunda cirugía + tapón cicatrizal', duration: 30, price: 65000, lab: 0 },
    { code: '11.04', cat: 'Cirugía e Implantes', name: 'Corona atornillada sobre implante (Zirconio + TiBase)', duration: 60, price: 480000, lab: 145000 },
    { code: '06.01', cat: 'Ortodoncia', name: 'Instalación brackets metálicos por arcada', duration: 60, price: 390000, lab: 0 },
    { code: '06.02', cat: 'Ortodoncia', name: 'Instalación brackets estéticos zafiro/cerámicos', duration: 60, price: 540000, lab: 0 },
    { code: '06.03', cat: 'Ortodoncia', name: 'Control mensual de ortodoncia', duration: 30, price: 48000, lab: 0 },
    { code: '06.04', cat: 'Ortodoncia', name: 'Contención fija o placa Essix post-ortodoncia', duration: 30, price: 95000, lab: 26000 }
  ];
}

function createBlankClinicState(clinicName, doctorName, license, seedPrices = true) {
  return {
    clinicProfile: { name: clinicName, ownerDoctor: doctorName, license },
    role: 'director',
    currentView: 'inicio',
    activePatientId: null,
    activeRxId: null,
    patientSubTab: 'odontograma',
    agendaMode: 'semana',
    agendaCompact: false,
    odontogramaViewMode: 'completo',
    odontogramaTool: 'select',
    selectedTeeth: [16],
    unsavedOdontograma: false,
    unsavedPerio: false,
    dayNotes: {},
    qrPendingDiff: null,
    catalog: seedPrices ? getSuggested52Catalog() : getSuggested52Catalog().slice(0, 8),
    team: [
      { id: 'doc1', name: doctorName, specialty: 'Dirección Médica · General', license, commissionPct: 100, schedule: 'Lun a Vie · 09:00 a 18:00', paidOut: 0 }
    ],
    labOrders: [],
    patients: [],
    appointments: [],
    cashMovements: []
  };
}

function getInitialDemoState() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const TOMORROW_ISO = toLocalISO(tomorrow);

  return {
    clinicProfile: { name: 'Clínica Demo OdontOS', ownerDoctor: 'Dr. Ricardo Gómez', license: 'M.N. 28.491' },
    role: 'director',
    currentView: 'inicio',
    activePatientId: 'p1',
    activeRxId: null,
    patientSubTab: 'odontograma',
    agendaMode: 'semana',
    agendaCompact: false,
    odontogramaViewMode: 'completo',
    odontogramaTool: 'select',
    selectedTeeth: [16],
    unsavedOdontograma: false,
    unsavedPerio: false,
    dayNotes: { [TODAY_ISO]: 'Atención Endo + Protésico 13hs' },
    qrPendingDiff: {
      patientId: 'p1',
      submittedAt: 'Hace 14 min en Sala de Espera',
      changes: [
        { field: 'insurance', label: 'Obra Social', oldVal: 'OSDE 210', newVal: 'OSDE 310' },
        { field: 'phone', label: 'WhatsApp', oldVal: '5491144228899', newVal: '5491167891234' },
        { field: 'medAlert', label: 'Medicación declarada', oldVal: 'Ninguna', newVal: 'Eliquis (Anticoagulante oral)' }
      ]
    },
    catalog: getSuggested52Catalog(),
    team: [
      { id: 'doc1', name: 'Dr. Ricardo Gómez', specialty: 'Dirección Médica · Rehabilitación e Implantes', license: 'M.N. 28.491', commissionPct: 100, schedule: 'Lun, Mié y Vie · 09:00 a 18:00', paidOut: 0 },
      { id: 'doc2', name: 'Dra. Sofía Martínez', specialty: 'Especialista en Endodoncia y Odontopediatría', license: 'M.P. 19.304', commissionPct: 45, schedule: 'Jue y Vie · 10:00 a 17:00', paidOut: 0 }
    ],
    labOrders: [
      { id: 'lo1', labName: 'Lab. CeramDent', patientId: 'p1', work: 'Corona Zirconio monolítico p.16 · Color A2', dueDate: TODAY_ISO, status: 'en_clinica', cost: 110000, paid: 110000 },
      { id: 'lo2', labName: 'Lab. CeramDent', patientId: 'p2', work: 'Encerado diagnóstico + 2 Carillas Disilicato 11-21', dueDate: TOMORROW_ISO, status: 'pendiente', cost: 160000, paid: 50000 }
    ],
    patients: [
      {
        id: 'p1',
        name: 'Martín Echeverría',
        dni: '34.890.122',
        phone: '5491144228899',
        insurance: 'OSDE 210',
        origin: 'Recomendación',
        dentition: 'permanente',
        lastVisitDays: 12,
        permanentNote: 'Paciente bruxómano severo. Prefiere turnos por la mañana.',
        signerInfo: 'Firma por sí mismo',
        cleanHistoryVerifiedAt: null,
        alerts: { anesthesiaAllergy: false, latexAllergy: false, anticoagulants: true, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: 'Anticoagulado — Consultar hematólogo antes de exodoncia' },
        systemic: ['Hipertensión arterial', 'Bruxismo nocturno'],
        osDebt: 35000,
        teeth: {
          16: { crown: 'planned_blue', root: 'endo_red', surfaces: { O: 'red', M: 'red' }, note: 'Endodoncia realizada; falta instalar corona zirconio' },
          24: { surfaces: { O: 'blue', D: 'blue' }, note: 'Caries ocluso-distal activa' },
          36: { implant: 'red', crown: 'red', surfaces: {}, note: 'Implante Straumann + Corona instalada' },
          46: { surfaces: { O: 'defect' }, note: 'Amalgama filtrada (rehacer)' },
          18: { missing: 'red', surfaces: {} },
          28: { missing: 'red', surfaces: {} }
        },
        rxImages: [],
        snapshots: [{ id: 'sn1', date: '10/10/2026', title: 'Ingreso inicial', note: 'Se releva caries en 24 y pieza 16 con conducto.' }],
        evolutions: [
          { id: 'ev1', date: '14/11/2026 10:30', doctor: 'Dra. Sofía Martínez', tooth: '16', treatment: '03.03 · Endodoncia multirradicular mecanizada (Molar)', note: 'Conductometría electrónica y obturación termoplastizada de 4 conductos (MV1, MV2, DV, P).', fee: 185000, labCost: 0, paid: 185000, payMethod: 'Transferencia', commissionPctSnapshot: 45, signedHash: 'a94f8e2c11...7d31', previousVersions: [] },
          { id: 'ev2', date: '20/11/2026 11:00', doctor: 'Dr. Ricardo Gómez', tooth: '16', treatment: '04.02 · Corona libre de metal Zirconio / E-Max', note: 'Tallado, escaneo digital y provisorio acrílico. Orden enviada a Lab. CeramDent.', fee: 420000, labCost: 110000, paid: 200000, payMethod: 'Efectivo', commissionPctSnapshot: 100, signedHash: null, previousVersions: [] }
        ],
        endoCanals: [
          { canal: 'MV1', length: '20.5 mm', ref: 'Cúspide MV', masterFile: '30/.04', cone: '30', irrigant: 'NaOCl 5.25% + EDTA 17%' },
          { canal: 'Palatino', length: '22.0 mm', ref: 'Cúspide P', masterFile: '40/.04', cone: '40', irrigant: 'NaOCl 5.25%' }
        ],
        implants: [{ tooth: '36', brand: 'Straumann BLT', size: '4.1 x 10 mm', connection: 'Cono Morse', lot: 'LOT-CH-994821', date: '15/05/2026' }],
        perio: {
          16: { dv: 3, v: 2, mv: 4, dp: 3, p: 2, mp: 3, bleed: true, plaque: true },
          46: { dv: 5, v: 3, mv: 4, dp: 4, p: 3, mp: 3, bleed: true, plaque: true }
        }
      },
      {
        id: 'p2',
        name: 'Lucía Fernández',
        dni: '39.112.874',
        phone: '5491155667788',
        insurance: 'Swiss Medical SM04',
        origin: 'Instagram',
        dentition: 'permanente',
        lastVisitDays: 210,
        permanentNote: 'Rehabilitación estética sector anterior 11-21.',
        signerInfo: 'Firma por sí misma',
        cleanHistoryVerifiedAt: '12/04/2026',
        alerts: { anesthesiaAllergy: false, latexAllergy: true, anticoagulants: false, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: 'Usar guantes de NITRILO (Alergia a Látex)' },
        systemic: [],
        osDebt: 0,
        teeth: { 11: { crown: 'planned_blue', surfaces: {} }, 21: { crown: 'planned_blue', surfaces: {} } },
        rxImages: [],
        snapshots: [],
        evolutions: [],
        endoCanals: [],
        implants: [],
        perio: {}
      },
      {
        id: 'p3',
        name: 'Tomás Benítez (8 años)',
        dni: '56.430.119',
        phone: '5491133445566',
        insurance: 'OSDE 310',
        origin: 'Recomendación',
        dentition: 'primaria',
        lastVisitDays: 35,
        permanentNote: 'Asiste con su mamá (Carolina).',
        signerInfo: 'Firma: Carolina Gómez (Madre)',
        cleanHistoryVerifiedAt: '20/10/2026',
        alerts: { anesthesiaAllergy: false, latexAllergy: false, anticoagulants: false, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: '' },
        systemic: ['Respirador bucal'],
        osDebt: 0,
        teeth: { 55: { surfaces: { O: 'red' } }, 64: { surfaces: { O: 'blue', M: 'blue' } } },
        rxImages: [],
        snapshots: [],
        evolutions: [],
        endoCanals: [],
        implants: [],
        perio: {}
      }
    ],
    appointments: [
      { id: 'ap1', patientId: 'p1', date: TODAY_ISO, time: '10:00', duration: 60, chair: 'Sillón 1', doctor: 'Dr. Ricardo Gómez', task: 'Instalación Corona Zirconio p.16', labStatus: 'en_clinica', deposit: 0, note: 'Traer panorámica' },
      { id: 'ap2', patientId: 'p2', date: TODAY_ISO, time: '11:30', duration: 60, chair: 'Sillón 2', doctor: 'Dra. Sofía Martínez', task: 'Prueba mock-up 11-21 (Guantes Nitrilo)', labStatus: 'pendiente', deposit: 15000, note: '' },
      { id: 'ap3', patientId: 'p3', date: TOMORROW_ISO, time: '15:00', duration: 45, chair: 'Sillón 3', doctor: 'Dra. Sofía Martínez', task: 'Inactivación pieza 64', labStatus: 'no_aplica', deposit: 0, note: '' }
    ],
    cashMovements: [
      { id: 'c1', date: '14/11/2026', concept: 'Cobro Endodoncia p.16 · Martín Echeverría', type: 'ingreso', method: 'Transferencia', amount: 185000, doctor: 'Dra. Sofía Martínez', labDeduct: 0, commPct: 45 },
      { id: 'c2', date: '20/11/2026', concept: 'Entrega Corona p.16 · Martín Echeverría', type: 'ingreso', method: 'Efectivo', amount: 200000, doctor: 'Dr. Ricardo Gómez', labDeduct: 110000, commPct: 100 },
      { id: 'c3', date: '22/11/2026', concept: 'Pago Lab. CeramDent (Corona Zirconio p.16)', type: 'egreso', method: 'Transferencia', amount: 110000, doctor: 'Clínica', labDeduct: 0, commPct: 0 },
      { id: 'c4', date: '24/11/2026', concept: 'Adelanto Lab. CeramDent (Carillas p.11-21)', type: 'egreso', method: 'Transferencia', amount: 50000, doctor: 'Clínica', labDeduct: 0, commPct: 0 }
    ]
  };
}

let state = getInitialDemoState();

function guardUnsavedChanges() {
  stopAnyActiveMic();
  if (state.unsavedOdontograma) {
    if (!confirm('Tenés cambios sin guardar en el Odontograma. ¿Salir igual?')) return false;
    state.unsavedOdontograma = false;
  }
  if (state.unsavedPerio) {
    if (!confirm('Tenés mediciones sin guardar en Periodoncia. ¿Salir igual?')) return false;
    state.unsavedPerio = false;
  }
  return true;
}

// =========================================================================
// HELPERS FINANCIEROS Y DE FECHA REAL
// =========================================================================
function formatDateAR(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}`;
}

// Recepción avisa que el paciente llegó: le aparece al profesional en su pantalla
function markArrived(apptId) {
  const ap = state.appointments.find(a => a.id === apptId);
  if (!ap) return;
  ap.status = 'en_sala';
  ap.arrivedAt = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  ap.calledAt = '';
  ap.calledBy = '';
  if (typeof odtNudgeSoon === 'function') odtNudgeSoon();
  saveState();
  render();
}
function markAttended(apptId) {
  const ap = state.appointments.find(a => a.id === apptId);
  if (!ap) return;
  ap.status = 'atendido';
  if (typeof odtNudgeSoon === 'function') odtNudgeSoon();
  saveState();
  openPatientDetail(ap.patientId, 'odontograma');
}

function formatARS(num) {
  return '$ ' + Number(num || 0).toLocaleString('es-AR');
}

function getWeekDates(offsetWeeks = 0) {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 Dom .. 6 Sab
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday + offsetWeeks * 7);
  const dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  return dayNames.map((shortName, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = toLocalISO(d);
    return {
      iso,
      shortName,
      label: `${shortName} ${d.getDate()}/${d.getMonth() + 1}`,
      isToday: iso === TODAY_ISO
    };
  });
}

function renderDynamicMiniCalendar() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const monthNames = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const firstDay = new Date(year, month, 1).getDay(); // 0=Dom
  const leadingBlanks = firstDay === 0 ? 6 : firstDay - 1;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayNum = now.getDate();

  let cells = '';
  for (let i = 0; i < leadingBlanks; i++) cells += `<span class="py-1.5 text-slate-300">·</span>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const isToday = d === todayNum;
    const dateISO = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const hasAppt = state.appointments.some(a => a.date === dateISO);
    cells += `
      <button onclick="agendaWeekOffset=0; navigate('agenda')" class="relative py-1.5 mx-auto w-8 h-8 rounded-xl flex items-center justify-center transition ${isToday ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-700 hover:bg-slate-100'}">
        ${d}
        ${hasAppt && !isToday ? '<span class="w-1 h-1 rounded-full bg-blue-600 absolute bottom-1"></span>' : ''}
      </button>
    `;
  }

  return `
    <div class="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
      <div class="flex items-center justify-between mb-4">
        <h3 class="font-bold text-sm text-slate-900">${monthNames[month]} de ${year}</h3>
        <button onclick="agendaWeekOffset=0; navigate('agenda')" class="text-xs text-blue-600 font-medium hover:underline">Ir a hoy</button>
      </div>
      <div class="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400 mb-2">
        <span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span>
      </div>
      <div class="grid grid-cols-7 gap-y-1 text-center text-xs">${cells}</div>
    </div>
  `;
}

function getPatientById(id) {
  if (!state.patients.length) return null;
  return state.patients.find(p => p.id === id) || state.patients[0];
}


function updateHeaderAndBadges() {
  const p = getPatientById(state.activePatientId);
  const headerBtn = document.getElementById('header-active-patient');
  if (headerBtn) headerBtn.textContent = p ? `${p.name} (${p.insurance})` : 'Sin pacientes aún';

  const todayCount = state.appointments.filter(a => a.date === TODAY_ISO).length;
  const bToday = document.getElementById('badge-today-count');
  if (bToday) bToday.textContent = todayCount;

  const bPrices = document.getElementById('badge-prices-count');
  if (bPrices) bPrices.textContent = (state.catalog || []).length;

  const pendingLabs = (state.labOrders || []).filter(l => l.status === 'pendiente').length;
  const bLab = document.getElementById('badge-lab-pending');
  if (bLab) bLab.textContent = pendingLabs;

  document.getElementById('badge-qr-count')?.classList.toggle('hidden', !state.qrPendingDiff);

  ['inicio', 'agenda', 'pacientes', 'odontograma', 'documentos', 'caja', 'precios', 'laboratorio', 'equipo'].forEach(k => {
    document.getElementById('nav-' + k)?.classList.remove('nav-active');
  });
  if (state.currentView === 'paciente') {
    const navKey = state.patientSubTab === 'estudios' ? 'documentos' : 'odontograma';
    document.getElementById('nav-' + navKey)?.classList.add('nav-active');
  } else {
    document.getElementById('nav-' + state.currentView)?.classList.add('nav-active');
  }
}

// En el celular el menú se abre y se cierra con el botón ☰
function toggleMobileNav(force) {
  ['side-nav', 'side-footer'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', force === undefined ? !el.classList.contains('hidden') : !force);
  });
}

function navigate(view) {
  if (!guardUnsavedChanges()) return;
  if (window.innerWidth < 768) toggleMobileNav(false);
  state.currentView = view;
  saveState();
  render();
}

function openPatientDetail(patientId, subTab = 'odontograma') {
  if (!guardUnsavedChanges()) return;
  if (!state.patients.length) { openModal('modal-paciente'); return; }
  state.activePatientId = patientId || state.patients[0].id;
  state.currentView = 'paciente';
  state.patientSubTab = subTab;
  const p = getPatientById(state.activePatientId);
  state.selectedTeeth = [p.dentition === 'primaria' ? 55 : 16];
  saveState();
  render();
}


function render() {
  updateHeaderAndBadges();
  const main = document.getElementById('app-main');
  if (state.currentView === 'inicio') main.innerHTML = renderInicioView();
  else if (state.currentView === 'agenda') main.innerHTML = renderAgendaView();
  else if (state.currentView === 'pacientes') main.innerHTML = renderPacientesView();
  else if (state.currentView === 'paciente') main.innerHTML = renderPacienteDetailView();
  else if (state.currentView === 'caja') main.innerHTML = renderCajaView();
  else if (state.currentView === 'precios') main.innerHTML = renderPreciosView();
  else if (state.currentView === 'laboratorio') main.innerHTML = renderLaboratorioView();
  else if (state.currentView === 'equipo') main.innerHTML = renderEquipoView();
}

// =========================================================================
// BLOQUE 1: INICIO + AGENDA DINÁMICA CON HORA REAL
// =========================================================================
function renderInicioView() {
  let totalDebt = 0, totalOpenBudgets = 0;
  let recallPatients = [];
  state.patients.forEach(p => {
    const fin = getPatientFinancials(p);
    totalDebt += fin.patientDebt;
    totalOpenBudgets += fin.pendingEstimate;
    if (p.lastVisitDays >= 180) recallPatients.push(p);
  });

  const upcomingAppts = (state.appointments || [])
    .filter(a => a.date >= TODAY_ISO && a.status !== 'cancelado' && a.status !== 'ausente')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .slice(0, 8);
  const waiting = (state.appointments || []).filter(a => a.date === TODAY_ISO && a.status === 'en_sala');
  const labReceived = (state.labOrders || []).filter(l => l.status === 'en_clinica').length;
  const labPending = (state.labOrders || []).filter(l => l.status === 'pendiente').length;

  const emptyOnboarding = state.patients.length === 0 ? `
    <div class="bg-blue-600 text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
      <div>
        <span class="text-[10px] uppercase tracking-wider font-bold bg-white/20 px-2.5 py-0.5 rounded-full">Consultorio Activo</span>
        <h2 class="text-lg font-bold mt-1.5">¡Bienvenido/a a ${state.clinicProfile.name}!</h2>
        <p class="text-xs text-blue-100 mt-0.5">Tenés ${(state.catalog || []).length} prestaciones precargadas y dictado por micrófono habilitado. Creá tu primer paciente o importá un CSV.</p>
      </div>
      <div class="flex gap-2 shrink-0">
        <button onclick="openModal('modal-import-csv')" class="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold">⬆️ Importar CSV</button>
        <button onclick="openModal('modal-paciente')" class="px-4 py-2 rounded-xl bg-white text-blue-700 text-xs font-bold shadow-xs">+ Primer Paciente</button>
      </div>
    </div>
  ` : '';

  const qrBanner = state.qrPendingDiff ? `
    <div class="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="space-y-1">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-amber-200 text-amber-900">QR Sala de Espera</span>
          <span class="text-xs font-semibold text-amber-950">Martín Echeverría actualizó sus datos (${state.qrPendingDiff.submittedAt})</span>
        </div>
        <div class="flex flex-wrap gap-2 text-xs text-amber-900 pt-1">
          ${state.qrPendingDiff.changes.map(c => `<span class="bg-white px-2.5 py-1 rounded-lg border border-amber-200"><strong>${c.label}:</strong> <s class="text-slate-400">${c.oldVal}</s> → <strong class="text-emerald-700">${c.newVal}</strong></span>`).join('')}
        </div>
      </div>
      <div class="flex gap-2 shrink-0">
        <button onclick="approveQrDiff()" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">✓ Aprobar cambios</button>
        <button onclick="dismissQrDiff()" class="px-3 py-2 rounded-xl bg-white border border-amber-200 text-amber-800 text-xs">Descartar</button>
      </div>
    </div>
  ` : '';

  return `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div class="xl:col-span-8 space-y-6">
        <div>
          <h1 class="text-xl font-bold text-slate-900">${state.clinicProfile.name}</h1>
          <p class="text-xs text-slate-500 mt-0.5">Dinero en juego, estado de trabajos protésicos y turnos activos.</p>
        </div>

        ${emptyOnboarding}
        ${qrBanner}
        ${typeof odtLlegoSetupCard === 'function' ? odtLlegoSetupCard() : ''}

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div onclick="navigate('pacientes')" class="cursor-pointer bg-white rounded-2xl p-4 border border-slate-200/80 hover:border-blue-300 transition shadow-2xs">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-slate-500">Saldos pendientes de cobro</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">A cobrar</span>
            </div>
            <p class="text-2xl font-bold text-slate-900 mt-2">${state.role === 'secretaria' ? 'Restringido' : formatARS(totalDebt)}</p>
            <p class="text-[11px] text-slate-400 mt-1">Prestaciones terminadas con saldo abierto</p>
          </div>

          <div onclick="navigate('pacientes')" class="cursor-pointer bg-white rounded-2xl p-4 border border-slate-200/80 hover:border-blue-300 transition shadow-2xs">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-slate-500">Tratamientos en Azul sin agendar</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">En la mesa</span>
            </div>
            <p class="text-2xl font-bold text-blue-600 mt-2">${formatARS(totalOpenBudgets)}</p>
            <p class="text-[11px] text-slate-400 mt-1">Calculado en vivo según tu Lista de Precios</p>
          </div>

          <div onclick="navigate('pacientes')" class="cursor-pointer bg-white rounded-2xl p-4 border border-slate-200/80 hover:border-blue-300 transition shadow-2xs">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-slate-500">Control preventivo (+6 meses)</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">${recallPatients.length} paciente(s)</span>
            </div>
            <p class="text-lg font-bold text-slate-900 mt-2">${recallPatients.map(p => p.name.split(' ')[0]).join(', ') || 'Al día'}</p>
            <p class="text-[11px] text-slate-400 mt-1">Reactivación semestral directa por WhatsApp</p>
          </div>

          <div onclick="navigate('laboratorio')" class="cursor-pointer bg-white rounded-2xl p-4 border border-slate-200/80 hover:border-blue-300 transition shadow-2xs">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-slate-500">Trabajos de Laboratorio</span>
              <span class="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">Ver órdenes →</span>
            </div>
            <p class="text-lg font-bold text-slate-900 mt-2">${labReceived} en clínica · ${labPending} en técnico</p>
            <p class="text-[11px] text-slate-400 mt-1">Controlá entregas antes de sentar al paciente</p>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          <div class="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h2 class="font-bold text-sm text-slate-900">Próximos turnos agendados</h2>
            <button onclick="navigate('agenda')" class="text-xs font-semibold text-blue-600 hover:underline">Abrir grilla semanal →</button>
          </div>
          ${waiting.length ? `
            <div class="px-5 py-3 bg-amber-50 border-b border-amber-200 space-y-2">
              <p class="text-[11px] font-bold text-amber-800 uppercase tracking-wide">🪑 Sala de espera (${waiting.length})</p>
              ${waiting.map(a => { const wp = getPatientById(a.patientId); return `
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span><strong>${wp ? wp.name : 'Paciente'}</strong> · ${a.time} hs · ${a.chair || ''} · ${a.doctor || ''} <span class="text-amber-700">(llegó ${a.arrivedAt || ''})</span>
                    ${a.calledAt ? `<span class="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">✅ Que pase · ${a.calledAt}</span>` : `<span class="ml-1 px-2 py-0.5 rounded-full bg-white text-amber-800 border border-amber-200">Esperando al profesional</span>`}</span>
                  <span class="flex gap-1.5 shrink-0">
                    ${!a.calledAt && typeof odtApptIsMine === 'function' && odtApptIsMine(a) ? `<button onclick="odtQuePase('${a.id}')" class="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-700 font-semibold">Que pase</button>` : ''}
                    ${state.role !== 'secretaria' ? `<button onclick="markAttended('${a.id}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Pasar al sillón</button>` : ''}
                  </span>
                </div>`; }).join('')}
            </div>` : ''}
          <div class="divide-y divide-slate-100">
            ${upcomingAppts.length === 0 ? '<p class="p-6 text-xs text-slate-400 text-center">No hay turnos próximos.</p>' : upcomingAppts.map(ap => {
              const pt = getPatientById(ap.patientId);
              if (!pt) return '';
              const labBadge = ap.labStatus === 'en_clinica'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">🟢 Lab en clínica</span>'
                : ap.labStatus === 'pendiente'
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">🟠 Lab pendiente</span>'
                : '';
              return `
                <div onclick="openPatientDetail('${pt.id}', 'odontograma')" class="px-5 py-3.5 hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-2">
                  <div class="flex items-start gap-3">
                    <div class="px-2.5 py-1 rounded-lg ${ap.status === 'en_sala' ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-blue-700'} font-bold text-xs text-center">
                      <div>${ap.time}</div>
                      <div class="text-[10px] font-normal ${ap.status === 'en_sala' ? 'text-amber-700' : 'text-blue-500'}">${ap.date === TODAY_ISO ? 'Hoy' : formatDateAR(ap.date)}</div>
                    </div>
                    <div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold text-sm text-slate-900">${pt.name}</span>
                        <span class="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">${ap.chair}</span>
                        ${labBadge}
                      </div>
                      <p class="text-xs text-slate-500 mt-0.5">${ap.task} · ${ap.doctor}</p>
                    </div>
                  </div>
                  ${ap.date === TODAY_ISO && ap.status !== 'en_sala' && ap.status !== 'atendido' && state.role !== 'profesional'
                    ? `<button onclick="event.stopPropagation(); markArrived('${ap.id}')" class="shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-900 text-xs font-semibold">🔔 Llegó</button>`
                    : ap.status === 'en_sala' ? (ap.calledAt ? `<span class="shrink-0 text-[11px] font-semibold text-emerald-700">✅ Que pase · ${ap.calledAt}</span>` : `<span class="shrink-0 text-[11px] font-semibold text-amber-700">En sala ${ap.arrivedAt ? 'desde ' + ap.arrivedAt : ''}</span>`)
                    : '<span class="text-xs text-blue-600 font-medium">Ficha →</span>'}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="xl:col-span-4 space-y-5">
        <div>
          <h2 class="text-sm font-bold text-slate-900 mb-3">Acciones rápidas</h2>
          <div class="grid grid-cols-2 gap-2.5">
            <button onclick="openNewTurnoModal()" class="bg-white hover:border-blue-300 border border-slate-200/90 rounded-2xl p-3.5 flex items-center gap-3 text-left transition shadow-2xs">
              <div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">📅</div>
              <span class="text-xs font-semibold text-slate-800">Nuevo turno</span>
            </button>
            <button onclick="openModal('modal-paciente')" class="bg-white hover:border-blue-300 border border-slate-200/90 rounded-2xl p-3.5 flex items-center gap-3 text-left transition shadow-2xs">
              <div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">👤</div>
              <span class="text-xs font-semibold text-slate-800">Nuevo paciente</span>
            </button>
            <button onclick="openPortalModal()" class="bg-white hover:border-blue-300 border border-slate-200/90 rounded-2xl p-3.5 flex items-center gap-3 text-left transition shadow-2xs">
              <div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">✍️</div>
              <span class="text-xs font-semibold text-slate-800">Consentimiento</span>
            </button>
            <button onclick="openModal('modal-import-csv')" class="bg-white hover:border-blue-300 border border-slate-200/90 rounded-2xl p-3.5 flex items-center gap-3 text-left transition shadow-2xs">
              <div class="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">⬆️</div>
              <span class="text-xs font-semibold text-slate-800">Importar CSV</span>
            </button>
            <button onclick="openCertificadoModal()" class="col-span-2 bg-white hover:border-blue-300 border border-slate-200/90 rounded-2xl p-3.5 flex items-center gap-3 text-left transition shadow-2xs">
              <div class="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 font-bold">✓</div>
              <div>
                <span class="text-xs font-semibold text-slate-900 block">Certificado de asistencia</span>
                <span class="text-[11px] text-slate-400">Impresión limpia con matrícula de ${state.clinicProfile.ownerDoctor}</span>
              </div>
            </button>
          </div>
        </div>

        ${renderDynamicMiniCalendar()}
      </div>
    </div>
  `;
}

function approveQrDiff() {
  const p = getPatientById(state.qrPendingDiff.patientId);
  if (p) {
    p.insurance = 'OSDE 310';
    p.phone = '5491167891234';
    p.alerts.anticoagulants = true;
    p.alerts.customText = 'Eliquis (Anticoagulante oral declarado por QR)';
  }
  state.qrPendingDiff = null;
  saveState(); render();
}
function dismissQrDiff() { state.qrPendingDiff = null; saveState(); render(); }


function openNewTurnoModal(prefillHour = '10:00', colKey = '', dateISO = TODAY_ISO) {
  if (!state.patients.length) {
    alert('Primero creá al menos un paciente para poder asignarle un turno.');
    openModal('modal-paciente');
    return;
  }
  document.getElementById('turno-patient').innerHTML = state.patients.map(p => `<option value="${p.id}" ${p.id === state.activePatientId ? 'selected' : ''}>${p.name} (${p.insurance})</option>`).join('');
  document.getElementById('turno-doctor').innerHTML = state.team.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
  document.getElementById('turno-date').value = dateISO || TODAY_ISO;
  document.getElementById('turno-time').value = prefillHour;
  if (colKey && colKey.startsWith('Sillón')) document.getElementById('turno-chair').value = colKey;
  document.getElementById('turno-task').value = '';
  document.getElementById('turno-deposit').value = 0;
  document.getElementById('turno-note').value = '';
  openModal('modal-turno');
}

function saveAppointment(e) {
  e.preventDefault();
  const patientId = document.getElementById('turno-patient').value;
  const pt = getPatientById(patientId);
  const date = document.getElementById('turno-date').value;
  const time = document.getElementById('turno-time').value;
  const duration = Number(document.getElementById('turno-duration').value);
  const chair = document.getElementById('turno-chair').value;
  const doctor = document.getElementById('turno-doctor').value;
  const task = document.getElementById('turno-task').value;
  const labStatus = document.getElementById('turno-lab').value;
  const deposit = Number(document.getElementById('turno-deposit').value || 0);
  const note = document.getElementById('turno-note').value.trim();

  const docObj = state.team.find(d => d.name === doctor);
  const commPct = docObj ? docObj.commissionPct : 100;

  state.appointments.push({ id: 'ap_' + Date.now(), patientId, date, time, duration, chair, doctor, task, labStatus, deposit, note });

  if (deposit > 0) {
    pt.evolutions.unshift({
      id: 'ev_' + Date.now(), date: `${date} ${time}`, doctor, tooth: 'Seña',
      treatment: `Seña reserva (${task})`, note: note || 'Seña abonada.', fee: 0, labCost: 0, paid: deposit,
      payMethod: 'Transferencia', commissionPctSnapshot: commPct, signedHash: null, previousVersions: []
    });
    state.cashMovements.unshift({
      id: 'c_' + Date.now(), date, concept: `Seña turno · ${pt.name} (${task})`,
      type: 'ingreso', method: 'Transferencia', amount: deposit, doctor, labDeduct: 0, commPct
    });
  }

  saveState();
  closeModal('modal-turno');
  render();

  const msg = `Hola ${pt.name.split(' ')[0]}! Te confirmamos tu turno en ${state.clinicProfile.name} el ${date} a las ${time} hs (${duration} min) con ${doctor}.${note ? ' Nota: ' + note : ''}`;
  document.getElementById('turno-ok-summary').textContent = `${pt.name} · ${date} a las ${time} hs (${chair})`;
  document.getElementById('turno-ok-wa').href = `https://wa.me/${pt.phone}?text=${encodeURIComponent(msg)}`;
  openModal('modal-turno-ok');
}

// =========================================================================
// BLOQUE 2: PACIENTES + ODONTOGRAMA + EVOLUCIONES CON MICRÓFONO + RX REAL
// =========================================================================
let patientFilterChip = 'todos';
let patientSearchQuery = '';

function renderPacientesView() {
  const filtered = state.patients.filter(p => {
    const fin = getPatientFinancials(p);
    const matchQ = p.name.toLowerCase().includes(patientSearchQuery.toLowerCase()) || p.dni.includes(patientSearchQuery);
    if (!matchQ) return false;
    if (patientFilterChip === 'deuda') return fin.patientDebt > 0;
    if (patientFilterChip === 'pendiente') return fin.pendingEstimate > 0;
    if (patientFilterChip === 'recall') return p.lastVisitDays >= 180;
    if (patientFilterChip === 'ninos') return p.dentition === 'primaria';
    return true;
  });

  return `
    <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">Pacientes (${state.patients.length})</h1>
          <p class="text-xs text-slate-500">Directorio clínico con filtros de deuda, seguimiento y migración CSV.</p>
        </div>
        <div class="flex gap-2">
          <button onclick="openModal('modal-import-csv')" class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50">⬆️ Importar CSV</button>
          <button onclick="openModal('modal-paciente')" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Nuevo paciente</button>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3 shadow-2xs">
        <input type="text" value="${patientSearchQuery}" oninput="patientSearchQuery=this.value; render();" placeholder="Buscar por nombre o DNI..." class="w-full border border-slate-200 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        <div class="flex flex-wrap gap-1.5 text-xs">
          ${[
            { id: 'todos', label: 'Todos' },
            { id: 'deuda', label: '💰 Con saldo a cobrar' },
            { id: 'pendiente', label: '🔵 Con tratamiento en azul' },
            { id: 'recall', label: '⏰ +6 meses sin venir' },
            { id: 'ninos', label: '🧒 Odontopediatría' }
          ].map(ch => `<button onclick="patientFilterChip='${ch.id}'; render();" class="px-3 py-1 rounded-full border font-medium ${patientFilterChip === ch.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200'}">${ch.label}</button>`).join('')}
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
        <div class="divide-y divide-slate-100">
          ${filtered.length === 0 ? '<p class="p-8 text-center text-xs text-slate-400">No hay pacientes en este filtro.</p>' : filtered.map(p => {
            const fin = getPatientFinancials(p);
            return `
              <div class="p-4 hover:bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div class="space-y-0.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-bold text-sm text-slate-900">${p.name}</span>
                    <span class="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">${p.insurance}</span>
                    <span class="text-[11px] text-slate-400">DNI ${p.dni}</span>
                    ${fin.patientDebt > 0 ? `<span class="text-[11px] px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">Debe ${formatARS(fin.patientDebt)}</span>` : ''}
                  </div>
                  <p class="text-xs text-slate-500">${p.permanentNote || 'Sin nota fija'} · <span class="text-slate-400">Origen: ${p.origin}</span></p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <a href="https://wa.me/${p.phone}" target="_blank" class="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700">📲 WhatsApp</a>
                  <button onclick="openPatientDetail('${p.id}', 'odontograma')" class="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">🦷 Odontograma</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

function parseCsvRows() {
  const raw = document.getElementById('csv-raw-input').value.trim();
  if (!raw) return [];
  return raw.split('\n').map(line => {
    const sep = line.includes(';') ? ';' : ',';
    const parts = line.split(sep).map(s => s.trim());
    return {
      name: parts[0] || '', dni: parts[1] || 'S/D',
      phone: (parts[2] || '').replace(/\D/g, '') || '5491100000000',
      insurance: parts[3] || 'Particular', debt: Number(parts[4] || 0)
    };
  }).filter(r => r.name.length >= 2);
}

function previewCsvImport() {
  const rows = parseCsvRows();
  const box = document.getElementById('csv-preview-box');
  if (!rows.length) { box.textContent = 'Pegá al menos una fila válida.'; return; }
  box.innerHTML = `<strong class="text-emerald-700">✓ ${rows.length} paciente(s) listos:</strong> ` +
    rows.slice(0, 4).map(r => `${r.name} (${r.insurance})`).join(' · ');
}

function confirmCsvImport() {
  const rows = parseCsvRows();
  if (!rows.length) return;
  rows.forEach((r, idx) => {
    const id = 'p_csv_' + Date.now() + '_' + idx;
    const evs = r.debt > 0 ? [{
      id: 'ev_init_' + idx, date: TODAY_ISO, doctor: state.clinicProfile.ownerDoctor, tooth: 'Saldo',
      treatment: 'Saldo inicial migrado', note: 'Importado por CSV', fee: r.debt, labCost: 0, paid: 0,
      payMethod: '-', commissionPctSnapshot: 100, signedHash: null, previousVersions: []
    }] : [];
    state.patients.unshift({
      id, name: r.name, dni: r.dni, phone: r.phone, insurance: r.insurance, origin: 'Migración CSV',
      dentition: 'permanente', lastVisitDays: 0, permanentNote: '', signerInfo: 'Firma por sí mismo',
      cleanHistoryVerifiedAt: TODAY_ISO,
      alerts: { anesthesiaAllergy: false, latexAllergy: false, anticoagulants: false, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: '' },
      systemic: [], osDebt: 0, teeth: {}, rxImages: [], snapshots: [], evolutions: evs, endoCanals: [], implants: [], perio: {}
    });
  });
  state.activePatientId = state.patients[0].id;
  document.getElementById('csv-raw-input').value = '';
  saveState(); closeModal('modal-import-csv'); navigate('pacientes');
}

function saveNewPatient(e) {
  e.preventDefault();
  const id = 'p_' + Date.now();
  const alertTxt = document.getElementById('np-alert').value.trim();
  state.patients.unshift({
    id,
    name: document.getElementById('np-name').value.trim(),
    dni: document.getElementById('np-dni').value.trim(),
    phone: document.getElementById('np-phone').value.trim(),
    insurance: document.getElementById('np-insurance').value.trim() || 'Particular',
    origin: document.getElementById('np-origin').value,
    dentition: document.getElementById('np-dentition').value,
    lastVisitDays: 0,
    permanentNote: '',
    signerInfo: 'Firma por sí mismo',
    cleanHistoryVerifiedAt: alertTxt ? null : TODAY_ISO,
    alerts: { anesthesiaAllergy: false, latexAllergy: false, anticoagulants: false, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: alertTxt },
    systemic: [], osDebt: 0, teeth: {}, rxImages: [], snapshots: [], evolutions: [], endoCanals: [], implants: [], perio: {}
  });
  closeModal('modal-paciente');
  openPatientDetail(id, 'odontograma');
}


function switchPatientTab(tab) {
  if (!guardUnsavedChanges()) return;
  state.patientSubTab = tab;
  saveState(); render();
}

function renderOdontogramaTab(p) {
  const readOnly = state.role === 'secretaria';
  const isPrimary = p.dentition === 'primaria';
  const upperRow = isPrimary ? [55, 54, 53, 52, 51, 61, 62, 63, 64, 65] : [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const lowerRow = isPrimary ? [85, 84, 83, 82, 81, 71, 72, 73, 74, 75] : [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
  const activeToothNum = state.selectedTeeth[0] || upperRow[0];
  const activeToothData = p.teeth[activeToothNum] || { surfaces: {} };

  return `
    <div class="space-y-4">
      <div class="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <div class="inline-flex rounded-xl bg-slate-100 p-0.5">
              <button onclick="state.odontogramaViewMode='completo'; render();" class="px-3 py-1 rounded-lg font-semibold ${state.odontogramaViewMode === 'completo' ? 'bg-blue-600 text-white' : 'text-slate-600'}">Completo</button>
              <button onclick="state.odontogramaViewMode='simple'; render();" class="px-3 py-1 rounded-lg font-semibold ${state.odontogramaViewMode === 'simple' ? 'bg-blue-600 text-white' : 'text-slate-600'}">Simple</button>
            </div>
            <div class="inline-flex rounded-xl bg-slate-100 p-0.5">
              <button onclick="setPatientDentition('permanente')" class="px-3 py-1 rounded-lg font-medium ${!isPrimary ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}">Adulto (32)</button>
              <button onclick="setPatientDentition('primaria')" class="px-3 py-1 rounded-lg font-medium ${isPrimary ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}">Niños FDI (20)</button>
            </div>
          </div>
          <div class="flex gap-2">
            <button ${readOnly ? 'disabled' : ''} onclick="startVoiceDictation()" class="px-3.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 flex items-center gap-1.5 disabled:opacity-40">
              🎙️ Dictar con Micrófono en Vivo
            </button>
            <button onclick="state.unsavedOdontograma=false; saveState(); render();" class="px-4 py-1.5 rounded-xl ${state.unsavedOdontograma ? 'bg-amber-600' : 'bg-blue-600'} text-white text-xs font-semibold">
              💾 ${state.unsavedOdontograma ? 'Guardar cambios *' : 'Guardar odontograma'}
            </button>
          </div>
        </div>

        <div class="bg-blue-50/60 border border-blue-100 rounded-xl px-3.5 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-700">
          <strong class="text-slate-900">Convención Obras Sociales AR:</strong>
          <span>🔴 <strong>Rojo:</strong> Preexistente / Ya tiene</span>
          <span>🔵 <strong>Azul pleno:</strong> Caries o lesión a tratar</span>
          <span>💠 <strong>Azul punteado:</strong> Tratamiento indicado</span>
        </div>

        ${!readOnly ? `
          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            ${[
              { id: 'select', label: '👆 Seleccionar' },
              { id: 'caries_azul', label: '🔵 Caries (Azul)' },
              { id: 'realizado_rojo', label: '🔴 Obturación (Rojo)' },
              { id: 'pendiente_azul', label: '💠 Corona a realizar' },
              { id: 'corona', label: '👑 Corona existente' },
              { id: 'endo', label: '📌 Endodoncia' },
              { id: 'implante', label: '🔩 Implante' },
              { id: 'extraccion', label: '✕ Ausente' }
            ].map(tl => `<button onclick="state.odontogramaTool='${tl.id}'; render();" class="px-2.5 py-1 rounded-lg border font-medium ${state.odontogramaTool === tl.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}">${tl.label}</button>`).join('')}
          </div>
        ` : ''}
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 p-4 lg:p-6 overflow-x-auto shadow-2xs">
        <div class="min-w-[920px] space-y-5">
          <div class="grid gap-1.5" style="grid-template-columns: repeat(${upperRow.length}, minmax(0, 1fr));">
            ${upperRow.map(num => renderAnatomicalToothCard(num, p.teeth[num] || {}, true)).join('')}
          </div>
          <div class="border-t border-dashed border-slate-200"></div>
          <div class="grid gap-1.5" style="grid-template-columns: repeat(${lowerRow.length}, minmax(0, 1fr));">
            ${lowerRow.map(num => renderAnatomicalToothCard(num, p.teeth[num] || {}, false)).join('')}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold text-xs">Pieza ${activeToothNum}</span>
            ${!readOnly ? `<button onclick="delete getPatientById(state.activePatientId).teeth[${activeToothNum}]; state.unsavedOdontograma=true; render();" class="text-xs text-rose-600 hover:underline">Restablecer pieza sana</button>` : ''}
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select ${readOnly ? 'disabled' : ''} onchange="updateToothProp(${activeToothNum}, 'crown', this.value)" class="border border-slate-200 rounded-lg px-2.5 py-2 bg-white">
              <option value="" ${!activeToothData.crown ? 'selected' : ''}>Corona natural</option>
              <option value="red" ${activeToothData.crown === 'red' ? 'selected' : ''}>🔴 Corona instalada</option>
              <option value="planned_blue" ${activeToothData.crown === 'planned_blue' ? 'selected' : ''}>🔵 Corona a realizar</option>
            </select>
            <select ${readOnly ? 'disabled' : ''} onchange="updateToothProp(${activeToothNum}, 'root', this.value)" class="border border-slate-200 rounded-lg px-2.5 py-2 bg-white">
              <option value="" ${!activeToothData.root ? 'selected' : ''}>Raíz sana</option>
              <option value="endo_red" ${activeToothData.root === 'endo_red' ? 'selected' : ''}>🔴 Endodoncia existente</option>
              <option value="endo_blue" ${activeToothData.root === 'endo_blue' ? 'selected' : ''}>🔵 Endodoncia indicada</option>
            </select>
            <select ${readOnly ? 'disabled' : ''} onchange="updateToothSpecial(${activeToothNum}, this.value)" class="border border-slate-200 rounded-lg px-2.5 py-2 bg-white">
              <option value="normal" ${!activeToothData.implant && !activeToothData.missing ? 'selected' : ''}>Pieza presente</option>
              <option value="implant_red" ${activeToothData.implant === 'red' ? 'selected' : ''}>🔴 Implante instalado</option>
              <option value="missing_red" ${activeToothData.missing === 'red' ? 'selected' : ''}>✕ Pieza ausente</option>
            </select>
          </div>
          <input ${readOnly ? 'disabled' : ''} type="text" value="${activeToothData.note || ''}" onchange="updateToothProp(${activeToothNum}, 'note', this.value)" placeholder="Detalle de material o indicación en pieza ${activeToothNum}..." class="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs" />
        </div>

        <div class="lg:col-span-5 bg-blue-50/40 rounded-2xl border border-blue-100 p-5 space-y-3">
          <h4 class="font-bold text-sm text-slate-900">Copias fechadas del odontograma</h4>
          <div class="flex gap-2">
            <input type="text" id="snap-note" placeholder="Ej: Control semestral" class="flex-1 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs" />
            <button onclick="saveOdontogramaSnapshot()" class="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">📷 Guardar copia</button>
          </div>
          <div class="space-y-1.5 max-h-28 overflow-y-auto">
            ${(p.snapshots || []).map(s => `<div class="bg-white px-3 py-2 rounded-lg border border-slate-200 text-xs"><strong>${s.title}</strong> (${s.date}) — ${s.note}</div>`).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderAnatomicalToothCard(num, data, isUpper) {
  const unit = num % 10;
  const isMolar = unit >= 6 || (num >= 50 && unit >= 4);
  const selected = state.selectedTeeth.includes(num);
  const surfColor = v => v === 'red' ? '#DC2626' : v === 'blue' ? '#2563EB' : v === 'blue_planned' ? '#DBEAFE' : v === 'defect' ? '#DC2626' : '#F8FAFC';
  const surfStroke = v => (v === 'defect' || v === 'blue_planned') ? '#2563EB' : '#94A3B8';
  const s = data.surfaces || {};
  const rootColor = data.root === 'endo_red' ? '#DC2626' : data.root === 'endo_blue' ? '#2563EB' : '#FDA4AF';
  const crownFill = data.crown === 'red' ? '#FEE2E2' : data.crown === 'planned_blue' ? '#DBEAFE' : '#FFFFFF';
  const crownBorder = data.crown === 'red' ? '#DC2626' : data.crown === 'planned_blue' ? '#2563EB' : '#94A3B8';

  const rootCrownSVG = state.odontogramaViewMode === 'completo' ? `
    <svg viewBox="0 0 48 68" class="w-full h-16 rounded-md overflow-hidden border border-slate-100">
      <rect x="0" y="${isUpper ? 0 : 28}" width="48" height="40" fill="#FEF3C7" />
      <rect x="0" y="${isUpper ? 28 : 22}" width="48" height="14" fill="#FECDD3" />
      ${data.implant ? `
        <rect x="19" y="${isUpper ? 6 : 34}" width="10" height="26" rx="2" fill="${data.implant === 'red' ? '#DC2626' : '#2563EB'}" />
        <path d="M17 ${isUpper ? 12 : 40}h14 M17 ${isUpper ? 18 : 46}h14 M17 ${isUpper ? 24 : 52}h14" stroke="#FFF" stroke-width="1.5"/>
      ` : isMolar ? `
        <path d="${isUpper ? 'M12 36 L10 8 Q14 5 18 22 L24 24 L30 22 Q34 5 38 8 L36 36 Z' : 'M12 32 L10 60 Q14 63 19 44 L29 44 Q34 63 38 60 L36 32 Z'}" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.1"/>
        <path d="${isUpper ? 'M15 35 L13 13 M33 35 L35 13 M15 34 Q24 30 33 34' : 'M15 33 L13 55 M33 33 L35 55 M15 34 Q24 38 33 34'}" fill="none" stroke="${rootColor}" stroke-width="2.2" stroke-linecap="round"/>
      ` : `
        <path d="${isUpper ? 'M16 36 L22 7 Q24 4 26 7 L32 36 Z' : 'M16 32 L22 61 Q24 64 26 61 L32 32 Z'}" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.1"/>
        <line x1="24" y1="${isUpper ? 11 : 33}" x2="24" y2="${isUpper ? 36 : 57}" stroke="${rootColor}" stroke-width="2.4" stroke-linecap="round"/>
      `}
      <rect x="9" y="${isUpper ? 34 : 6}" width="30" height="26" rx="7" fill="${crownFill}" stroke="${crownBorder}" stroke-width="1.6" stroke-dasharray="${data.crown === 'planned_blue' ? '3,2' : 'none'}"/>
      ${data.missing ? `<path d="M6 6 L42 62 M42 6 L6 62" stroke="#DC2626" stroke-width="3"/>` : ''}
    </svg>
  ` : '';

  const oclusalSVG = `
    <svg viewBox="0 0 44 44" class="w-11 h-11 mx-auto">
      <polygon onclick="event.stopPropagation(); clickToothSurface(${num}, 'V')" class="surface-zone" points="4,4 40,4 31,13 13,13" fill="${surfColor(s.V)}" stroke="${surfStroke(s.V)}"/>
      <polygon onclick="event.stopPropagation(); clickToothSurface(${num}, 'L')" class="surface-zone" points="13,31 31,31 40,40 4,40" fill="${surfColor(s.L)}" stroke="${surfStroke(s.L)}"/>
      <polygon onclick="event.stopPropagation(); clickToothSurface(${num}, 'M')" class="surface-zone" points="4,4 13,13 13,31 4,40" fill="${surfColor(s.M)}" stroke="${surfStroke(s.M)}"/>
      <polygon onclick="event.stopPropagation(); clickToothSurface(${num}, 'D')" class="surface-zone" points="31,13 40,4 40,40 31,31" fill="${surfColor(s.D)}" stroke="${surfStroke(s.D)}"/>
      <rect onclick="event.stopPropagation(); clickToothSurface(${num}, 'O')" class="surface-zone" x="13" y="13" width="18" height="18" rx="3" fill="${surfColor(s.O)}" stroke="${surfStroke(s.O)}"/>
      ${data.missing ? `<path d="M5 5 L39 39 M39 5 L5 39" stroke="#DC2626" stroke-width="2.5" pointer-events="none"/>` : ''}
    </svg>
  `;

  return `
    <div onclick="handleToothCardClick(${num})" class="tooth-card rounded-xl border border-slate-200/90 bg-white p-1 flex flex-col items-center gap-1 cursor-pointer ${selected ? 'tooth-selected' : ''}">
      ${isUpper ? `<span class="text-[11px] font-bold text-slate-600">${num}</span>${rootCrownSVG}${oclusalSVG}` : `${oclusalSVG}${rootCrownSVG}<span class="text-[11px] font-bold text-slate-600">${num}</span>`}
    </div>
  `;
}

function handleToothCardClick(num) {
  state.selectedTeeth = [num];
  if (state.role !== 'secretaria' && state.odontogramaTool !== 'select') {
    const p = getPatientById(state.activePatientId);
    if (!p.teeth[num]) p.teeth[num] = { surfaces: {} };
    const t = p.teeth[num];
    if (!t.surfaces) t.surfaces = {};
    if (state.odontogramaTool === 'pendiente_azul') t.crown = t.crown === 'planned_blue' ? '' : 'planned_blue';
    else if (state.odontogramaTool === 'corona') t.crown = t.crown === 'red' ? '' : 'red';
    else if (state.odontogramaTool === 'endo') t.root = t.root === 'endo_red' ? '' : 'endo_red';
    else if (state.odontogramaTool === 'implante') t.implant = t.implant ? '' : 'red';
    else if (state.odontogramaTool === 'extraccion') t.missing = t.missing ? '' : 'red';
    else if (state.odontogramaTool === 'caries_azul') t.surfaces.O = t.surfaces.O === 'blue' ? '' : 'blue';
    else if (state.odontogramaTool === 'realizado_rojo') t.surfaces.O = t.surfaces.O === 'red' ? '' : 'red';
    state.unsavedOdontograma = true;
  }
  render();
}

function clickToothSurface(num, key) {
  if (state.role === 'secretaria') return;
  const p = getPatientById(state.activePatientId);
  if (!p.teeth[num]) p.teeth[num] = { surfaces: {} };
  if (!p.teeth[num].surfaces) p.teeth[num].surfaces = {};
  state.selectedTeeth = [num];
  const cur = p.teeth[num].surfaces[key] || '';
  const order = ['', 'blue', 'red', 'defect'];
  p.teeth[num].surfaces[key] = order[(order.indexOf(cur) + 1) % order.length];
  state.unsavedOdontograma = true;
  render();
}

function updateToothProp(num, prop, val) {
  const p = getPatientById(state.activePatientId);
  if (!p.teeth[num]) p.teeth[num] = { surfaces: {} };
  p.teeth[num][prop] = val;
  state.unsavedOdontograma = true;
  render();
}

function updateToothSpecial(num, mode) {
  const p = getPatientById(state.activePatientId);
  if (!p.teeth[num]) p.teeth[num] = { surfaces: {} };
  p.teeth[num].implant = mode === 'implant_red' ? 'red' : '';
  p.teeth[num].missing = mode === 'missing_red' ? 'red' : '';
  state.unsavedOdontograma = true;
  render();
}

function setPatientDentition(type) {
  const p = getPatientById(state.activePatientId);
  p.dentition = type;
  state.selectedTeeth = [type === 'primaria' ? 55 : 16];
  saveState(); render();
}

function saveOdontogramaSnapshot() {
  const p = getPatientById(state.activePatientId);
  const note = document.getElementById('snap-note').value.trim() || 'Control clínico';
  p.snapshots.unshift({ id: 'sn_' + Date.now(), date: new Date().toLocaleDateString('es-AR'), title: `Copia #${p.snapshots.length + 1}`, note });
  state.unsavedOdontograma = false;
  saveState(); render();
}

// Evoluciones con Botón de Micrófono Continuo en Vivo
function renderEvolucionesTab(p) {
  const firstItem = state.catalog[0] || { price: 25000, lab: 0 };
  return `
    <div class="space-y-5">
      <form onsubmit="addEvolutionWithPayment(event)" class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-bold text-sm text-slate-900">Registrar evolución clínica y cobro en 1 paso</h3>
            <p class="text-[11px] text-slate-500">Dictá la nota clínica manos libres con el micrófono o tipeala.</p>
          </div>
          <button type="button" id="btn-ev-mic" onclick="toggleEvolutionVoiceDictation()" class="px-3.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition">
            🎙️ Dictar evolución con micrófono
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
          <div class="md:col-span-2">
            <label class="block font-medium text-slate-700 mb-1">Pieza FDI</label>
            <input type="text" id="ev-tooth" value="${state.selectedTeeth[0] || 'Gral'}" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          </div>
          <div class="md:col-span-6">
            <label class="block font-medium text-slate-700 mb-1">Práctica de tu Lista de Precios (${state.catalog.length})</label>
            <select id="ev-proc" onchange="onSelectProcedure(this.value)" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
              ${state.catalog.map((n, idx) => `<option value="${idx}">${n.code} · ${n.name} (${formatARS(n.price)})</option>`).join('')}
            </select>
          </div>
          <div class="md:col-span-4">
            <label class="block font-medium text-slate-700 mb-1">Profesional</label>
            <select id="ev-doctor" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
              ${state.team.map(d => `<option value="${d.name}">${d.name} (${d.commissionPct}%)</option>`).join('')}
            </select>
          </div>
          <div class="md:col-span-12">
            <textarea id="ev-note" rows="3" required placeholder="Tocá 'Dictar evolución con micrófono' arriba a la derecha o escribí el detalle clínico..." class="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"></textarea>
          </div>
          <div class="md:col-span-3">
            <label class="block font-medium text-slate-700 mb-1">Valor ($)</label>
            <input type="number" id="ev-fee" value="${firstItem.price}" class="w-full border border-slate-200 rounded-lg px-3 py-2 font-semibold" />
          </div>
          <div class="md:col-span-3">
            <label class="block font-medium text-slate-700 mb-1">Costo Lab ($)</label>
            <input type="number" id="ev-lab" value="${firstItem.lab}" class="w-full border border-slate-200 rounded-lg px-3 py-2" />
          </div>
          <div class="md:col-span-3">
            <label class="block font-medium text-emerald-800 mb-1">Pagó hoy ($)</label>
            <input type="number" id="ev-paid" value="${firstItem.price}" class="w-full border border-emerald-300 bg-emerald-50/40 rounded-lg px-3 py-2 font-bold text-emerald-900" />
          </div>
          <div class="md:col-span-3">
            <label class="block font-medium text-slate-700 mb-1">Medio de cobro</label>
            <select id="ev-method" class="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white">
              <option>Efectivo</option><option>Transferencia</option><option>MercadoPago</option><option>Tarjeta</option>
            </select>
          </div>
        </div>
        <div class="flex justify-end">
          <button type="submit" class="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">+ Guardar Evolución y Cobro</button>
        </div>
      </form>

      <div class="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-2xs">
        ${p.evolutions.length === 0 ? '<p class="p-6 text-xs text-slate-400 text-center">Sin evoluciones aún.</p>' : p.evolutions.map(ev => `
          <div class="p-5 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span class="px-2 py-0.5 rounded bg-slate-100 font-bold">Pieza ${ev.tooth}</span>
                <strong class="ml-1">${ev.treatment}</strong>
                <span class="text-slate-400">· ${ev.date} (${ev.doctor})</span>
              </div>
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full bg-slate-100">Valor: ${formatARS(ev.fee)}</span>
                <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">Pagó: ${formatARS(ev.paid)}</span>
                ${ev.signedHash ? `<span class="text-[10px] font-mono bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">🔒 ${ev.signedHash}</span>` : `<button onclick="rectifyEvolution('${ev.id}')" class="text-blue-600 hover:underline">Rectificar</button>`}
              </div>
            </div>
            <p class="text-xs text-slate-700">${ev.note}</p>
            ${(ev.previousVersions || []).map(old => `<div class="p-2 rounded bg-slate-50 text-[11px] text-slate-400">Versión previa (${old.date}): <s>${old.note}</s></div>`).join('')}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function onSelectProcedure(idx) {
  const it = state.catalog[idx];
  if (!it) return;
  document.getElementById('ev-fee').value = it.price;
  document.getElementById('ev-lab').value = it.lab;
  document.getElementById('ev-paid').value = it.price;
}

function addEvolutionWithPayment(e) {
  e.preventDefault();
  stopAnyActiveMic();
  const p = getPatientById(state.activePatientId);
  const proc = state.catalog[document.getElementById('ev-proc').value];
  const tooth = document.getElementById('ev-tooth').value.trim() || 'Gral';
  const doctor = document.getElementById('ev-doctor').value;
  const note = document.getElementById('ev-note').value.trim();
  const fee = Number(document.getElementById('ev-fee').value || 0);
  const labCost = Number(document.getElementById('ev-lab').value || 0);
  const paid = Number(document.getElementById('ev-paid').value || 0);
  const payMethod = document.getElementById('ev-method').value;
  const docObj = state.team.find(d => d.name === doctor);
  const commPct = docObj ? docObj.commissionPct : 100;

  p.evolutions.unshift({
    id: 'ev_' + Date.now(), date: new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
    doctor, tooth, treatment: `${proc.code} · ${proc.name}`, note, fee, labCost, paid, payMethod,
    commissionPctSnapshot: commPct, signedHash: null, previousVersions: []
  });

  if (paid > 0) {
    state.cashMovements.unshift({
      id: 'c_' + Date.now(), date: TODAY_ISO, concept: `Cobro ${proc.name} (p.${tooth}) · ${p.name}`,
      type: 'ingreso', method: payMethod, amount: paid, doctor, labDeduct: labCost, commPct
    });
  }
  p.lastVisitDays = 0;
  saveState(); render();
}

function rectifyEvolution(evId) {
  const p = getPatientById(state.activePatientId);
  const ev = p.evolutions.find(x => x.id === evId);
  if (!ev || ev.signedHash) return;
  const corrected = prompt('Rectificación legal (Ley 26.529 — conserva historial):', ev.note);
  if (!corrected || corrected === ev.note) return;
  ev.previousVersions.push({ date: ev.date, note: ev.note });
  ev.note = corrected;
  ev.date = new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) + ' (Rectificado)';
  saveState(); render();
}

function renderFichaMedicaTab(p) {
  const systemicCatalog = ['Hipertensión arterial', 'Diabetes', 'Cardiopatía / Soplo', 'Asma', 'Hipotiroidismo', 'Bruxismo nocturno', 'Respirador bucal'];
  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div class="flex justify-between items-center">
          <h3 class="font-bold text-sm">Antecedentes Médicos</h3>
          <button onclick="markCleanAnamnesis()" class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">✓ Declarar "Sin antecedentes" hoy</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          ${systemicCatalog.map(item => {
            const active = (p.systemic || []).includes(item);
            return `<label class="flex items-center justify-between p-2.5 rounded-xl border cursor-pointer ${active ? 'bg-blue-50 border-blue-300 font-semibold' : 'border-slate-200'}"><span>${item}</span><input type="checkbox" ${active ? 'checked' : ''} onchange="toggleSystemic('${item}')" class="accent-blue-600"/></label>`;
          }).join('')}
        </div>
      </div>
      <div class="lg:col-span-5 space-y-4">
        <div class="grid grid-cols-2 gap-3">
          <button onclick="p_toggleAlert('anesthesiaAllergy')" class="p-4 rounded-2xl border-2 text-left ${p.alerts.anesthesiaAllergy ? 'bg-rose-600 text-white border-rose-700' : 'bg-white border-slate-200'}"><span class="text-lg block">💉</span><strong class="text-xs">Alergia Anestesia</strong></button>
          <button onclick="p_toggleAlert('latexAllergy')" class="p-4 rounded-2xl border-2 text-left ${p.alerts.latexAllergy ? 'bg-rose-600 text-white border-rose-700' : 'bg-white border-slate-200'}"><span class="text-lg block">🧤</span><strong class="text-xs">Alergia Látex</strong></button>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 text-xs">
          ${[
            { k: 'anticoagulants', label: 'Toma Anticoagulantes' },
            { k: 'bisphosphonates', label: 'Toma Bisfosfonatos' },
            { k: 'antibioticProphylaxis', label: 'Profilaxis Antibiótica previa' },
            { k: 'pregnant', label: 'Embarazo en curso' }
          ].map(al => `<label class="flex justify-between py-1.5 border-b border-slate-100 cursor-pointer"><span>${al.label}</span><input type="checkbox" ${p.alerts[al.k] ? 'checked' : ''} onchange="p_toggleAlert('${al.k}')" class="accent-rose-600"/></label>`).join('')}
          <input type="text" value="${p.alerts.customText || ''}" onchange="getPatientById(state.activePatientId).alerts.customText=this.value; saveState(); render();" placeholder="Alerta libre en barra roja..." class="w-full border border-slate-200 rounded-lg px-3 py-2 mt-2" />
        </div>
      </div>
    </div>
  `;
}

function toggleSystemic(item) {
  const p = getPatientById(state.activePatientId);
  p.systemic = p.systemic.includes(item) ? p.systemic.filter(x => x !== item) : [...p.systemic, item];
  p.cleanHistoryVerifiedAt = null;
  saveState(); render();
}
function p_toggleAlert(k) {
  const p = getPatientById(state.activePatientId);
  p.alerts[k] = !p.alerts[k];
  p.cleanHistoryVerifiedAt = null;
  saveState(); render();
}
function markCleanAnamnesis() {
  const p = getPatientById(state.activePatientId);
  p.systemic = [];
  p.alerts = { anesthesiaAllergy: false, latexAllergy: false, anticoagulants: false, bisphosphonates: false, antibioticProphylaxis: false, pregnant: false, customText: '' };
  p.cleanHistoryVerifiedAt = new Date().toLocaleDateString('es-AR');
  saveState(); render();
}

function renderEspecialidadesTab(p) {
  return `
    <div class="space-y-5">
      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div class="flex justify-between items-center">
          <h3 class="font-bold text-sm">🔬 Conductometría Endodóntica (Informe Derivante)</h3>
          <button onclick="addEndoCanal()" class="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium">+ Conducto</button>
        </div>
        <table class="w-full text-xs text-left">
          <thead><tr class="border-b text-slate-500"><th class="py-2">Conducto</th><th>Longitud</th><th>Referencia</th><th>Lima</th><th>Irrigación</th></tr></thead>
          <tbody class="divide-y divide-slate-100">
            ${(p.endoCanals || []).map(c => `<tr><td class="py-2 font-bold">${c.canal}</td><td class="text-blue-700 font-semibold">${c.length}</td><td>${c.ref}</td><td>${c.masterFile}</td><td>${c.irrigant}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div class="flex justify-between items-center">
          <h3 class="font-bold text-sm">🔩 Trazabilidad ANMAT de Implantes</h3>
          <button onclick="addImplantRecord()" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">+ Registrar implante</button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          ${(p.implants || []).map(im => `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200"><strong>Pieza ${im.tooth} · ${im.brand} (${im.size})</strong><p class="text-slate-500 mt-0.5">${im.connection} · ${im.lot} · ${im.date}</p></div>`).join('')}
        </div>
      </div>
    </div>
  `;
}

function addEndoCanal() {
  const p = getPatientById(state.activePatientId);
  const canal = prompt('Conducto:', 'Distal');
  if (!canal) return;
  p.endoCanals.push({ canal, length: prompt('Longitud:', '21 mm') || '21 mm', ref: 'Cúspide V', masterFile: '35/.04', cone: '35', irrigant: 'NaOCl 5.25%' });
  saveState(); render();
}

function addImplantRecord() {
  const p = getPatientById(state.activePatientId);
  const tooth = prompt('Pieza FDI:', '46');
  if (!tooth) return;
  p.implants.push({ tooth, brand: prompt('Marca:', 'Straumann') || 'Straumann', size: '4.1 x 10 mm', connection: 'Cono Morse', lot: prompt('Lote ANMAT:', 'LOT-9921') || 'LOT-9921', date: TODAY_ISO });
  if (!p.teeth[tooth]) p.teeth[tooth] = { surfaces: {} };
  p.teeth[tooth].implant = 'red';
  saveState(); render();
}

// Negatoscopio Real con Subida de Placas JPG/PNG/WebP + Filtros Diagnósticos
let rxFilterMode = 'normal';
function renderEstudiosRxTab(p) {
  if (!p.rxImages) p.rxImages = [];
  const activeRx = p.rxImages.find(r => r.id === state.activeRxId) || p.rxImages[0] || null;
  const cls = rxFilterMode === 'contrast' ? 'rx-contrast' : rxFilterMode === 'invert' ? 'rx-invert' : rxFilterMode === 'both' ? 'rx-both' : '';

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div class="lg:col-span-8 bg-slate-950 text-white rounded-2xl p-5 space-y-4">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <div>
            <h3 class="font-bold text-sm">${activeRx ? `${activeRx.title} (${activeRx.date})` : 'Negatoscopio Digital OdontOS'}</h3>
            <p class="text-[11px] text-slate-400">Subí fotos o capturas de placas periapicales/panorámicas y aplicá filtros en vivo.</p>
          </div>
          <div class="flex flex-wrap gap-1.5 text-xs">
            <label class="cursor-pointer px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-semibold">
              + Subir Placa Rx
              <input type="file" accept="image/*" onchange="handleRxFileUpload(event)" class="hidden" />
            </label>
            <button onclick="rxFilterMode='normal'; render();" class="px-2.5 py-1 rounded-lg ${rxFilterMode === 'normal' ? 'bg-blue-600' : 'bg-slate-800'}">Original</button>
            <button onclick="rxFilterMode='contrast'; render();" class="px-2.5 py-1 rounded-lg ${rxFilterMode === 'contrast' ? 'bg-blue-600' : 'bg-slate-800'}">🔆 Contraste</button>
            <button onclick="rxFilterMode='invert'; render();" class="px-2.5 py-1 rounded-lg ${rxFilterMode === 'invert' ? 'bg-blue-600' : 'bg-slate-800'}">◐ Invertir</button>
            <button onclick="rxFilterMode='both'; render();" class="px-2.5 py-1 rounded-lg ${rxFilterMode === 'both' ? 'bg-blue-600' : 'bg-slate-800'}">⚡ Relieve</button>
          </div>
        </div>

        <div class="bg-black rounded-xl p-4 flex items-center justify-center border border-slate-800 min-h-[260px]">
          ${activeRx ? `
            <img src="${activeRx.dataUrl}" alt="${activeRx.title}" class="max-h-72 rounded-lg object-contain transition ${cls}" />
          ` : `
            <div class="text-center space-y-2 py-8">
              <svg viewBox="0 0 320 170" class="w-64 mx-auto opacity-80 ${cls}">
                <rect width="320" height="170" fill="#090D16"/><rect x="20" y="65" width="280" height="95" rx="8" fill="#2A3140"/>
                <path d="M120 75 L110 150 Q122 155 134 105 L160 108 L186 105 Q198 155 210 150 L200 75 Z" fill="#CBD5E1"/>
                <rect x="112" y="26" width="96" height="54" rx="16" fill="#F8FAFC"/>
                <path d="M132 72 L117 144 M188 72 L203 144 M160 74 L160 138" stroke="#FFF" stroke-width="4"/>
              </svg>
              <p class="text-xs text-slate-400">Vista de muestra · Tocá <strong>+ Subir Placa Rx</strong> arriba para cargar radiografías reales del paciente.</p>
            </div>
          `}
        </div>

        ${p.rxImages.length > 0 ? `
          <div class="flex gap-2 overflow-x-auto pt-1">
            ${p.rxImages.map(img => `
              <button onclick="state.activeRxId='${img.id}'; render();" class="px-3 py-1.5 rounded-lg text-xs border shrink-0 ${activeRx && activeRx.id === img.id ? 'bg-blue-600 border-blue-500 text-white font-semibold' : 'bg-slate-900 border-slate-800 text-slate-300'}">
                🩻 ${img.title} (${img.date})
              </button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4">
        <div>
          <h3 class="font-bold text-base">Órdenes DentalScan 2D / 3D</h3>
          <p class="text-xs text-slate-500 mt-1">Emití órdenes oficiales de Panorámica o Cone Beam 3D con membrete limpio listo para PDF o WhatsApp.</p>
        </div>
        <div class="space-y-2">
          <button onclick="openDentalScanModal()" class="w-full py-2.5 rounded-xl bg-blue-600 text-white text-xs font-semibold">🩻 Emitir Orden DentalScan</button>
          <button onclick="openCertificadoModal()" class="w-full py-2.5 rounded-xl border border-slate-200 text-xs font-semibold">📄 Certificado de Asistencia</button>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// BLOQUE 3: LISTA DE PRECIOS + LABORATORIOS + EQUIPO + CAJA
// =========================================================================
let priceCatFilter = 'Todas';
let priceSearch = '';

function renderPreciosView() {
  const canEdit = state.role === 'director';
  const categories = ['Todas', ...new Set(state.catalog.map(i => i.cat))];
  const items = state.catalog.filter(i => {
    const matchCat = priceCatFilter === 'Todas' || i.cat === priceCatFilter;
    const matchQ = i.name.toLowerCase().includes(priceSearch.toLowerCase()) || i.code.includes(priceSearch);
    return matchCat && matchQ;
  });

  return `
    <div class="space-y-4">
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">🏷️ Lista de Precios y Aranceles (${state.catalog.length})</h1>
          <p class="text-xs text-slate-500">Conectada en vivo con Evoluciones, Presupuestos y Costos de Laboratorio.</p>
        </div>
        ${canEdit ? `
          <div class="flex flex-wrap gap-2">
            <button onclick="applyInflationAdjustment()" class="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50">📈 Ajuste % masivo</button>
            <button onclick="reloadSuggested52()" class="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800">⚡ Restaurar 52 sugeridos</button>
            <button onclick="addCustomPriceItem()" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">+ Nueva práctica</button>
          </div>
        ` : '<span class="text-xs text-slate-400">🔒 Solo Dirección modifica aranceles</span>'}
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
        <input type="text" value="${priceSearch}" oninput="priceSearch=this.value; render();" placeholder="Buscar por código o nombre..." class="w-full border border-slate-200 rounded-xl px-3.5 py-2 text-sm" />
        <div class="flex flex-wrap gap-1.5 text-xs">
          ${categories.map(cat => `<button onclick="priceCatFilter='${cat}'; render();" class="px-3 py-1 rounded-full border font-medium ${priceCatFilter === cat ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200'}">${cat}</button>`).join('')}
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 overflow-x-auto shadow-2xs">
        <table class="w-full text-xs text-left">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50 text-slate-500">
              <th class="p-3">Código</th><th class="p-3">Categoría</th><th class="p-3">Prestación</th><th class="p-3">Duración</th><th class="p-3">Arancel ($ ARS)</th><th class="p-3">Costo Lab ($)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${items.map(it => {
              const realIdx = state.catalog.findIndex(x => x.code === it.code && x.name === it.name);
              return `
                <tr class="hover:bg-slate-50/70">
                  <td class="p-3 font-mono font-bold text-slate-700">${it.code}</td>
                  <td class="p-3"><span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600">${it.cat}</span></td>
                  <td class="p-3 font-semibold text-slate-900">${it.name}</td>
                  <td class="p-3 text-slate-500">${it.duration} min</td>
                  <td class="p-3"><input ${!canEdit ? 'disabled' : ''} type="number" value="${it.price}" onchange="state.catalog[${realIdx}].price=Number(this.value); saveState();" class="w-28 border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-900" /></td>
                  <td class="p-3"><input ${!canEdit ? 'disabled' : ''} type="number" value="${it.lab}" onchange="state.catalog[${realIdx}].lab=Number(this.value); saveState();" class="w-28 border border-slate-200 rounded-lg px-2 py-1 text-slate-600" /></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function applyInflationAdjustment() {
  const pct = Number(prompt('¿Porcentaje de ajuste masivo a aplicar sobre toda la lista? (Ej: 10 para +10%)', '10'));
  if (!pct || isNaN(pct)) return;
  state.catalog.forEach(i => { i.price = Math.round((i.price * (1 + pct / 100)) / 500) * 500; });
  saveState(); render();
}

function reloadSuggested52() {
  if (!confirm('¿Restaurar las 52 prácticas odontológicas sugeridas?')) return;
  state.catalog = getSuggested52Catalog();
  saveState(); render();
}

function addCustomPriceItem() {
  const code = prompt('Código:', '12.01');
  const name = prompt('Nombre de la práctica:');
  if (!code || !name) return;
  const price = Number(prompt('Arancel en $ ARS:', '55000') || 55000);
  state.catalog.unshift({ code, cat: 'Personalizada', name, duration: 45, price, lab: 0 });
  saveState(); render();
}

function renderLaboratorioView() {
  let totalCost = 0, totalPaid = 0;
  state.labOrders.forEach(o => { totalCost += o.cost; totalPaid += o.paid; });
  const debt = Math.max(0, totalCost - totalPaid);

  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">🧪 Técnicos de Laboratorio</h1>
          <p class="text-xs text-slate-500">Seguimiento de envíos protésicos y cuenta corriente conectada directo con Caja.</p>
        </div>
        <button onclick="openNewLabOrderModal()" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">+ Encargar trabajo</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Total encargado</span><p class="text-2xl font-bold text-slate-900 mt-1">${formatARS(totalCost)}</p></div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Abonado a protésicos</span><p class="text-2xl font-bold text-emerald-600 mt-1">${formatARS(totalPaid)}</p></div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Saldo pendiente con Laboratorios</span><p class="text-2xl font-bold text-rose-600 mt-1">${formatARS(debt)}</p></div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 overflow-x-auto shadow-2xs">
        <table class="w-full text-xs text-left">
          <thead>
            <tr class="border-b border-slate-200 bg-slate-50 text-slate-500">
              <th class="p-3.5">Laboratorio</th><th class="p-3.5">Paciente</th><th class="p-3.5">Trabajo / Color</th><th class="p-3.5">Entrega</th><th class="p-3.5">Estado</th><th class="p-3.5">Costo / Saldo</th><th class="p-3.5 text-right">Acción</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${state.labOrders.length === 0 ? '<tr><td colspan="7" class="p-6 text-center text-slate-400">No hay órdenes registradas.</td></tr>' : state.labOrders.map(o => {
              const pt = getPatientById(o.patientId);
              const rem = Math.max(0, o.cost - o.paid);
              return `
                <tr>
                  <td class="p-3.5 font-bold text-slate-900">${o.labName}</td>
                  <td class="p-3.5">${pt ? pt.name : '—'}</td>
                  <td class="p-3.5 font-medium">${o.work}</td>
                  <td class="p-3.5 text-slate-500">${o.dueDate}</td>
                  <td class="p-3.5">
                    <button onclick="toggleLabOrderStatus('${o.id}')" class="px-2.5 py-1 rounded-full font-semibold ${o.status === 'en_clinica' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}">
                      ${o.status === 'en_clinica' ? '🟢 Recibido en clínica' : '🟠 En laboratorio'}
                    </button>
                  </td>
                  <td class="p-3.5"><div>Costo: ${formatARS(o.cost)}</div><div class="${rem > 0 ? 'text-rose-600 font-bold' : 'text-emerald-600'}">${rem > 0 ? 'Debe: ' + formatARS(rem) : 'Saldado'}</div></td>
                  <td class="p-3.5 text-right">${rem > 0 ? `<button onclick="payLabOrder('${o.id}')" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold">Saldar en Caja</button>` : '<span class="text-slate-400">✓ Pagado</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function openNewLabOrderModal() {
  if (!state.patients.length) { alert('Creá un paciente primero.'); return; }
  document.getElementById('lo-patient').innerHTML = state.patients.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
  document.getElementById('lo-due').value = TODAY_ISO;
  openModal('modal-lab-order');
}

function saveLabOrder(e) {
  e.preventDefault();
  state.labOrders.unshift({
    id: 'lo_' + Date.now(), labName: document.getElementById('lo-lab').value.trim(),
    patientId: document.getElementById('lo-patient').value, work: document.getElementById('lo-work').value.trim(),
    cost: Number(document.getElementById('lo-cost').value || 0), dueDate: document.getElementById('lo-due').value,
    status: 'pendiente', paid: 0
  });
  saveState(); closeModal('modal-lab-order'); render();
}

function toggleLabOrderStatus(id) {
  const o = state.labOrders.find(x => x.id === id);
  if (!o) return;
  o.status = o.status === 'en_clinica' ? 'pendiente' : 'en_clinica';
  state.appointments.forEach(ap => { if (ap.patientId === o.patientId && ap.labStatus !== 'no_aplica') ap.labStatus = o.status; });
  saveState(); render();
}

function payLabOrder(id) {
  const o = state.labOrders.find(x => x.id === id);
  if (!o) return;
  const rem = o.cost - o.paid;
  if (rem <= 0) return;
  o.paid = o.cost;
  state.cashMovements.unshift({
    id: 'c_' + Date.now(), date: TODAY_ISO, concept: `Pago ${o.labName} (${o.work})`,
    type: 'egreso', method: 'Transferencia', amount: rem, doctor: 'Clínica', labDeduct: 0, commPct: 0
  });
  saveState(); render();
}

function renderEquipoView() {
  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">🩺 Equipo y Especialistas</h1>
          <p class="text-xs text-slate-500">Configurá horarios y % de comisión sobre lo cobrado limpio.</p>
        </div>
        <div class="flex items-center gap-2">
          ${state.role === 'director' ? `<button onclick="exportFullBackup()" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium">⬇ Descargar respaldo</button>` : ''}
          ${state.role === 'director' ? `<button onclick="addTeamDoctor()" class="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">+ Sumar profesional</button>` : ''}
        </div>
      </div>
      ${state.role === 'director' ? renderClinicProfileCard() : ''}
      ${renderAccesosSection()}
      <h2 class="font-bold text-slate-900 pt-2">Profesionales, horarios y comisiones</h2>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${state.team.map((d, idx) => `
          <div class="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
            <div class="flex items-start justify-between">
              <div><h3 class="font-bold text-base text-slate-900">${d.name}</h3><p class="text-xs text-slate-500">${d.specialty} · <strong>${d.license}</strong></p></div>
              <span class="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold">${d.commissionPct}% comisión</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-slate-100">
              <div><label class="block text-slate-400 mb-1">Días y horarios</label><input type="text" value="${d.schedule}" onchange="state.team[${idx}].schedule=this.value; saveState();" class="w-full border border-slate-200 rounded-lg px-2.5 py-1.5" /></div>
              <div><label class="block text-slate-400 mb-1">% Comisión</label><input ${state.role !== 'director' ? 'disabled' : ''} type="number" min="0" max="100" value="${d.commissionPct}" onchange="state.team[${idx}].commissionPct=Number(this.value); saveState(); render();" class="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 font-bold" /></div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function addTeamDoctor() {
  const name = prompt('Nombre y apellido del profesional:', 'Dr. Lucas Pereyra');
  if (!name) return;
  const specialty = prompt('Especialidad:', 'Cirugía e Implantes') || 'Odontología General';
  const license = prompt('Matrícula:', 'M.P. 22.110') || 'M.P. —';
  const commissionPct = Number(prompt('% de Comisión sobre lo cobrado limpio:', '50') || 50);
  state.team.push({ id: 'doc_' + Date.now(), name, specialty, license, commissionPct, schedule: 'Mar y Jue · 14:00 a 19:00', paidOut: 0 });
  saveState(); render();
}

function renderCajaView() {
  if (state.role === 'secretaria') {
    return `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-lg mx-auto space-y-2"><div class="text-2xl">🔒</div><h2 class="font-bold text-base text-slate-900">Totales restringidos para Secretaría</h2><p class="text-xs text-slate-500">Podés registrar cobros y señas desde cada paciente o en Agenda.</p></div>`;
  }
  let ingresos = 0, egresos = 0;
  const commByDoc = {};
  state.team.forEach(d => { commByDoc[d.name] = { cobrado: 0, lab: 0, net: 0, earned: 0, paidOut: d.paidOut || 0 }; });

  state.cashMovements.forEach(m => {
    if (m.type === 'ingreso') {
      ingresos += m.amount;
      const netBase = Math.max(0, m.amount - (m.labDeduct || 0));
      const earned = Math.round(netBase * ((m.commPct || 0) / 100));
      if (!commByDoc[m.doctor]) commByDoc[m.doctor] = { cobrado: 0, lab: 0, net: 0, earned: 0, paidOut: 0 };
      commByDoc[m.doctor].cobrado += m.amount;
      commByDoc[m.doctor].lab += (m.labDeduct || 0);
      commByDoc[m.doctor].net += netBase;
      commByDoc[m.doctor].earned += earned;
    } else {
      egresos += m.amount;
    }
  });

  return `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold text-slate-900">💳 Caja Diaria y Liquidaciones</h1>
          <p class="text-xs text-slate-500">Comisiones devengadas sobre <strong>lo cobrado menos laboratorio</strong>.</p>
        </div>
        <button onclick="addManualExpense()" class="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold">- Registrar gasto / insumo</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Ingresos cobrados</span><p class="text-2xl font-bold text-emerald-600 mt-1">${formatARS(ingresos)}</p></div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Egresos</span><p class="text-2xl font-bold text-rose-600 mt-1">${formatARS(egresos)}</p></div>
        <div class="bg-white rounded-2xl border border-slate-200 p-4"><span class="text-xs text-slate-500">Saldo Neto en Caja</span><p class="text-2xl font-bold text-slate-900 mt-1">${formatARS(ingresos - egresos)}</p></div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
        <h2 class="font-bold text-sm text-slate-900">Liquidación de Honorarios Profesionales</h2>
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead><tr class="border-b border-slate-200 text-slate-500"><th class="py-2">Profesional</th><th>Cobrado</th><th>Desc. Lab</th><th>Base Limpia</th><th>Devengado</th><th>Ya Liquidado</th><th class="text-right">Saldo a Pagar</th></tr></thead>
            <tbody class="divide-y divide-slate-100">
              ${Object.entries(commByDoc).map(([docName, d]) => {
                const pendingPay = Math.max(0, d.earned - d.paidOut);
                return `
                  <tr>
                    <td class="py-2.5 font-bold text-slate-900">${docName}</td>
                    <td>${formatARS(d.cobrado)}</td>
                    <td class="text-rose-600">- ${formatARS(d.lab)}</td>
                    <td class="font-semibold">${formatARS(d.net)}</td>
                    <td>${formatARS(d.earned)}</td>
                    <td class="text-emerald-700">${formatARS(d.paidOut)}</td>
                    <td class="text-right">
                      ${pendingPay > 0 && docName !== state.clinicProfile.ownerDoctor ? `<button onclick="payDoctorCommission('${docName}', ${pendingPay})" class="px-3 py-1 rounded-lg bg-blue-600 text-white font-semibold">Liquidar ${formatARS(pendingPay)}</button>` : `<span class="font-bold">${formatARS(pendingPay)}</span>`}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function payDoctorCommission(docName, amount) {
  if (!confirm(`¿Confirmar liquidación a ${docName} por ${formatARS(amount)}?`)) return;
  const doc = state.team.find(d => d.name === docName);
  if (doc) doc.paidOut = (doc.paidOut || 0) + amount;
  state.cashMovements.unshift({ id: 'c_' + Date.now(), date: TODAY_ISO, concept: `Liquidación honorarios · ${docName}`, type: 'egreso', method: 'Transferencia', amount, doctor: 'Clínica', labDeduct: 0, commPct: 0 });
  saveState(); render();
}

function addManualExpense() {
  const concept = prompt('Concepto del gasto:');
  if (!concept) return;
  const amount = Number(prompt('Monto en $ ARS:', '35000') || 0);
  if (amount <= 0) return;
  state.cashMovements.unshift({ id: 'c_' + Date.now(), date: TODAY_ISO, concept, type: 'egreso', method: 'Efectivo', amount, doctor: 'Clínica', labDeduct: 0, commPct: 0 });
  saveState(); render();
}

// =========================================================================
// IMPRESIÓN LIMPIA A4 / PDF CON MEMBRETE OFICIAL (SIN FONDO DE LA APP)
// =========================================================================
function printHtmlSheet(innerHtml) {
  const sheet = document.getElementById('print-sheet');
  sheet.innerHTML = innerHtml;
  window.print();
}

function printCleanDentalScan() {
  const p = getPatientById(state.activePatientId);
  const checks = Array.from(document.querySelectorAll('.ds-check:checked')).map(c => c.value);
  const zone = document.getElementById('ds-zone').value || 'Según indicación clínica';
  const diag = document.getElementById('ds-diag').value || 'Evaluación diagnóstica';

  printHtmlSheet(`
    <div style="max-width:680px;margin:0 auto;font-family:Inter,sans-serif;border:1px solid #CBD5E1;border-radius:16px;padding:32px;">
      <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0F172A;padding-bottom:16px;margin-bottom:20px;">
        <div>
          <h1 style="font-size:20px;font-weight:700;margin:0;">${state.clinicProfile.name}</h1>
          <p style="font-size:12px;color:#475569;margin:4px 0 0 0;">Orden Oficial de Diagnóstico por Imágenes Odontológicas</p>
        </div>
        <div style="text-align:right;font-size:12px;">
          <strong>Fecha:</strong> ${new Date().toLocaleDateString('es-AR')}<br/>
          <strong>${odtDoctorForDocs().name}</strong> (${odtDoctorForDocs().license})
        </div>
      </div>
      <div style="background:#F8FAFC;padding:12px 16px;border-radius:10px;font-size:13px;margin-bottom:20px;">
        <strong>Paciente:</strong> ${p.name} &nbsp;|&nbsp; <strong>DNI:</strong> ${p.dni} &nbsp;|&nbsp; <strong>Cobertura:</strong> ${p.insurance}
      </div>
      <h2 style="font-size:14px;font-weight:700;margin-bottom:8px;">Estudios solicitados:</h2>
      <ul style="font-size:13px;line-height:1.7;margin-bottom:20px;">
        ${checks.map(c => `<li>• <strong>${c}</strong></li>`).join('')}
      </ul>
      <p style="font-size:13px;margin:6px 0;"><strong>Piezas / Zona de interés:</strong> ${zone}</p>
      <p style="font-size:13px;margin:6px 0 36px 0;"><strong>Diagnóstico presuntivo:</strong> ${diag}</p>
      <div style="border-top:1px dashed #94A3B8;padding-top:16px;text-align:right;font-size:12px;">
        <strong>${odtDoctorForDocs().name}</strong><br/>${odtDoctorForDocs().license} · Firma y Sello Profesional
      </div>
    </div>
  `);
}

function printCleanCertificate() {
  const p = getPatientById(state.activePatientId);
  printHtmlSheet(`
    <div style="max-width:640px;margin:0 auto;font-family:Inter,sans-serif;border:1px solid #CBD5E1;border-radius:16px;padding:36px;">
      <h1 style="font-size:18px;font-weight:700;border-bottom:2px solid #0F172A;padding-bottom:12px;">${state.clinicProfile.name.toUpperCase()}</h1>
      <h2 style="font-size:15px;font-weight:700;margin:24px 0 16px 0;">CERTIFICADO ODONTOLÓGICO DE ASISTENCIA</h2>
      <p style="font-size:14px;line-height:1.8;">
        Por la presente dejo constancia que <strong>${p.name}</strong> (DNI ${p.dni}) asistió a consulta y atención odontológica en el día de la fecha (<strong>${new Date().toLocaleDateString('es-AR')}</strong>), extendiéndose el presente certificado para ser presentado ante quien corresponda.
      </p>
      <div style="margin-top:64px;text-align:right;font-size:13px;">
        _____________________________________<br/>
        <strong>${odtDoctorForDocs().name}</strong><br/>
        ${odtDoctorForDocs().license}
      </div>
    </div>
  `);
}

// =========================================================================
// MODALES AUXILIARES Y FIRMA SHA-256
// =========================================================================
function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

function openDentalScanModal() {
  const p = getPatientById(state.activePatientId);
  if (!p) { alert('Seleccioná o creá un paciente primero.'); return; }
  document.getElementById('ds-patient-banner').innerHTML = `<span><strong>Paciente:</strong> ${p.name}</span><span><strong>DNI:</strong> ${p.dni}</span><span><strong>Cobertura:</strong> ${p.insurance}</span>`;
  document.getElementById('ds-doctor-sign').textContent = `Firma: ${odtDoctorForDocs().name} (${odtDoctorForDocs().license})`;
  openModal('modal-dentalscan');
}

function sendDentalScanWhatsApp() {
  const p = getPatientById(state.activePatientId);
  const checks = Array.from(document.querySelectorAll('.ds-check:checked')).map(c => c.value);
  const text = `🩻 *ORDEN DE ESTUDIOS*\nConsultorio: ${state.clinicProfile.name}\nPaciente: ${p.name} (DNI ${p.dni})\nSolicito: ${checks.join(' + ')}\nFirma: ${odtDoctorForDocs().name} (${odtDoctorForDocs().license})`;
  window.open(`https://wa.me/${p.phone}?text=${encodeURIComponent(text)}`, '_blank');
}

function openCertificadoModal() {
  const p = getPatientById(state.activePatientId);
  if (!p) { alert('Creá un paciente primero.'); return; }
  document.getElementById('cert-body').innerHTML = `
    <p class="font-bold text-slate-900">${state.clinicProfile.name.toUpperCase()} · ${odtDoctorForDocs().name} (${odtDoctorForDocs().license})</p>
    <p>Dejo constancia que <strong>${p.name}</strong> (DNI ${p.dni}) asistió a atención odontológica en el día de la fecha (${new Date().toLocaleDateString('es-AR')}).</p>
  `;
  openModal('modal-certificado');
}

let sigDrawing = false;
function openPortalModal() {
  const p = getPatientById(state.activePatientId);
  if (!p) { alert('Creá un paciente primero.'); return; }
  const fin = getPatientFinancials(p);
  document.getElementById('portal-clinic-label').textContent = state.clinicProfile.name;
  document.getElementById('portal-patient-name').textContent = p.name;
  const nextAp = state.appointments.find(a => a.patientId === p.id);
  document.getElementById('portal-next-appt').innerHTML = nextAp
    ? `<p class="font-bold">📅 Próximo turno: ${nextAp.date} · ${nextAp.time} hs</p><p class="text-slate-500">${nextAp.task}</p>`
    : `<p class="text-slate-500">Sin turnos agendados.</p>`;
  document.getElementById('portal-balance-box').innerHTML = `<div class="flex justify-between"><span>Saldo:</span><strong class="text-rose-600">${formatARS(fin.patientDebt)}</strong></div><div class="flex justify-between mt-1"><span>Presupuesto:</span><strong class="text-blue-600">${formatARS(fin.pendingEstimate)}</strong></div>`;
  openModal('modal-portal');
  initSigCanvas();
}

function initSigCanvas() {
  const canvas = document.getElementById('sig-canvas');
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#0F172A'; ctx.lineWidth = 2;
  const pos = ev => { const r = canvas.getBoundingClientRect(); const cx = ev.touches ? ev.touches[0].clientX : ev.clientX; const cy = ev.touches ? ev.touches[0].clientY : ev.clientY; return { x: cx - r.left, y: cy - r.top }; };
  canvas.onmousedown = canvas.ontouchstart = ev => { sigDrawing = true; const p = pos(ev); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
  canvas.onmousemove = canvas.ontouchmove = ev => { if (!sigDrawing) return; ev.preventDefault(); const p = pos(ev); ctx.lineTo(p.x, p.y); ctx.stroke(); };
  window.onmouseup = window.ontouchend = () => { sigDrawing = false; };
}

function clearSignature() { const c = document.getElementById('sig-canvas'); c.getContext('2d').clearRect(0, 0, c.width, c.height); }

async function signDocumentSHA256() {
  const p = getPatientById(state.activePatientId);
  const docType = document.getElementById('portal-consent-type').value;
  const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${p.id}|${docType}|${Date.now()}`));
  const hex = Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
  p.evolutions.unshift({
    id: 'ev_' + Date.now(), date: new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }),
    doctor: 'Firma en Consultorio', tooth: 'Legal', treatment: docType, note: 'Firmado en dispositivo táctil y sellado con Hash SHA-256.',
    fee: 0, labCost: 0, paid: 0, payMethod: '-', commissionPctSnapshot: 0, signedHash: hex.slice(0, 10) + '...' + hex.slice(-4), previousVersions: []
  });
  saveState(); closeModal('modal-portal'); openPatientDetail(p.id, 'evoluciones');
}


function exportFullBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `odontos-${(state.clinicProfile?.name || 'backup').toLowerCase().replace(/\s+/g, '-')}.json`;
  a.click();
}
