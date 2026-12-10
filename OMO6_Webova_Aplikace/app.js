/* ===================================================================
   ElectroWorld – Reklamační portál, prototyp v2
   Změny dle testování Ú5:
   P1 – neúplné podklady → PENDING_DOCUMENTS
   P2 – převzetí výrobku + servisní posudek
   P3 – mock DB objednávek + rezervace skladu
   P4 – odůvodnění rozhodnutí + schválení vedoucím
   P5 – potvrzení dokončení před uzavřením
   + přepínání rolí, historie s rolí, refundace s accept/decline
   =================================================================== */

   const STORAGE_KEY = 'electroworld_complaints_v2';
   const STOCK_KEY = 'electroworld_stock_v2';
   
   const ORDERS_DB_INIT = {
     'OBJ-102':       { product: 'Notebook Lenovo ThinkPad E15', stock: 3 },
     'EW-2024-00123': { product: 'iPhone 15 Pro 256GB',          stock: 2 },
     'EW-2024-00124': { product: 'Samsung TV 55" QLED',          stock: 0 },
     'EW-2024-00125': { product: 'Slušátka Sony WH-1000XM5',     stock: 1 }
   };
   
   let state = {
     complaints: loadJSON(STORAGE_KEY, []),
     orders: loadJSON(STOCK_KEY, JSON.parse(JSON.stringify(ORDERS_DB_INIT))),
     currentComplaintId: null,
     currentRole: 'PRACOVNÍK'  // výchozí pro testování; přepínatelné
   };
   
   /* ---------- persistence ---------- */
   function loadJSON(key, fallback) {
     try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
     catch { return fallback; }
   }
   function saveAll() {
     localStorage.setItem(STORAGE_KEY, JSON.stringify(state.complaints));
     localStorage.setItem(STOCK_KEY, JSON.stringify(state.orders));
   }
   
   /* ---------- helpers ---------- */
   function generateId() {
     return 'REK-' + String(state.complaints.length + 1).padStart(4, '0');
   }
   function formatDate(iso) {
     return iso ? new Date(iso).toLocaleString('cs-CZ') : '';
   }
   function escapeHtml(v) {
     if (v == null) return '';
     return String(v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
   }
   function logHistory(c, status, note, role = state.currentRole) {
     c.history.push({ status, at: new Date().toISOString(), note, role });
   }
   
   const STATUS_LABELS = {
     PENDING_VERIFICATION: 'Čeká na ověření objednávky',
     PENDING_DOCUMENTS: 'Čeká na doplnění podkladů',
     RECEIVED: 'Přijato – čeká na předání výrobku',
     PRODUCT_RECEIVED: 'Výrobek převzat',
     DIAGNOSING: 'Probíhá diagnostika',
     DIAGNOSED: 'Diagnostika hotova – čeká na posouzení',
     ASSESSED_APPROVED: 'Reklamace uznána',
     REJECTED_PENDING: 'Zamítnuto (sporné) – čeká na vedoucího',
     REJECTED_FINAL: 'Zamítnuto',
     REPAIR_IN_PROGRESS: 'Probíhá oprava',
     REPLACEMENT_IN_PROGRESS: 'Probíhá výměna (rezervováno)',
     REFUND_PENDING_APPROVAL: 'Refundace – čeká na souhlas zákazníka',
     REFUND_IN_PROGRESS: 'Probíhá refundace',
     SOLUTION_COMPLETED: 'Plnění dokončeno – připraveno k uzavření',
     CLOSED: 'Uzavřeno'
   };
   function label(s) { return STATUS_LABELS[s] || s; }
   
   /* ---------- validace ---------- */
   function validateHard(data) {
     const e = {};
     if (!data.orderNumber?.trim()) e.orderNumber = 'Číslo objednávky je povinné.';
     if (!data.customerName?.trim() || data.customerName.trim().length < 3) e.customerName = 'Zadejte jméno a příjmení (min. 3 znaky).';
     if (!data.customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.customerEmail)) e.customerEmail = 'Zadejte platný e-mail.';
     return e;
   }
   function softIssues(c) {
     const issues = [];
     if (!c.defectDescription || c.defectDescription.trim().length < 20) issues.push('popis závady (min. 20 znaků)');
     if (!c.purchaseDoc) issues.push('doklad o koupi');
     if (!c.photo) issues.push('fotografie poškození');
     return issues;
   }
   
   /* ---------- sklad ---------- */
   function stockOf(orderNumber) {
     const o = state.orders[orderNumber];
     return o ? o.stock : null;
   }
   function reserveUnit(orderNumber) {
     if (state.orders[orderNumber] && state.orders[orderNumber].stock > 0) {
       state.orders[orderNumber].stock -= 1;
       return true;
     }
     return false;
   }
   
   /* ---------- views ---------- */
   function showView(name) {
     document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
     document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
     document.getElementById('view-' + name).classList.add('active');
     if (name === 'list') renderList();
   }
   
   function renderList() {
     const tbody = document.getElementById('complaint-tbody');
     if (!state.complaints.length) {
       tbody.innerHTML = '<tr><td colspan="6" class="empty">Zatím žádné reklamace.</td></tr>';
       return;
     }
     tbody.innerHTML = state.complaints.slice().reverse().map(c => `
       <tr>
         <td>${c.id}</td>
         <td>${escapeHtml(c.orderNumber)}</td>
         <td>${escapeHtml(c.customerName)}</td>
         <td><span class="status status-${c.status}">${label(c.status)}</span></td>
         <td>${formatDate(c.createdAt)}</td>
         <td><button onclick="openDetail('${c.id}')">Detail</button></td>
       </tr>`).join('');
   }
   
   function openDetail(id) {
     state.currentComplaintId = id;
     const c = state.complaints.find(x => x.id === id);
     if (!c) return;
     renderDetail(c);
     showView('detail');
   }

   function roleClass(role) {
    if (role === 'ZÁKAZNÍK')   return 'role-zakaznik';
    if (role === 'PRACOVNÍK')  return 'role-pracovnik';
    return 'role-system'; // SYSTÉM
  }
   
   /* ---------- detail ---------- */
   function renderDetail(c) {
     const isWorker = state.currentRole === 'PRACOVNÍK';
     const isCustomer = !isWorker;
     let html = `
       <h2>Reklamační spis ${c.id}</h2>
       <div class="info-grid">
         <div><strong>Objednávka:</strong> ${escapeHtml(c.orderNumber)} ${state.orders[c.orderNumber] ? '(' + escapeHtml(state.orders[c.orderNumber].product) + ')' : '(neznámá)'}</div>
         <div><strong>Zákazník:</strong> ${escapeHtml(c.customerName)}</div>
         <div><strong>E-mail:</strong> ${escapeHtml(c.customerEmail)}</div>
         <div><strong>Stav:</strong> <span class="status status-${c.status}">${label(c.status)}</span></div>
         <div><strong>Vytvořeno:</strong> ${formatDate(c.createdAt)}</div>
         <div><strong>Přílohy:</strong> ${escapeHtml(c.purchaseDoc || '—')} · ${escapeHtml(c.photo || '—')}</div>
       </div>`;
   
     if (c.defectDescription) {
       html += `<h3>Popis závady</h3><p>${escapeHtml(c.defectDescription)}</p>`;
     }
   
     // Servisní posudek – zobrazit, pokud existuje
     if (c.assessment?.diagnosisNote) {
       html += `<div class="assessment-box"><strong>Servisní posudek (technik, ${formatDate(c.assessment.diagnosedAt)}):</strong><br>${escapeHtml(c.assessment.diagnosisNote)}</div>`;
     }
   
     // Odůvodnění rozhodnutí
     if (c.assessment?.reason) {
       html += `<div class="assessment-box"><strong>Odůvodnění rozhodnutí:</strong><br>${escapeHtml(c.assessment.reason)}</div>`;
     }
   
     // Info o skladu
     const stock = stockOf(c.orderNumber);
     if (stock !== null) {
       html += `<div class="stock-info">Sklad: <strong>${stock} ks</strong> náhradního zboží „${escapeHtml(state.orders[c.orderNumber].product)}".</div>`;
     } else {
       html += `<div class="stock-info">Objednávka není v testovací databázi.</div>`;
     }
   
     // Historie
     html += `<h3>Průběh</h3><ul class="history">
       ${c.history.map(h => `<li><span class="role-badge ${roleClass(h.role)}">${h.role}</span><strong>${formatDate(h.at)}</strong> – ${label(h.status)}: ${escapeHtml(h.note)}</li>`).join('')}
     </ul>`;
   
     // ---------- AKCE podle stavu a role ----------
     html += '<div class="actions">';
   
     if (isCustomer && c.status === 'PENDING_DOCUMENTS') {
       html += `<button onclick="addMissingDocuments('${c.id}')">Doplnit dokumenty</button>`;
     }
     if (isCustomer && c.status === 'REFUND_PENDING_APPROVAL') {
       html += `<button onclick="customerRefundDecision('${c.id}', true)">Souhlasím s refundací</button>
                <button class="danger" onclick="customerRefundDecision('${c.id}', false)">Odmítám refundaci</button>`;
     }
   
     if (isWorker) {
       switch (c.status) {
         case 'PENDING_VERIFICATION':
           html += `<button onclick="verifyOrder('${c.id}', true)">Ověřit objednávku – platná</button>
                    <button class="danger" onclick="verifyOrder('${c.id}', false)">Ověřit objednávku – neplatná</button>`;
           break;
         case 'PENDING_DOCUMENTS':
           html += `<button onclick="addMissingDocuments('${c.id}')">Doplnit dokumenty (za zákazníka)</button>`;
           break;
         case 'RECEIVED':
           html += `<button onclick="receiveProduct('${c.id}')">Potvrdit převzetí výrobku</button>`;
           break;
         case 'PRODUCT_RECEIVED':
           html += `<button onclick="startDiagnosis('${c.id}')">Zahájit diagnostiku</button>`;
           break;
         case 'DIAGNOSING':
           html += `<label for="diag-note"><strong>Servisní posudek technika:</strong></label>
                    <textarea id="diag-note" class="reason-input" rows="3" placeholder="Např.: Vadná základní deska, potvrzeno proměřením."></textarea>
                    <button onclick="saveDiagnosis('${c.id}')">Uložit posudek</button>`;
           break;
         case 'DIAGNOSED':
           html += `<label><strong>Odůvodnění rozhodnutí:</strong></label>
                    <textarea id="decision-reason" class="reason-input" rows="2" placeholder="Např.: Vada uznána – výrobek v záruce, poškození není způsobeno uživatelem."></textarea>
                    <button onclick="decide('${c.id}', 'APPROVED', false)">Uznat reklamaci</button>
                    <button class="danger" onclick="decide('${c.id}', 'REJECTED', false)">Zamítnout – nesporné</button>
                    <button class="danger" onclick="decide('${c.id}', 'REJECTED', true)">Zamítnout – sporné (vedoucí)</button>`;
           break;
         case 'REJECTED_PENDING':
           html += `<p class="hint">Sporné zamítnutí – vyžaduje schválení vedoucím reklamací.</p>
                    <button onclick="approveRejection('${c.id}')">Schválit zamítnutí (vedoucí)</button>`;
           break;
         case 'ASSESSED_APPROVED': {
           const s = stockOf(c.orderNumber);
           const canReplace = s !== null && s > 0;
           html += `<button onclick="chooseSolution('${c.id}', 'REPAIR_IN_PROGRESS')">Oprava</button>
                    <button onclick="chooseSolution('${c.id}', 'REPLACEMENT_IN_PROGRESS')" ${canReplace ? '' : 'disabled'}>Výměna ${canReplace ? '(' + s + ' ks skladem)' : '(nedostupné)'}</button>
                    <button onclick="chooseSolution('${c.id}', 'REFUND_PENDING_APPROVAL')">Refundace</button>`;
           break;
         }
         case 'REPAIR_IN_PROGRESS':
         case 'REPLACEMENT_IN_PROGRESS':
         case 'REFUND_IN_PROGRESS':
           html += `<button onclick="confirmCompletion('${c.id}')">Potvrdit dokončení</button>`;
           break;
         case 'REJECTED_FINAL':
           html += `<button onclick="confirmReturn('${c.id}')">Potvrdit vrácení výrobku zákazníkovi</button>`;
           break;
         case 'SOLUTION_COMPLETED':
           html += `<button onclick="closeComplaint('${c.id}')">Uzavřít reklamaci a vygenerovat protokol</button>`;
           break;
       }
     }
     html += '</div>';
   
     // Blokace uzavření u CLOSED? ne.
     // Pokud je stav SOLUTION_COMPLETED a uživatel je zákazník, jen info.
     if (isCustomer && c.status === 'SOLUTION_COMPLETED') {
       html += `<p class="hint">Vaše reklamace je vyřízena. Protokol bude vygenerován pracovníkem.</p>`;
     }
   
     // Protokol
     if (c.status === 'CLOSED') html += renderProtocol(c);
   
     document.getElementById('detail-content').innerHTML = html;
   }
   
   /* ---------- akce ---------- */
   window.verifyOrder = function(id, valid) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     if (valid) {
       // po ověření: pokud chybí doklady → PENDING_DOCUMENTS, jinak RECEIVED
       const issues = softIssues(c);
       c.status = issues.length ? 'PENDING_DOCUMENTS' : 'RECEIVED';
       logHistory(c, c.status, valid ? 'Objednávka ověřena pracovníkem.' : '');
       if (issues.length) logHistory(c, c.status, 'Chybí: ' + issues.join(', ') + '.', 'SYSTÉM');
     } else {
       c.status = 'REJECTED_FINAL';
       c.assessment = { result: 'REJECTED', reason: 'Objednávka neexistuje v systému.', disputed: false, at: new Date().toISOString() };
       logHistory(c, 'REJECTED_FINAL', 'Objednávka neplatná – reklamace zamítnuta.');
     }
     saveAll(); renderDetail(c);
   };
   
   window.addMissingDocuments = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     const newDesc = prompt('Doplňte popis závady (min. 20 znaků):', c.defectDescription || '');
     if (newDesc !== null) c.defectDescription = newDesc;
     if (!c.purchaseDoc) {
       const doc = prompt('Název souboru s dokladem o koupi:', 'faktura.pdf');
       if (doc) c.purchaseDoc = doc;
     }
     if (!c.photo) {
       const ph = prompt('Název fotografie poškození:', 'poskozeni.jpg');
       if (ph) c.photo = ph;
     }
     const issues = softIssues(c);
     if (issues.length === 0) {
       c.status = 'RECEIVED';
       logHistory(c, 'RECEIVED', 'Podklady doplněny – reklamace kompletní.');
     } else {
       logHistory(c, 'PENDING_DOCUMENTS', 'Částečné doplnění. Stále chybí: ' + issues.join(', ') + '.');
     }
     saveAll(); renderDetail(c);
   };
   
   window.receiveProduct = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     c.status = 'PRODUCT_RECEIVED';
     logHistory(c, 'PRODUCT_RECEIVED', 'Pracovník potvrdil převzetí výrobku od zákazníka.');
     saveAll(); renderDetail(c);
   };
   
   window.startDiagnosis = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     c.status = 'DIAGNOSING';
     logHistory(c, 'DIAGNOSING', 'Diagnostika zahájena.');
     saveAll(); renderDetail(c);
   };
   
   window.saveDiagnosis = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     const note = document.getElementById('diag-note').value.trim();
     if (!note) { alert('Vyplňte servisní posudek.'); return; }
     c.assessment = { ...(c.assessment || {}), diagnosisNote: note, diagnosedAt: new Date().toISOString() };
     c.status = 'DIAGNOSED';
     logHistory(c, 'DIAGNOSED', 'Servisní posudek uložen technikem.');
     saveAll(); renderDetail(c);
   };
   
   window.decide = function(id, result, disputed) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     const reason = document.getElementById('decision-reason').value.trim();
     if (!reason) { alert('Vyplňte odůvodnění rozhodnutí.'); return; }
     const now = new Date().toISOString();
     c.assessment = { ...(c.assessment || {}), result, reason, disputed: !!disputed, decidedAt: now };
     if (result === 'APPROVED') {
       c.status = 'ASSESSED_APPROVED';
       logHistory(c, 'ASSESSED_APPROVED', 'Reklamace uznána. Odůvodnění: ' + reason);
     } else if (disputed) {
       c.status = 'REJECTED_PENDING';
       logHistory(c, 'REJECTED_PENDING', 'Zamítnuto (sporné) – odesláno ke schválení vedoucímu. Odůvodnění: ' + reason);
     } else {
       c.status = 'REJECTED_FINAL';
       logHistory(c, 'REJECTED_FINAL', 'Zamítnuto. Odůvodnění: ' + reason);
     }
     saveAll(); renderDetail(c);
   };
   
   window.approveRejection = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     c.status = 'REJECTED_FINAL';
     c.assessment.reviewedBy = 'Vedoucí reklamací';
     c.assessment.reviewedAt = new Date().toISOString();
     logHistory(c, 'REJECTED_FINAL', 'Vedoucí reklamací schválil zamítnutí.');
     saveAll(); renderDetail(c);
   };
   
   window.chooseSolution = function(id, newStatus) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     if (newStatus === 'REPLACEMENT_IN_PROGRESS') {
       if (!reserveUnit(c.orderNumber)) { alert('Nelze rezervovat náhradní kus – není skladem.'); return; }
       logHistory(c, 'REPLACEMENT_IN_PROGRESS', 'Zvolena výměna. Rezervován 1 ks náhradního zboží.');
     } else if (newStatus === 'REFUND_PENDING_APPROVAL') {
       logHistory(c, 'REFUND_PENDING_APPROVAL', 'Navržena refundace – čeká se na souhlas zákazníka.');
     } else {
       logHistory(c, newStatus, 'Zvoleno řešení: ' + (newStatus === 'REPAIR_IN_PROGRESS' ? 'oprava' : newStatus));
     }
     c.status = newStatus;
     c.solution = newStatus.replace('_IN_PROGRESS', '').replace('_PENDING_APPROVAL', '');
     saveAll(); renderDetail(c);
   };
   
   window.customerRefundDecision = function(id, accepted) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     if (accepted) {
       c.status = 'REFUND_IN_PROGRESS';
       logHistory(c, 'REFUND_IN_PROGRESS', 'Zákazník souhlasil s refundací.');
     } else {
       c.status = 'ASSESSED_APPROVED';
       logHistory(c, 'ASSESSED_APPROVED', 'Zákazník odmítl refundaci – nutno zvolit jiné řešení.');
     }
     saveAll(); renderDetail(c);
   };
   
   window.confirmCompletion = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     c.status = 'SOLUTION_COMPLETED';
     logHistory(c, 'SOLUTION_COMPLETED', 'Pracovník potvrdil dokončení plnění (oprava/výměna/refundace).');
     saveAll(); renderDetail(c);
   };
   
   window.confirmReturn = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     c.status = 'SOLUTION_COMPLETED';
     logHistory(c, 'SOLUTION_COMPLETED', 'Pracovník potvrdil vrácení výrobku zákazníkovi.');
     saveAll(); renderDetail(c);
   };
   
   window.closeComplaint = function(id) {
     const c = state.complaints.find(x => x.id === id); if (!c) return;
     if (c.status !== 'SOLUTION_COMPLETED') {
       alert('Reklamaci nelze uzavřít – nejprve je nutné potvrdit dokončení plnění (nebo vrácení výrobku u zamítnutí).');
       return;
     }
     c.status = 'CLOSED';
     c.closedAt = new Date().toISOString();
     logHistory(c, 'CLOSED', 'Reklamace uzavřena. Protokol vygenerován.');
     saveAll(); renderDetail(c);
   };
   
   /* ---------- protokol ---------- */
   function renderProtocol(c) {
     const decision = c.assessment?.result === 'APPROVED' ? 'UZNÁNO' : 'ZAMÍTNUTO';
     return `
       <h3>Reklamační protokol (automaticky vygenerováno)</h3>
       <div class="protocol">
         <div><strong>ID:</strong> ${c.id}</div>
         <div><strong>Objednávka:</strong> ${escapeHtml(c.orderNumber)}</div>
         <div><strong>Zákazník:</strong> ${escapeHtml(c.customerName)} (${escapeHtml(c.customerEmail)})</div>
         <div><strong>Rozhodnutí:</strong> ${decision}</div>
         <div><strong>Odůvodnění:</strong> ${escapeHtml(c.assessment?.reason || '—')}</div>
         <div><strong>Servisní posudek:</strong> ${escapeHtml(c.assessment?.diagnosisNote || '—')}</div>
         <div><strong>Řešení:</strong> ${escapeHtml(c.solution || 'Vrácení výrobku')}</div>
         <div><strong>Datum uzavření:</strong> ${formatDate(c.closedAt)}</div>
         <h4>Průběh</h4>
         <table>
           ${c.history.map(h => `<tr><td>${formatDate(h.at)}<br><small>${h.role}</small></td><td>${label(h.status)}<br><small>${escapeHtml(h.note)}</small></td></tr>`).join('')}
         </table>
       </div>`;
   }
   
   /* ---------- submit ---------- */
   document.getElementById('complaint-form').addEventListener('submit', e => {
     e.preventDefault();
     const form = e.target;
     const data = {
       orderNumber: form.orderNumber.value,
       customerName: form.customerName.value,
       customerEmail: form.customerEmail.value,
       defectDescription: form.defectDescription.value,
       purchaseDoc: form.purchaseDoc.files[0]?.name || null,
       photo: form.photo.files[0]?.name || null
     };
     const hardErrors = validateHard(data);
     document.querySelectorAll('.error').forEach(el => el.textContent = '');
     if (Object.keys(hardErrors).length) {
       Object.entries(hardErrors).forEach(([k, v]) => {
         const el = document.getElementById('err-' + k); if (el) el.textContent = v;
       });
       return;
     }
   
     const now = new Date().toISOString();
     const c = {
       id: generateId(),
       orderNumber: data.orderNumber.trim(),
       customerName: data.customerName.trim(),
       customerEmail: data.customerEmail.trim(),
       defectDescription: data.defectDescription.trim(),
       purchaseDoc: data.purchaseDoc,
       photo: data.photo,
       status: 'RECEIVED',
       createdAt: now,
       history: [],
       assessment: null,
       solution: null,
       closedAt: null
     };
   
     // rozhodnutí o počátečním stavu
     const orderKnown = !!state.orders[c.orderNumber];
     if (!orderKnown) {
       c.status = 'PENDING_VERIFICATION';
       logHistory(c, 'PENDING_VERIFICATION', 'Reklamace přijata. Objednávka nenalezena – čeká na ověření pracovníkem.', 'SYSTÉM');
     } else {
       const issues = softIssues(c);
       if (issues.length) {
         c.status = 'PENDING_DOCUMENTS';
         logHistory(c, 'PENDING_DOCUMENTS', 'Reklamace přijata. Chybí: ' + issues.join(', ') + '.', 'SYSTÉM');
       } else {
         c.status = 'RECEIVED';
         logHistory(c, 'RECEIVED', 'Reklamace přijata a validována. Byly odeslány instrukce k předání výrobku zákazníkovi.', 'SYSTÉM');
       }
     }
     state.complaints.push(c);
     saveAll();
     form.reset();
     alert('Reklamace ' + c.id + ' byla zaevidována (stav: ' + label(c.status) + ').');
     showView('list');
   });
   
   /* ---------- nav & reset ---------- */
   document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
   document.getElementById('back-btn').addEventListener('click', () => showView('list'));
   document.getElementById('role-select').addEventListener('change', e => {
     state.currentRole = e.target.value;
     if (state.currentComplaintId) {
       const c = state.complaints.find(x => x.id === state.currentComplaintId);
       if (c) renderDetail(c);
     } else renderList();
   });
   document.getElementById('clear-btn').addEventListener('click', () => {
     if (confirm('Opravdu smazat všechna data? Nelze vrátit.')) {
       state.complaints = [];
       saveAll(); renderList();
     }
   });
   document.getElementById('reset-stock-btn').addEventListener('click', () => {
     if (confirm('Obnovit sklad na výchozí stav?')) {
       state.orders = JSON.parse(JSON.stringify(ORDERS_DB_INIT));
       saveAll(); alert('Sklad obnoven.');
     }
   });
   
   /* ---------- init ---------- */
   renderList();