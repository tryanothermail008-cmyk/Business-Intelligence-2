/* Decision Layer — Progressive upgrades module
 * Wires: keyboard shortcuts overlay, EN/FR + currency + notification preferences,
 * recently opened items in search, Case Workspace bar (Edit with 409 conflict
 * compare, Copy as template, Evidence Locker, Scoped Ask this case, Closure
 * checklist), Server-side case drafts & template gallery, and Admin Security
 * enhancements (MFA policy, daily encrypted backups, anomalies feed, DSAR export).
 */
(() => {
  'use strict';

  const DL = window.__DL;
  if (!DL) return;
  const { api, esc, num, state, toast, openModal, closeModal, fmtDateTime } = DL;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const prefs = {
    loaded: false,
    language: 'en',
    displayCurrency: 'NGN',
    baseCurrency: 'NGN',
    availableCurrencies: [],
    notifications: {
      inApp: true, mentions: true, handoffs: true, stageChanges: true,
      approvals: true, securityAlerts: true, digests: true,
    },
    recents: [],
  };

  let lastRouteTracked = '';
  let lastViewKey = '';
  let chordPending = null;
  let chordTimer = null;

  /* ---------------- I18N (powered by external i18n.js dictionary) ---------------- */
  const NAV_I18N_MAP = {
    cases: 'navCases', portfolio: 'navPortfolio', home: 'navHome', findings: 'navFindings',
    actions: 'navActions', reports: 'navReports', ask: 'navAsk', forecast: 'navForecast',
    alerts: 'navAlerts', data: 'navData', screening: 'navScreening', admin: 'navAdmin',
    settings: 'navSettings', profile: 'navProfile',
  };

  function applyLanguage(lang) {
    if (window.__I18N && window.__I18N.setLang && window.__I18N.getLang() !== lang) {
      window.__I18N.setLang(lang);
    }
    document.documentElement.setAttribute('lang', lang || 'en');
    document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    const tr = (k) => (window.__I18N ? window.__I18N.t(NAV_I18N_MAP[k] || k) : k);
    $$('#sidebar a[data-nav]').forEach(a => {
      const k = a.getAttribute('data-nav');
      if (!NAV_I18N_MAP[k]) return;
      const label = tr(k);
      const span = $('span', a);
      if (span) span.textContent = label;
      else if (k === 'settings' || k === 'profile') {
        const svg = $('svg', a);
        if (svg) {
          a.innerHTML = '';
          a.appendChild(svg);
          a.appendChild(document.createTextNode(' ' + label));
        }
      }
    });
    const sp = $('#search-trigger span');
    if (sp && window.__I18N) sp.textContent = window.__I18N.t('search');
  }

  /* ---------------- Preferences & Recents ---------------- */
  async function loadPreferences() {
    if (!state.user) return;
    try {
      const r = await api('/api/preferences');
      prefs.loaded = true;
      prefs.language = r.language || 'en';
      prefs.displayCurrency = r.displayCurrency || r.baseCurrency || 'NGN';
      prefs.baseCurrency = r.baseCurrency || 'NGN';
      prefs.availableCurrencies = r.availableCurrencies || [];
      prefs.notifications = { ...prefs.notifications, ...(r.notifications || {}) };
      prefs.recents = Array.isArray(r.recents) ? r.recents : [];
      applyLanguage(prefs.language);
    } catch (_) { /* ignore when unauthenticated */ }
  }

  function formatDisplayCurrency(amountBase, baseCode) {
    const base = baseCode || prefs.baseCurrency || 'NGN';
    const cur = prefs.displayCurrency || base;
    const fx = prefs.availableCurrencies.find(x => x.code === cur);
    if (!fx || cur === base || !fx.rateToBase) {
      return `${base} ${num(amountBase || 0)}`;
    }
    const converted = Number(amountBase || 0) / Number(fx.rateToBase);
    return `${cur} ${num(Math.round(converted * 100) / 100)}`;
  }

  async function trackRecent(href, title, type) {
    if (!state.user || !href || !href.startsWith('#/') || href === lastRouteTracked) return;
    lastRouteTracked = href;
    try {
      const r = await api('/api/preferences/recent', {
        method: 'POST', body: { href, title: String(title).slice(0, 120), type: type || 'page' },
      });
      if (r && Array.isArray(r.recents)) prefs.recents = r.recents;
    } catch (_) { /* non-blocking */ }
  }

  /* ---------------- Keyboard Shortcuts Modal & Chord Nav ---------------- */
  function openShortcutsModal() {
    const items = [
      ['/', 'Open search'],
      ['⌘K / Ctrl+K', 'Open search'],
      ['?', 'Help & shortcuts'],
      ['Esc', 'Close overlay or modal'],
      ['g then c', 'Go to Cases'],
      ['g then p', 'Go to Portfolio'],
      ['g then h', 'Go to Attention home'],
      ['g then f', 'Go to Findings'],
      ['g then a', 'Go to Actions'],
      ['g then r', 'Go to Reports'],
      ['t', 'Cycle theme (Light / Dark / Contrast)'],
    ];
    openModal(
      'Keyboard shortcuts',
      `<p class="muted" style="font-size:13px;margin:0">Move quickly across cases, dashboards, and reviews without leaving the keyboard.</p>
       <div class="kbd-grid">
         ${items.map(([k, l]) => `<div class="kbd-item"><span>${esc(l)}</span><kbd>${esc(k)}</kbd></div>`).join('')}
       </div>`,
      `<button class="btn btn-primary" id="dl-sc-close">Done</button>`
    );
    const btn = $('#dl-sc-close');
    if (btn) btn.onclick = closeModal;
  }

  function wireShortcutsAndChords() {
    const ms = $('#menu-shortcuts');
    if (ms) {
      ms.onclick = () => {
        const um = $('#user-menu');
        if (um) um.hidden = true;
        openShortcutsModal();
      };
    }

    document.addEventListener('keydown', (e) => {
      if (!state.user) return;
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      const typing = ['input', 'textarea', 'select'].includes(tag) || (e.target && e.target.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (chordPending === 'g') {
        chordPending = null;
        if (chordTimer) { clearTimeout(chordTimer); chordTimer = null; }
        const map = { c: '#/cases', p: '#/portfolio', h: '#/home', f: '#/findings', a: '#/actions', r: '#/reports' };
        if (map[k]) {
          e.preventDefault();
          location.hash = map[k];
          return;
        }
      }
      if (k === 'g') {
        chordPending = 'g';
        if (chordTimer) clearTimeout(chordTimer);
        chordTimer = setTimeout(() => { chordPending = null; }, 900);
        return;
      }
      if (k === 't') {
        e.preventDefault();
        const tt = $('#theme-toggle');
        if (tt) tt.click();
      }
    });
  }

  /* ---------------- Search Overlay Recents Injection ---------------- */
  function enhanceSearchRecents() {
    const overlay = $('#search-overlay');
    const results = $('#search-results');
    const input = $('#search-input');
    if (!overlay || !results || !input) return;

    const renderRecentsIfEmpty = () => {
      if (overlay.hidden || input.value.trim().length > 0) return;
      if ($('.dl-server-recents', results)) return;
      if (!prefs.recents.length) return;
      const box = document.createElement('div');
      box.className = 'dl-server-recents';
      box.innerHTML = `<div class="search-group-label">Recently opened</div>` +
        prefs.recents.slice(0, 6).map(r => {
          const safeHref = String(r.href || '').startsWith('#/') ? r.href : '#/cases';
          return `<button class="search-item" type="button" data-dl-href="${esc(safeHref)}">
            <strong>${esc(r.title || safeHref)}</strong>
            <span>${esc(r.type || 'item')} · ${esc(safeHref)}</span>
          </button>`;
        }).join('');
      results.prepend(box);
      $$('[data-dl-href]', box).forEach(btn => {
        btn.onclick = () => {
          overlay.hidden = true;
          location.hash = btn.getAttribute('data-dl-href');
        };
      });
    };

    new MutationObserver(() => {
      if (!overlay.hidden) setTimeout(renderRecentsIfEmpty, 20);
    }).observe(overlay, { attributes: true, attributeFilter: ['hidden'] });
    input.addEventListener('input', () => setTimeout(renderRecentsIfEmpty, 20));
  }

  /* ---------------- File Helper ---------------- */
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Could not read the selected file.'));
      reader.readAsDataURL(file);
    });
  }

  function formatBytes(b) {
    const n = Number(b || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  /* ---------------- Case Workspace Enhancements ---------------- */
  function parseCaseIdFromHash() {
    const m = location.hash.match(/^#\/cases\/(\d+)/);
    return m ? Number(m[1]) : null;
  }

  async function openEditCaseModal(caseData, canManageHold, onSaved) {
    const c = caseData.case;
    let currentLoadedAt = c.updatedAt;
    const renderForm = (conflict) => {
      const conflictHtml = conflict
        ? `<div class="alert alert-warn" style="margin-bottom:14px">
             <strong>Concurrent update detected</strong>
             <p style="margin:6px 0 8px;font-size:13px">Someone else updated this case while you had it open. Review the server version below:</p>
             <div style="font-size:12.5px;background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:10px 12px">
               <div><strong>Server name:</strong> ${esc(conflict.name)}</div>
               <div><strong>Server severity:</strong> ${esc(conflict.severity)} · <strong>Due:</strong> ${esc(conflict.dueDate || '—')}</div>
               <div><strong>Server summary:</strong> ${esc(conflict.summary || '—')}</div>
             </div>
             <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
               <button type="button" class="btn btn-sm" id="dl-use-server">Load latest version</button>
               <button type="button" class="btn btn-sm btn-primary" id="dl-keep-mine">Keep my edits &amp; save</button>
             </div>
           </div>`
        : '';
      openModal(
        'Edit case details',
        `${conflictHtml}
         <div class="field"><label for="dl-ec-name">Case name</label>
           <input id="dl-ec-name" maxlength="140" value="${esc(c.name)}"></div>
         <div class="field"><label for="dl-ec-summary">Summary</label>
           <textarea id="dl-ec-summary" rows="3" maxlength="600">${esc(c.summary || '')}</textarea></div>
         <div class="form-row">
           <div class="field"><label for="dl-ec-sev">Severity</label>
             <select id="dl-ec-sev">
               ${['critical', 'high', 'medium', 'low'].map(s => `<option value="${s}" ${c.severity === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
             </select></div>
           <div class="field"><label for="dl-ec-due">Due date</label>
             <input id="dl-ec-due" type="date" value="${esc(c.dueDate || '')}"></div>
         </div>
         <div class="field"><label for="dl-ec-reason">Reason for edit (logged in audit history)</label>
           <input id="dl-ec-reason" maxlength="300" placeholder="e.g. Updated due date after finance review"></div>
         ${canManageHold ? `<div class="field"><label class="toggle-row" style="border:0;padding:4px 0">
           <span>Legal hold (prevents deleting evidence files)</span>
           <input type="checkbox" id="dl-ec-hold" ${c.legalHold ? 'checked' : ''} style="width:auto;min-height:auto">
         </label></div>` : ''}`,
        `<button class="btn" id="dl-ec-cancel">Cancel</button>
         <button class="btn btn-primary" id="dl-ec-save">Save changes</button>`
      );
      $('#dl-ec-cancel').onclick = closeModal;
      const submit = async (overrideLoadedAt) => {
        const body = {
          name: $('#dl-ec-name').value.trim(),
          summary: $('#dl-ec-summary').value.trim(),
          severity: $('#dl-ec-sev').value,
          dueDate: $('#dl-ec-due').value || null,
          reason: $('#dl-ec-reason').value.trim(),
          loadedAt: overrideLoadedAt,
        };
        if (canManageHold && $('#dl-ec-hold')) body.legalHold = $('#dl-ec-hold').checked;
        try {
          const res = await fetch(`/api/cases/${c.id}`, {
            method: 'PUT',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const json = await res.json();
          if (res.status === 409 && json.current) {
            c.name = body.name;
            c.summary = body.summary;
            c.severity = body.severity;
            c.dueDate = body.dueDate;
            renderForm(json.current);
            const useSrv = $('#dl-use-server');
            if (useSrv) useSrv.onclick = () => { closeModal(); onSaved(); };
            const keepMine = $('#dl-keep-mine');
            if (keepMine) keepMine.onclick = () => submit(json.current.updatedAt);
            return;
          }
          if (!res.ok) throw new Error(json.error || 'Could not save case details.');
          toast('Case details updated.', 'good');
          closeModal();
          onSaved();
        } catch (err) {
          toast(err.message, 'bad');
        }
      };
      $('#dl-ec-save').onclick = () => submit(currentLoadedAt);
    };
    renderForm(null);
  }

  function openCopyCaseModal(c) {
    openModal(
      'Copy case as template',
      `<p class="muted" style="font-size:13.5px;margin:0 0 14px">Creates a new <strong>Draft</strong> case with the same team structure and summary. No findings, financial figures, or ledger entries are copied.</p>
       <div class="field"><label for="dl-copy-name">New case name</label>
         <input id="dl-copy-name" maxlength="140" value="${esc('Copy of ' + c.name)}"></div>`,
      `<button class="btn" id="dl-copy-cancel">Cancel</button>
       <button class="btn btn-primary" id="dl-copy-go">Create draft copy</button>`
    );
    $('#dl-copy-cancel').onclick = closeModal;
    $('#dl-copy-go').onclick = async () => {
      try {
        const res = await api(`/api/cases/${c.id}/copy`, {
          method: 'POST', body: { name: $('#dl-copy-name').value.trim() },
        });
        toast('Template copy created as Draft.', 'good');
        closeModal();
        location.hash = res.href || `#/cases/${res.id}`;
      } catch (err) { toast(err.message, 'bad'); }
    };
  }

  async function openEvidenceModal(caseData) {
    const c = caseData.case;
    const isAdmin = caseData.myRole === 'admin';
    const render = async () => {
      let data;
      try { data = await api(`/api/cases/${c.id}/evidence`); }
      catch (err) { toast(err.message, 'bad'); return; }
      const allowedText = (data.allowedTypes || []).join(', ');
      const maxKb = Math.round((data.maxBytes || 614400) / 1024);
      const listHtml = data.files.length
        ? data.files.map(f => `
          <div class="evidence-row">
            <div style="min-width:0;flex:1">
              <strong>${esc(f.filename)}</strong>
              <div class="muted" style="font-size:12px">
                ${esc(formatBytes(f.sizeBytes))} · ${esc(f.uploadedBy)} · ${esc(fmtDateTime(f.createdAt))}
                · <span class="code-inline">sha256:${esc(String(f.sha256 || '').slice(0, 10))}</span>
              </div>
              ${f.note ? `<div style="font-size:12.5px;margin-top:2px;color:var(--ink-2)">${esc(f.note)}</div>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-shrink:0">
              <a class="btn btn-sm" href="/api/cases/${c.id}/evidence/${f.id}/download">Download</a>
              ${(isAdmin || (state.user && f.uploadedBy === state.user.name))
                ? `<button class="btn btn-sm btn-danger" data-del-ev="${f.id}" ${c.legalHold ? 'disabled title="Case is under legal hold"' : ''}>Remove</button>`
                : ''}
            </div>
          </div>`).join('')
        : `<p class="muted" style="font-size:13px;margin:8px 0">No evidence files attached yet.</p>`;

      openModal(
        'Evidence locker',
        `${c.legalHold ? `<div class="alert alert-warn" style="margin-bottom:12px"><strong>Legal hold active.</strong> Files can be viewed and downloaded, but deletion is locked.</div>` : ''}
         <div class="field"><label for="dl-ev-file">Attach file (${esc(allowedText)}, up to ${maxKb} KB)</label>
           <input id="dl-ev-file" type="file" accept="${esc((data.allowedTypes || []).join(','))}"></div>
         <div class="field"><label for="dl-ev-note">Note (optional)</label>
           <input id="dl-ev-note" maxlength="300" placeholder="e.g. Bank confirmation for credit note #42"></div>
         <div style="margin-bottom:16px">
           <button class="btn btn-sm btn-primary" id="dl-ev-upload">Attach to case</button>
         </div>
         <div style="border-top:1px solid var(--line);padding-top:12px">${listHtml}</div>`,
        `<button class="btn" id="dl-ev-close">Close</button>`
      );
      $('#dl-ev-close').onclick = closeModal;
      $('#dl-ev-upload').onclick = async () => {
        const fi = $('#dl-ev-file');
        const file = fi && fi.files && fi.files[0];
        if (!file) { toast('Select a file first.', 'warn'); return; }
        if (file.size > (data.maxBytes || 614400)) {
          toast(`File exceeds the ${maxKb} KB limit.`, 'bad'); return;
        }
        try {
          const contentBase64 = await readFileAsBase64(file);
          await api(`/api/cases/${c.id}/evidence`, {
            method: 'POST',
            body: { filename: file.name, contentBase64, note: $('#dl-ev-note').value.trim() },
          });
          toast('Evidence attached.', 'good');
          render();
        } catch (err) { toast(err.message, 'bad'); }
      };
      $$('[data-del-ev]').forEach(btn => {
        btn.onclick = async () => {
          const eid = btn.getAttribute('data-del-ev');
          try {
            await api(`/api/cases/${c.id}/evidence/${eid}`, { method: 'DELETE' });
            toast('Evidence removed.', 'good');
            render();
          } catch (err) { toast(err.message, 'bad'); }
        };
      });
    };
    render();
  }

  function openAskCaseModal(caseData) {
    const c = caseData.case;
    const prompts = [
      'How much verified cash has been received?',
      'Which actions are waiting for approval?',
      'What is the closure checklist status?',
      'Who is on this case team?',
    ];
    openModal(
      'Ask this case',
      `<p class="muted" style="font-size:13px;margin:0 0 12px">Strictly scoped to <strong>${esc(c.name)}</strong>. Answers are computed directly from stored case records.</p>
       <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">
         ${prompts.map(p => `<button type="button" class="btn btn-sm" data-dl-q="${esc(p)}">${esc(p)}</button>`).join('')}
       </div>
       <div class="field"><label for="dl-ask-input">Question</label>
         <input id="dl-ask-input" maxlength="300" placeholder="Ask about cash received, open flags, actions, team, or closure status…"></div>
       <button class="btn btn-primary btn-sm" id="dl-ask-go">Ask</button>
       <div id="dl-ask-out" style="margin-top:16px"></div>`,
      `<button class="btn" id="dl-ask-close">Close</button>`
    );
    const run = async (q) => {
      const out = $('#dl-ask-out');
      out.innerHTML = `<div class="muted" style="font-size:13px">Checking case rows…</div>`;
      try {
        const r = await api(`/api/cases/${c.id}/ask`, { method: 'POST', body: { question: q } });
        const cites = (r.citations || []).length
          ? `<ul style="margin:8px 0 0;padding-left:18px;font-size:12.5px;color:var(--ink-2)">${r.citations.map(ci => `<li>${esc(ci)}</li>`).join('')}</ul>`
          : '';
        out.innerHTML = `<div class="card" style="padding:14px 16px;background:var(--surface-2)">
          <div style="font-size:14px;font-weight:500;line-height:1.5">${esc(r.answer)}</div>
          ${cites}
          <div class="muted" style="font-size:11.5px;margin-top:8px">${esc(r.scope || '')}</div>
        </div>`;
      } catch (err) {
        out.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
      }
    };
    $$('[data-dl-q]').forEach(b => b.onclick = () => {
      const q = b.getAttribute('data-dl-q');
      $('#dl-ask-input').value = q;
      run(q);
    });
    $('#dl-ask-go').onclick = () => run($('#dl-ask-input').value.trim());
    $('#dl-ask-input').onkeydown = (e) => { if (e.key === 'Enter') run($('#dl-ask-input').value.trim()); };
    $('#dl-ask-close').onclick = closeModal;
  }

  function openChecklistModal(caseData, onClosed) {
    const c = caseData.case;
    const chk = caseData.closureChecklist || { items: [], requiredOk: false };
    const canClose = (caseData.myRole === 'admin' || caseData.myRole === 'executive') && c.stage === 'Tracking';
    openModal(
      'Closure checklist',
      `<p class="muted" style="font-size:13px;margin:0 0 12px">Current stage: <strong>${esc(c.stage)}</strong>${c.closedReason ? ` · Closed note: ${esc(c.closedReason)}` : ''}</p>
       <div>
         ${(chk.items || []).map(i => `
           <div class="checklist-row">
             <span class="checklist-mark ${i.done ? 'done' : 'todo'}">${i.done ? '✓' : '○'}</span>
             <div><strong>${esc(i.label)}</strong><div class="muted" style="font-size:12px">${esc(i.detail || '')}</div></div>
           </div>`).join('')}
       </div>
       ${canClose ? `<div style="border-top:1px solid var(--line);margin-top:14px;padding-top:14px">
         <div class="field"><label for="dl-cl-reason">Executive sign-off note (required to close)</label>
           <textarea id="dl-cl-reason" rows="2" maxlength="400" placeholder="Summarise the outcome and decision"></textarea></div>
         ${!chk.requiredOk ? `<label class="toggle-row" style="border:0;padding:4px 0;font-size:12.5px">
           <span>Override open checklist items and close with sign-off note</span>
           <input type="checkbox" id="dl-cl-override" style="width:auto;min-height:auto">
         </label>` : ''}
         <button class="btn btn-primary btn-sm" id="dl-cl-close-case" style="margin-top:8px">Close case</button>
       </div>` : ''}`,
      `<button class="btn" id="dl-cl-dismiss">Close window</button>`
    );
    $('#dl-cl-dismiss').onclick = closeModal;
    const closeBtn = $('#dl-cl-close-case');
    if (closeBtn) {
      closeBtn.onclick = async () => {
        const reason = $('#dl-cl-reason').value.trim();
        const ov = $('#dl-cl-override');
        try {
          await api(`/api/cases/${c.id}/stage`, {
            method: 'POST',
            body: { to: 'Closed', reason, overrideChecklist: !!(ov && ov.checked) },
          });
          toast('Case closed and logged.', 'good');
          closeModal();
          onClosed();
        } catch (err) { toast(err.message, 'bad'); }
      };
    }
  }

  async function enhanceCaseWorkspace() {
    const cid = parseCaseIdFromHash();
    if (!cid) return;
    const view = $('#view');
    if (!view || $('#dl-case-upgrade-bar', view)) return;
    const tabStrip = $('.tab-strip', view);
    const stageBar = $('.stage-bar', view);
    const spread = $('.spread', view);
    if (!tabStrip && !stageBar && !spread) return;

    const bar = document.createElement('div');
    bar.id = 'dl-case-upgrade-bar';
    bar.className = 'upgrade-bar';
    if (tabStrip) tabStrip.insertAdjacentElement('beforebegin', bar);
    else if (stageBar) stageBar.insertAdjacentElement('afterend', bar);
    else spread.insertAdjacentElement('afterend', bar);

    let data;
    try { data = await api(`/api/cases/${cid}`); }
    catch (_) { bar.remove(); return; }
    if (!document.body.contains(bar)) return;

    const c = data.case;
    trackRecent(`#/cases/${cid}`, c.name, 'case');

    const canEdit = ['admin', 'analyst'].includes(data.myRole);
    const canCopy = state.user && ['admin', 'analyst'].includes(state.user.role);
    const chk = data.closureChecklist || { items: [], requiredOk: false };
    const doneCount = (chk.items || []).filter(i => i.done).length;
    const totalCount = (chk.items || []).length;

    const fxNote = (prefs.displayCurrency && prefs.displayCurrency !== prefs.baseCurrency && data.stats)
      ? `<span class="muted" style="font-size:12px;margin-left:auto">Display: ${esc(formatDisplayCurrency(data.stats.received || 0, prefs.baseCurrency))} received</span>`
      : '';

    bar.innerHTML = `
      <span class="upgrade-bar-label">Case tools</span>
      ${canEdit ? `<button class="btn btn-sm" id="dl-btn-edit-case">Edit details</button>` : ''}
      ${canCopy ? `<button class="btn btn-sm" id="dl-btn-copy-case">Copy as template</button>` : ''}
      <button class="btn btn-sm" id="dl-btn-evidence">Evidence locker</button>
      <button class="btn btn-sm" id="dl-btn-ask-case">Ask this case</button>
      <button class="btn btn-sm" id="dl-btn-checklist">Checklist (${doneCount}/${totalCount})</button>
      ${c.legalHold ? `<span class="badge badge-bad">Legal hold</span>` : ''}
      ${c.copiedFromId ? `<a class="muted" style="font-size:12px" href="#/cases/${Number(c.copiedFromId)}">Copied from #${Number(c.copiedFromId)}</a>` : ''}
      ${fxNote}`;

    const reload = () => {
      const h = location.hash;
      lastViewKey = '';
      location.hash = '#/cases';
      setTimeout(() => { location.hash = h; }, 10);
    };
    const editBtn = $('#dl-btn-edit-case', bar);
    if (editBtn) editBtn.onclick = () => openEditCaseModal(data, data.myRole === 'admin', reload);
    const copyBtn = $('#dl-btn-copy-case', bar);
    if (copyBtn) copyBtn.onclick = () => openCopyCaseModal(c);
    $('#dl-btn-evidence', bar).onclick = () => openEvidenceModal(data);
    $('#dl-btn-ask-case', bar).onclick = () => openAskCaseModal(data);
    $('#dl-btn-checklist', bar).onclick = () => openChecklistModal(data, reload);
  }

  /* ---------------- New Case Wizard Drafts & Templates ---------------- */
  async function enhanceNewCaseWizard() {
    if (!location.hash.startsWith('#/cases/new')) return;
    if (!state.user || !['admin', 'analyst'].includes(state.user.role)) return;
    const view = $('#view');
    if (!view || $('#dl-wizard-extras', view)) return;

    const panel = document.createElement('div');
    panel.id = 'dl-wizard-extras';
    panel.className = 'card settings-panel';
    panel.innerHTML = `<div class="muted" style="font-size:13px">Loading drafts &amp; templates…</div>`;
    view.appendChild(panel);

    const loadPanel = async () => {
      try {
        const [dRes, tRes] = await Promise.all([api('/api/cases/drafts'), api('/api/cases/templates')]);
        const drafts = dRes.drafts || [];
        const templates = tRes.templates || [];
        panel.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
            <div>
              <h3 style="margin:0">Server drafts &amp; templates</h3>
              <p class="muted" style="margin:2px 0 0;font-size:12.5px">Save your progress to the server or start from an existing case structure (figures are never copied).</p>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="dl-save-draft">Save current draft to server</button>
          </div>
          <div class="pref-grid">
            <div>
              <h4 style="font-size:12px;color:var(--ink-3);text-transform:none;margin:0 0 8px">My saved drafts (${drafts.length})</h4>
              ${drafts.length ? drafts.map(d => `
                <div class="evidence-row">
                  <div>
                    <strong>${esc(d.name || 'Untitled draft')}</strong>
                    <div class="muted" style="font-size:12px">${esc(d.severity)} · Updated ${esc(fmtDateTime(d.updatedAt))}</div>
                  </div>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="btn btn-sm" data-dl-load-draft="${d.id}">Fill</button>
                    <button type="button" class="btn btn-sm btn-danger" data-dl-del-draft="${d.id}">Delete</button>
                  </div>
                </div>`).join('') : `<p class="muted" style="font-size:12.5px;margin:0">No saved server drafts yet.</p>`}
            </div>
            <div>
              <h4 style="font-size:12px;color:var(--ink-3);text-transform:none;margin:0 0 8px">Start from template</h4>
              ${templates.slice(0, 6).map(t => `
                <div class="evidence-row">
                  <div>
                    <strong>${esc(t.name)}</strong>
                    <div class="muted" style="font-size:12px">${esc(t.severity)} · ${t.teamSize} member(s)${t.sample ? ' · Sample' : ''}</div>
                  </div>
                  <button type="button" class="btn btn-sm" data-dl-use-tpl="${t.id}">Copy</button>
                </div>`).join('')}
            </div>
          </div>`;

        $('#dl-save-draft', panel).onclick = async () => {
          const nameEl = $('#w-name');
          const sumEl = $('#w-summary');
          const dueEl = $('#w-due');
          const chkEl = $('#w-checks');
          const payload = {
            name: nameEl ? nameEl.value.trim() : '',
            summary: sumEl ? sumEl.value.trim() : '',
            dueDate: dueEl && dueEl.value ? dueEl.value : null,
            checks: chkEl ? chkEl.checked : true,
            step: 1,
          };
          try {
            await api('/api/cases/drafts', { method: 'POST', body: payload });
            toast('Draft saved to server.', 'good');
            loadPanel();
          } catch (err) { toast(err.message, 'bad'); }
        };
        $$('[data-dl-load-draft]', panel).forEach(b => {
          b.onclick = () => {
            const d = drafts.find(x => String(x.id) === b.getAttribute('data-dl-load-draft'));
            if (!d) return;
            if ($('#w-name')) $('#w-name').value = d.name || '';
            if ($('#w-summary')) $('#w-summary').value = d.summary || '';
            if ($('#w-due')) $('#w-due').value = d.dueDate || '';
            toast('Draft fields filled.', 'good');
          };
        });
        $$('[data-dl-del-draft]', panel).forEach(b => {
          b.onclick = async () => {
            try {
              await api(`/api/cases/drafts/${b.getAttribute('data-dl-del-draft')}`, { method: 'DELETE' });
              toast('Draft deleted.', 'good');
              loadPanel();
            } catch (err) { toast(err.message, 'bad'); }
          };
        });
        $$('[data-dl-use-tpl]', panel).forEach(b => {
          b.onclick = async () => {
            const tid = b.getAttribute('data-dl-use-tpl');
            try {
              const r = await api(`/api/cases/${tid}/copy`, { method: 'POST', body: {} });
              toast('Case created from template.', 'good');
              location.hash = r.href || `#/cases/${r.id}`;
            } catch (err) { toast(err.message, 'bad'); }
          };
        });
      } catch (err) {
        panel.innerHTML = `<div class="muted" style="font-size:13px">${esc(err.message)}</div>`;
      }
    };
    loadPanel();
  }

  /* ---------------- Settings Enhancements ---------------- */
  async function enhanceSettings() {
    if (!location.hash.startsWith('#/settings')) return;
    const view = $('#view');
    if (!view || $('#dl-prefs-panel', view)) return;
    const panel = document.createElement('div');
    panel.id = 'dl-prefs-panel';
    panel.className = 'card settings-panel';
    view.appendChild(panel);

    await loadPreferences();
    if (!document.body.contains(panel)) return;

    const notifLabels = [
      ['inApp', 'In-app alerts & activity badges'],
      ['mentions', 'Direct @mentions in case discussions'],
      ['handoffs', 'Case handoff requests'],
      ['stageChanges', 'Case stage moves'],
      ['approvals', 'Action approvals and decisions'],
      ['securityAlerts', 'New-device sign-in alerts (outbox)'],
      ['digests', 'Scheduled stakeholder digests'],
    ];

    panel.innerHTML = `
      <div style="margin-bottom:14px">
        <h3 style="margin:0">Language, display currency &amp; notifications</h3>
        <p class="muted" style="margin:3px 0 0;font-size:13px">Saved per user on the server. FX conversions use configured reference rates.</p>
      </div>
      <div class="pref-grid" style="margin-bottom:16px">
        <div class="field">
          <label for="dl-pref-lang">Interface language</label>
          <select id="dl-pref-lang">
            <option value="en" ${prefs.language === 'en' ? 'selected' : ''}>English (EN)</option>
            <option value="fr" ${prefs.language === 'fr' ? 'selected' : ''}>Français (FR)</option>
            <option value="pt" ${prefs.language === 'pt' ? 'selected' : ''}>Português (PT)</option>
            <option value="es" ${prefs.language === 'es' ? 'selected' : ''}>Español (ES)</option>
            <option value="ar" ${prefs.language === 'ar' ? 'selected' : ''}>العربية (AR — RTL)</option>
          </select>
        </div>
        <div class="field">
          <label for="dl-pref-ccy">Preferred display currency</label>
          <select id="dl-pref-ccy">
            ${prefs.availableCurrencies.map(c => `<option value="${esc(c.code)}" ${prefs.displayCurrency === c.code ? 'selected' : ''}>${esc(c.code)}${c.asOf === 'base' ? ' (base currency)' : ` (rate ${num(c.rateToBase)}, ${esc(c.asOf)})`}</option>`).join('')}
          </select>
        </div>
      </div>
      <h4 style="font-size:12.5px;color:var(--ink-3);margin:0 0 6px">Notification preferences</h4>
      <div>
        ${notifLabels.map(([k, label]) => `
          <label class="toggle-row">
            <span>${esc(label)}</span>
            <input type="checkbox" data-dl-notif="${k}" ${prefs.notifications[k] !== false ? 'checked' : ''} style="width:auto;min-height:auto">
          </label>`).join('')}
      </div>
      <div style="margin-top:16px">
        <button class="btn btn-primary" id="dl-pref-save">Save preferences</button>
      </div>`;

    $('#dl-pref-save', panel).onclick = async () => {
      const notifications = {};
      $$('[data-dl-notif]', panel).forEach(el => {
        notifications[el.getAttribute('data-dl-notif')] = el.checked;
      });
      try {
        const res = await api('/api/preferences', {
          method: 'PUT',
          body: {
            language: $('#dl-pref-lang', panel).value,
            displayCurrency: $('#dl-pref-ccy', panel).value,
            notifications,
          },
        });
        prefs.language = res.language;
        prefs.displayCurrency = res.displayCurrency;
        prefs.notifications = res.notifications;
        applyLanguage(prefs.language);
        toast('Preferences saved.', 'good');
      } catch (err) { toast(err.message, 'bad'); }
    };
  }

  /* ---------------- Admin Security Enhancements ---------------- */
  async function enhanceAdminSecurity() {
    if (!location.hash.startsWith('#/admin/security')) return;
    if (!state.user || state.user.role !== 'admin') return;
    const view = $('#view');
    if (!view || $('#dl-admin-sec-panel', view)) return;

    const panel = document.createElement('div');
    panel.id = 'dl-admin-sec-panel';
    panel.className = 'settings-panel';
    panel.innerHTML = `<div class="card"><div class="muted" style="font-size:13px">Loading security controls…</div></div>`;
    view.appendChild(panel);

    const loadAdminExtras = async () => {
      try {
        const [sec, anom, bkp, usr] = await Promise.all([
          api('/api/admin/security'),
          api('/api/admin/anomalies'),
          api('/api/admin/backups'),
          api('/api/admin/users'),
        ]);
        if (!document.body.contains(panel)) return;
        const settings = sec.settings || {};
        const mfaRoles = new Set(String(settings.enforce_mfa_roles || '').split(',').map(s => s.trim()).filter(Boolean));
        const autoBackup = settings.auto_backup_daily === '1';

        const backupRows = (bkp.backups || []).slice(0, 6).map(b => `
          <div class="evidence-row">
            <div>
              <strong style="font-family:var(--mono);font-size:12px">${esc(b.filename)}</strong>
              <div class="muted" style="font-size:12px">${esc(formatBytes(b.sizeBytes))} · ${esc(fmtDateTime(b.createdAt))}</div>
            </div>
            <span class="badge ${b.encrypted ? 'badge-good' : 'badge-neutral'}">${b.encrypted ? 'AES-256-GCM' : 'Standard'}</span>
          </div>`).join('') || `<p class="muted" style="font-size:12.5px;margin:0">No backups recorded yet.</p>`;

        const anomalyHtml = `
          <div class="pref-grid" style="margin-bottom:12px">
            <div class="check-item ${anom.failedBursts.length ? 'warnish' : 'goodish'}">
              <span class="n">${anom.failedBursts.length}</span>
              <span class="l">Failed sign-in bursts (3+)</span>
            </div>
            <div class="check-item ${anom.newDevices.length ? 'warnish' : 'goodish'}">
              <span class="n">${anom.newDevices.length}</span>
              <span class="l">New-device sign-ins</span>
            </div>
            <div class="check-item">
              <span class="n">${anom.exports.length}</span>
              <span class="l">Data / DSAR exports</span>
            </div>
            <div class="check-item ${anom.oddHours.length ? 'warnish' : ''}">
              <span class="n">${anom.oddHours.length}</span>
              <span class="l">Off-hours audit events</span>
            </div>
          </div>
          ${(anom.newDevices || []).slice(0, 4).map(d => `
            <div class="evidence-row">
              <span>New device sign-in for user #${Number(d.user_id)} · ${esc(d.ip || 'unknown IP')}</span>
              <span class="muted" style="font-size:12px">${esc(fmtDateTime(d.ts))}</span>
            </div>`).join('')}
          ${(anom.failedBursts || []).slice(0, 4).map(f => `
            <div class="evidence-row">
              <span>${f.attempts} failed attempts for ${esc(f.email)} · ${esc(f.ip || 'unknown IP')}</span>
              <span class="muted" style="font-size:12px">${esc(fmtDateTime(f.last_ts))}</span>
            </div>`).join('')}`;

        const usersList = usr.users || [];

        panel.innerHTML = `
          <div class="grid grid-2">
            <div class="card">
              <h3>MFA policy &amp; encrypted backups</h3>
              <p class="muted" style="font-size:12.5px;margin:0 0 12px">Enforce two-step verification prompts for selected roles and schedule daily AES-256-GCM encrypted backups.</p>
              <div style="margin-bottom:12px">
                ${['admin', 'executive', 'analyst', 'department'].map(r => `
                  <label class="toggle-row">
                    <span>Require MFA for ${esc(r[0].toUpperCase() + r.slice(1))}</span>
                    <input type="checkbox" data-dl-mfa="${r}" ${mfaRoles.has(r) ? 'checked' : ''} style="width:auto;min-height:auto">
                  </label>`).join('')}
                <label class="toggle-row">
                  <span>Daily automated encrypted backup</span>
                  <input type="checkbox" id="dl-auto-bkp" ${autoBackup ? 'checked' : ''} style="width:auto;min-height:auto">
                </label>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
                <button class="btn btn-primary btn-sm" id="dl-sec-policy-save">Save policy</button>
                <button class="btn btn-sm" id="dl-bkp-enc">Create encrypted backup</button>
              </div>
              <h4 style="font-size:12px;color:var(--ink-3);margin:0 0 6px">Recent backups</h4>
              ${backupRows}
            </div>

            <div class="card">
              <h3>Security anomalies (last ${Number(anom.windowDays || 7)} days)</h3>
              <p class="muted" style="font-size:12.5px;margin:0 0 12px">Computed live from audit log and sign-in history.</p>
              ${anomalyHtml}
              <div style="border-top:1px solid var(--line);margin-top:16px;padding-top:14px">
                <h4 style="font-size:13px;margin:0 0 6px">DSAR user data export</h4>
                <p class="muted" style="font-size:12.5px;margin:0 0 10px">Download an audited JSON package of a user’s profile, case memberships, comments, devices, and recent activity.</p>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <select id="dl-dsar-user" style="flex:1;min-width:180px">
                    ${usersList.map(u => `<option value="${Number(u.id)}">${esc(u.name)} (${esc(u.email)})</option>`).join('')}
                  </select>
                  <button class="btn btn-sm" id="dl-dsar-go">Export JSON</button>
                </div>
              </div>
              <div style="border-top:1px solid var(--line);margin-top:16px;padding-top:14px">
                <h4 style="font-size:13px;margin:0 0 6px">Data portability &amp; country rules</h4>
                <p class="muted" style="font-size:12.5px;margin:0 0 10px">Export your entire company workspace in open JSON format (audited, no credentials included) or inspect country compliance rules.</p>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button class="btn btn-sm" id="dl-export-all">Export full workspace (JSON)</button>
                  <button class="btn btn-sm" id="dl-open-rules">Open rules library</button>
                </div>
              </div>
            </div>
          </div>`;

        $('#dl-sec-policy-save', panel).onclick = async () => {
          const roles = $$('[data-dl-mfa]', panel).filter(x => x.checked).map(x => x.getAttribute('data-dl-mfa'));
          try {
            await api('/api/admin/security', {
              method: 'PUT',
              body: { enforceMfaRoles: roles, autoBackupDaily: $('#dl-auto-bkp', panel).checked },
            });
            toast('Security policy saved.', 'good');
            loadAdminExtras();
          } catch (err) { toast(err.message, 'bad'); }
        };
        $('#dl-bkp-enc', panel).onclick = async () => {
          try {
            const r = await api('/api/admin/backups', { method: 'POST', body: { encrypt: true } });
            toast(r.message || 'Encrypted backup created.', 'good');
            loadAdminExtras();
          } catch (err) { toast(err.message, 'bad'); }
        };
        $('#dl-dsar-go', panel).onclick = () => {
          const uid = $('#dl-dsar-user', panel).value;
          if (!uid) return;
          const a = document.createElement('a');
          a.href = `/api/admin/dsar/${encodeURIComponent(uid)}`;
          a.download = `dsar-user-${uid}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          toast('DSAR export requested and audited.', 'good');
        };
        const expAll = $('#dl-export-all', panel);
        if (expAll) {
          expAll.onclick = () => {
            const a = document.createElement('a');
            a.href = '/api/admin/export-all';
            a.download = 'decision-layer-export.json';
            document.body.appendChild(a);
            a.click();
            a.remove();
            toast('Workspace export requested and audited.', 'good');
          };
        }
        const openRules = $('#dl-open-rules', panel);
        if (openRules) {
          openRules.onclick = () => window.WelcomeUI && WelcomeUI.openRulesLibraryModal();
        }
      } catch (err) {
        panel.innerHTML = `<div class="card"><div class="muted" style="font-size:13px">${esc(err.message)}</div></div>`;
      }
    };
    loadAdminExtras();
  }

  /* ---------------- View Orchestrator ---------------- */
  function runRouteEnhancements() {
    if (!state.user) return;
    if (!prefs.loaded) loadPreferences();
    const h = location.hash || '#/cases';
    const key = h + '|' + ($('#view') ? $('#view').children.length : 0);
    if (key === lastViewKey && ($('#dl-case-upgrade-bar') || $('#dl-prefs-panel') || $('#dl-admin-sec-panel') || $('#dl-wizard-extras'))) return;
    lastViewKey = key;

    if (parseCaseIdFromHash()) enhanceCaseWorkspace();
    else if (h.startsWith('#/cases/new')) enhanceNewCaseWizard();
    else if (h.startsWith('#/settings')) enhanceSettings();
    else if (h.startsWith('#/admin/security')) enhanceAdminSecurity();
    else {
      const simpleTitles = {
        '#/cases': 'Cases', '#/portfolio': 'Portfolio', '#/home': 'Attention',
        '#/findings': 'Findings', '#/actions': 'Actions', '#/reports': 'Reports',
        '#/ask': 'Ask', '#/forecast': 'Forecast', '#/alerts': 'Alerts',
        '#/data': 'Data & uploads', '#/screening': 'Screening',
      };
      if (simpleTitles[h]) trackRecent(h, simpleTitles[h], 'page');
    }
  }

  function init() {
    wireShortcutsAndChords();
    enhanceSearchRecents();
    const view = $('#view');
    if (view) {
      let t = null;
      new MutationObserver(() => {
        if (t) clearTimeout(t);
        t = setTimeout(runRouteEnhancements, 90);
      }).observe(view, { childList: true, subtree: true });
    }
    window.addEventListener('hashchange', () => setTimeout(runRouteEnhancements, 120));
    setTimeout(() => {
      if (state.user) {
        loadPreferences();
        runRouteEnhancements();
      }
    }, 350);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
