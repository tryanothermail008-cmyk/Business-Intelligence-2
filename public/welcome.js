/* Decision Layer — Public Welcome Page & No-Account Sample Case Explorer
 * Implements Pages 4, 6 & 7 of the product vision:
 * - Never opens straight onto a login screen.
 * - Offers "Sign in" and "See a sample case" (no account required).
 * - Fits 360px phone screens with zero sideways scrolling.
 * - Supports EN / FR / PT / ES / AR (RTL) and Light / Dark / High-contrast themes.
 * - Includes working Help, Contact, Privacy, Terms, and Country Rules Library modals.
 */
(() => {
  'use strict';

  const I18N = window.__I18N;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const t = (k) => (I18N ? I18N.t(k) : k);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const fmtMoney = (v, ccy) => (I18N ? I18N.formatMoney(v, ccy || 'NGN') : `${ccy || 'NGN'} ${Number(v || 0).toLocaleString()}`);

  const THEMES = ['light', 'dark', 'contrast'];
  function cycleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('dl-theme', next); } catch (_) {}
  }

  function showInfoModal(title, bodyHtml) {
    let backdrop = $('#dl-pub-modal-bg');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'dl-pub-modal-bg';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" id="dl-pub-modal"></div>`;
      document.body.appendChild(backdrop);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.hidden = true; });
    }
    const modal = $('#dl-pub-modal', backdrop);
    modal.innerHTML = `
      <div class="spread" style="margin-bottom:12px">
        <h2 style="margin:0">${esc(title)}</h2>
        <button class="icon-btn" id="dl-pub-modal-x" aria-label="Close">✕</button>
      </div>
      <div>${bodyHtml}</div>
      <div class="modal-actions">
        <button class="btn btn-primary btn-sm" id="dl-pub-modal-done">Done</button>
      </div>`;
    backdrop.hidden = false;
    const close = () => { backdrop.hidden = true; };
    $('#dl-pub-modal-x', modal).onclick = close;
    $('#dl-pub-modal-done', modal).onclick = close;
  }

  function openLegalModal(kind) {
    const content = {
      help: [
        'Help & quick answers',
        `<div class="checklist-row"><div><strong>Do I need an account to explore?</strong><div class="muted small">No. Use “See a sample case” to inspect all three sample cases read-only with public annual-report figures.</div></div></div>
         <div class="checklist-row"><div><strong>Does Decision Layer replace our ERP or billing system?</strong><div class="muted small">No. It sits on top of CSV and Excel exports you already produce, turning findings into approved, tracked cases.</div></div></div>
         <div class="checklist-row"><div><strong>Why are three money figures kept separate?</strong><div class="muted small">Identified losses, approved plans, and cash actually received mean different things. Keeping them apart ensures estimates are never shown as results.</div></div></div>
         <div class="checklist-row"><div><strong>Keyboard shortcuts when signed in</strong><div class="muted small">Press <span class="code-inline">/</span> or <span class="code-inline">⌘K</span> to search, <span class="code-inline">?</span> for shortcuts, and <span class="code-inline">t</span> to cycle themes.</div></div></div>`,
      ],
      contact: [
        'Contact & pilot enquiries',
        `<p class="muted" style="margin-top:0">Decision Layer starts with a focused 8–12 week paid pilot on one problem with a baseline agreed in writing before work begins.</p>
         <div class="alert alert-info"><strong>Pilot enquiries:</strong> Contact your workspace administrator or implementation partner to request access or schedule a walkthrough.</div>
         <p class="small muted">Note: No external contact form backend or email relay is configured in this local environment.</p>`,
      ],
      privacy: [
        'Privacy & data protection',
        `<ul style="margin:0;padding-left:18px;display:grid;gap:8px;font-size:13.5px;color:var(--ink-2)">
           <li>Each company’s data is isolated on the server. Sample mode never touches real company records.</li>
           <li>Passwords are stored hashed, sessions expire automatically when idle, and two-step verification (TOTP) is supported.</li>
           <li>Customer data is never used to train AI models, and AI never acts without human approval.</li>
           <li>Admins can export a user’s data (DSAR) or the full company workspace in open JSON format at any time.</li>
           <li>Formal legal review for Nigeria (NDPA) and each operating country is required before loading real customer data.</li>
         </ul>`,
      ],
      terms: [
        'Terms & honest limits',
        `<ul style="margin:0;padding-left:18px;display:grid;gap:8px;font-size:13.5px;color:var(--ink-2)">
           <li>All three sample cases use public annual-report figures as screening examples — not verified findings.</li>
           <li>No tool can promise a system is unhackable. Decision Layer uses layered security controls, audit logging, and separation of duties.</li>
           <li>An independent third-party security test should be completed before loading live production data.</li>
           <li>Every figure in Decision Layer is calculated by code from stored rows, never guessed.</li>
         </ul>`,
      ],
    };
    const [title, html] = content[kind] || content.help;
    showInfoModal(title, html);
  }

  async function openRulesLibraryModal() {
    showInfoModal('Country & industry rules library', `<p class="muted small">Loading rules library…</p>`);
    try {
      const res = await fetch('/api/public/rules-library');
      const data = await res.json();
      const rows = (data.countries || []).map(c => `
        <div class="pub-rule-card">
          <div class="spread" style="gap:8px;margin-bottom:6px">
            <strong>${esc(c.country)}</strong>
            <span class="badge badge-neutral">${esc(c.code)}</span>
          </div>
          <div class="small" style="color:var(--ink-2);margin-bottom:4px"><strong>Data protection:</strong> ${esc(c.dataProtection)}</div>
          <div class="small" style="color:var(--ink-2);margin-bottom:4px"><strong>Invoicing:</strong> ${esc(c.invoicing)}</div>
          <div class="small muted" style="margin-bottom:8px">${esc(c.retentionNote)}</div>
          <ul style="margin:0;padding-left:18px;font-size:12.5px;color:var(--ink-2)">
            ${(c.keyChecks || []).map(k => `<li>${esc(k)}</li>`).join('')}
          </ul>
          <div class="small" style="color:var(--warn);margin-top:8px;font-weight:500">${esc(c.status)}</div>
        </div>`).join('');
      showInfoModal(
        'Country & industry rules library',
        `<div class="alert alert-warn" style="margin-bottom:14px">${esc(data.disclaimer || '')}</div>
         <div style="display:grid;gap:12px">${rows}</div>`
      );
    } catch (e) {
      showInfoModal('Country & industry rules library', `<div class="alert alert-error">Could not load rules library right now.</div>`);
    }
  }

  function isSignedIn() {
    return !!(window.__DL && window.__DL.state && window.__DL.state.user);
  }

  function headerHtml(activePage) {
    const signedIn = isSignedIn();
    const langOpts = (I18N ? I18N.languages : [{ code: 'en', label: 'EN' }])
      .map(l => `<option value="${esc(l.code)}" ${(I18N && I18N.getLang() === l.code) ? 'selected' : ''}>${esc(l.label)}</option>`)
      .join('');
    return `
      <header class="pub-header">
        <a class="pub-brand" href="#/welcome" aria-label="${esc(t('brand'))}">
          <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#0d6e5c"/><path d="M8 21h3.5v3H8zm6-6h3.5v9H14zm6-6h3.5v15H20z" fill="#fff"/></svg>
          <span>${esc(t('brand'))}</span>
        </a>
        <nav class="pub-nav" aria-label="Primary">
          <a href="#pub-how" data-pub-scroll="pub-how">${esc(t('navHow'))}</a>
          <a href="#pub-samples" data-pub-scroll="pub-samples">${esc(t('navSamples'))}</a>
          <a href="#pub-trust" data-pub-scroll="pub-trust">${esc(t('navSecurity'))}</a>
          <button type="button" class="pub-nav-btn" id="pub-nav-rules">${esc(t('navRules'))}</button>
        </nav>
        <div class="pub-header-actions">
          <select id="pub-lang" class="pub-lang-select" aria-label="${esc(t('langLabel'))}">${langOpts}</select>
          <button type="button" class="icon-btn" id="pub-theme" aria-label="${esc(t('themeLabel'))}" title="${esc(t('themeLabel'))}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          </button>
          <a class="btn btn-primary btn-sm pub-signin-btn" href="${signedIn ? '#/home' : '#/login'}">${esc(signedIn ? 'Open workspace' : t('signIn'))}</a>
        </div>
      </header>`;
  }

  function footerHtml() {
    return `
      <footer class="pub-footer">
        <div class="pub-footer-inner">
          <div class="pub-footer-brand">
            <strong>${esc(t('brand'))}</strong>
            <span class="muted small">${esc(t('footerNote'))}</span>
          </div>
          <div class="pub-footer-links">
            <button type="button" data-legal="help">${esc(t('footerHelp'))}</button>
            <button type="button" data-legal="contact">${esc(t('footerContact'))}</button>
            <button type="button" data-legal="privacy">${esc(t('footerPrivacy'))}</button>
            <button type="button" data-legal="terms">${esc(t('footerTerms'))}</button>
            <button type="button" id="pub-foot-rules">${esc(t('footerRules'))}</button>
          </div>
        </div>
      </footer>`;
  }

  function wireChrome(root, onLangChange) {
    const langSel = $('#pub-lang', root);
    if (langSel && I18N) {
      langSel.onchange = () => {
        I18N.setLang(langSel.value);
        if (onLangChange) onLangChange();
      };
    }
    const themeBtn = $('#pub-theme', root);
    if (themeBtn) themeBtn.onclick = cycleTheme;
    const navRules = $('#pub-nav-rules', root);
    if (navRules) navRules.onclick = openRulesLibraryModal;
    const footRules = $('#pub-foot-rules', root);
    if (footRules) footRules.onclick = openRulesLibraryModal;
    $$('[data-legal]', root).forEach(b => {
      b.onclick = () => openLegalModal(b.getAttribute('data-legal'));
    });
    $$('[data-pub-scroll]', root).forEach(a => {
      a.onclick = (e) => {
        e.preventDefault();
        const target = $('#' + a.getAttribute('data-pub-scroll'), root);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else { location.hash = '#/welcome'; }
      };
    });
  }

  async function renderWelcome() {
    const root = $('#auth-root');
    const appRoot = $('#app-root');
    if (!root) return;
    if (appRoot) appRoot.hidden = true;
    const moreSheet = $('#more-sheet');
    if (moreSheet) moreSheet.hidden = true;
    root.hidden = false;
    root.className = 'pub-root';

    root.innerHTML = `
      ${headerHtml('welcome')}
      <main class="pub-main">
        <section class="pub-hero">
          <div class="pub-hero-copy">
            <p class="pub-eyebrow">${esc(t('heroEyebrow'))}</p>
            <h1 class="pub-hero-title">${esc(t('heroTitle'))}</h1>
            <p class="pub-hero-sub">${esc(t('heroSub'))}</p>
            <div class="pub-hero-ctas">
              <a class="btn btn-primary pub-cta" href="${isSignedIn() ? '#/home' : '#/login'}">${esc(isSignedIn() ? 'Open workspace' : t('signIn'))}</a>
              <button type="button" class="btn pub-cta" id="pub-see-sample">${esc(t('seeSample'))}</button>
            </div>
          </div>
          <div class="pub-hero-media">
            <img src="/assets/auth-hero.jpg" alt="Modern executive architectural atrium" referrerpolicy="no-referrer" loading="eager">
          </div>
        </section>

        <section class="pub-proof-strip" aria-label="${esc(t('proofRuleTitle'))}">
          <div class="pub-proof-item">
            <span class="pub-proof-label">${esc(t('moneyFound'))}</span>
            <span class="pub-proof-desc">Rule-based screening from uploaded data</span>
          </div>
          <div class="pub-proof-item">
            <span class="pub-proof-label">${esc(t('moneyApproved'))}</span>
            <span class="pub-proof-desc">Signed off by a separate executive</span>
          </div>
          <div class="pub-proof-item pub-proof-good">
            <span class="pub-proof-label">${esc(t('moneyReceived'))}</span>
            <span class="pub-proof-desc">Verified cash recorded in the ledger</span>
          </div>
          <p class="pub-proof-note">${esc(t('proofRuleNote'))}</p>
        </section>

        <section class="pub-section" id="pub-how">
          <div class="pub-section-head">
            <h2>${esc(t('howTitle'))}</h2>
            <p>${esc(t('howSub'))}</p>
          </div>
          <div class="pub-steps">
            <article class="pub-step">
              <span class="pub-step-num">01</span>
              <h3>${esc(t('step1Title'))}</h3>
              <p>${esc(t('step1Body'))}</p>
            </article>
            <article class="pub-step">
              <span class="pub-step-num">02</span>
              <h3>${esc(t('step2Title'))}</h3>
              <p>${esc(t('step2Body'))}</p>
            </article>
            <article class="pub-step">
              <span class="pub-step-num">03</span>
              <h3>${esc(t('step3Title'))}</h3>
              <p>${esc(t('step3Body'))}</p>
            </article>
          </div>
        </section>

        <section class="pub-section pub-section-alt">
          <div class="pub-section-head">
            <h2>${esc(t('whoTitle'))}</h2>
            <p>${esc(t('whoSub'))}</p>
          </div>
          <div class="pub-grid-4">
            <article class="pub-tile"><h3>${esc(t('roleFinance'))}</h3><p>${esc(t('roleFinanceBody'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('roleSales'))}</h3><p>${esc(t('roleSalesBody'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('roleOps'))}</h3><p>${esc(t('roleOpsBody'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('roleExec'))}</h3><p>${esc(t('roleExecBody'))}</p></article>
          </div>
        </section>

        <section class="pub-section" id="pub-samples">
          <div class="pub-section-head">
            <h2>${esc(t('samplesTitle'))}</h2>
            <p>${esc(t('samplesSub'))}</p>
          </div>
          <div class="pub-samples-grid" id="pub-samples-grid">
            <div class="skeleton skeleton-row"></div>
            <div class="skeleton skeleton-row"></div>
            <div class="skeleton skeleton-row"></div>
          </div>
        </section>

        <section class="pub-section pub-section-alt" id="pub-trust">
          <div class="pub-section-head">
            <h2>${esc(t('trustTitle'))}</h2>
            <p>${esc(t('trustSub'))}</p>
          </div>
          <div class="pub-grid-4">
            <article class="pub-tile"><h3>${esc(t('trust1Title'))}</h3><p>${esc(t('trust1Body'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('trust2Title'))}</h3><p>${esc(t('trust2Body'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('trust3Title'))}</h3><p>${esc(t('trust3Body'))}</p></article>
            <article class="pub-tile"><h3>${esc(t('trust4Title'))}</h3><p>${esc(t('trust4Body'))}</p></article>
          </div>
        </section>
      </main>
      ${footerHtml()}`;

    wireChrome(root, renderWelcome);

    let firstId = 1;
    const seeBtn = $('#pub-see-sample', root);
    if (seeBtn) seeBtn.onclick = () => { location.hash = `#/sample/${firstId}`; };

    try {
      const res = await fetch('/api/public/sample-cases');
      const data = await res.json();
      const cases = data.cases || [];
      if (cases.length) firstId = cases[0].id;
      const grid = $('#pub-samples-grid', root);
      if (!grid) return;
      grid.innerHTML = cases.map(c => `
        <article class="pub-sample-card" tabindex="0" role="link" data-sample-id="${Number(c.id)}">
          <div class="pub-sample-meta">
            <span class="pub-sample-flag">${esc(t('sampleTag'))}</span>
            <span aria-hidden="true">·</span>
            <span>${esc(c.stage)}</span>
            <span aria-hidden="true">·</span>
            <span>${esc(c.severity)}</span>
          </div>
          <h3>${esc(c.name)}</h3>
          <p class="muted small">${esc(c.summary || '')}</p>
          <div class="pub-sample-money">
            <div>
              <span>${esc(t('moneyFound'))}</span>
              <strong>${esc(fmtMoney(c.moneyFound, c.baseCurrency))}</strong>
            </div>
            <div>
              <span>${esc(t('moneyApproved'))}</span>
              <strong>${esc(fmtMoney(c.moneyApproved, c.baseCurrency))}</strong>
            </div>
            <div>
              <span>${esc(t('moneyReceived'))}</span>
              <strong class="good">${esc(fmtMoney(c.moneyReceived, c.baseCurrency))}</strong>
            </div>
          </div>
          <span class="pub-sample-link">${esc(t('openSample'))} →</span>
        </article>`).join('') || `<p class="muted">${esc(data.sampleNotice || 'No sample cases loaded yet.')}</p>`;

      $$('[data-sample-id]', grid).forEach(card => {
        const go = () => { location.hash = `#/sample/${card.getAttribute('data-sample-id')}`; };
        card.onclick = go;
        card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
      });
    } catch (_) {
      const grid = $('#pub-samples-grid', root);
      if (grid) grid.innerHTML = `<div class="alert alert-error">Could not load sample cases right now.</div>`;
    }
  }

  async function renderSampleExplorer(id, activeTab = 'overview', previewRole = 'executive') {
    const root = $('#auth-root');
    const appRoot = $('#app-root');
    if (!root) return;
    if (appRoot) appRoot.hidden = true;
    const moreSheet = $('#more-sheet');
    if (moreSheet) moreSheet.hidden = true;
    root.hidden = false;
    root.className = 'pub-root';

    root.innerHTML = `${headerHtml('sample')}<main class="pub-main pub-sample-main"><div class="skeleton skeleton-row"></div></main>${footerHtml()}`;
    wireChrome(root, () => renderSampleExplorer(id, activeTab, previewRole));

    let allCases = [];
    let data;
    try {
      const [listRes, caseRes] = await Promise.all([
        fetch('/api/public/sample-cases'),
        fetch(`/api/public/sample-cases/${encodeURIComponent(id)}`),
      ]);
      if (!caseRes.ok) throw new Error('Sample case not found.');
      const listJson = await listRes.json();
      allCases = listJson.cases || [];
      data = await caseRes.json();
    } catch (err) {
      const main = $('.pub-main', root);
      if (main) main.innerHTML = `<a class="small" href="#/welcome">${esc(t('backWelcome'))}</a><div class="alert alert-error" style="margin-top:16px">${esc(err.message)}</div>`;
      return;
    }

    const c = data.case;
    const stats = data.stats || {};
    const ccy = data.baseCurrency || 'NGN';
    const stages = data.stages || [];
    const curStageIdx = stages.indexOf(c.stage);

    const roleNotes = {
      executive: 'Executive view: focuses on money at stake, actions waiting for approval, and verified cash received.',
      analyst: 'Analyst view: focuses on flagged findings, rule explanations, supporting figures, and proposed actions.',
      department: 'Department view: focuses on approved tasks to execute — raw analytical findings are hidden when scoped.',
    };

    const tabs = [
      ['overview', t('tabOverview')],
      ['findings', `${t('tabFindings')} (${(data.findings || []).length})`],
      ['actions', `${t('tabActions')} (${(data.actions || []).length})`],
      ['ledger', `${t('tabLedger')} (${(data.ledger || []).length})`],
      ['team', `${t('tabTeam')} (${(data.team || []).length})`],
    ].filter(([k]) => !(previewRole === 'department' && k === 'findings'));

    const safeTab = tabs.some(([k]) => k === activeTab) ? activeTab : 'overview';

    let bodyHtml = '';
    if (safeTab === 'overview') {
      const chk = (data.closureChecklist && data.closureChecklist.items) || [];
      bodyHtml = `
        <div class="grid grid-2">
          <div class="card">
            <h3>Plain-language summary</h3>
            <p style="margin:6px 0 12px;color:var(--ink-2)">${esc(c.summary || '')}</p>
            <div class="alert alert-info" style="margin-bottom:0">${esc(data.separationOfDuties || '')}</div>
          </div>
          <div class="card">
            <h3>Closure checklist</h3>
            ${chk.map(i => `
              <div class="checklist-row">
                <span class="checklist-mark ${i.done ? 'done' : 'todo'}">${i.done ? '✓' : '○'}</span>
                <div><strong>${esc(i.label)}</strong><div class="muted small">${esc(i.detail || '')}</div></div>
              </div>`).join('')}
          </div>
        </div>`;
    } else if (safeTab === 'findings') {
      bodyHtml = `
        <div class="table-wrap"><table class="data cards">
          <thead><tr><th>Finding</th><th>Severity</th><th>Unit</th><th class="num">Amount</th><th>Status</th></tr></thead>
          <tbody>
            ${(data.findings || []).map(f => `
              <tr>
                <td data-label="Finding"><strong>${esc(f.title)}</strong><div class="small muted">${esc(f.explanation || '')}</div></td>
                <td data-label="Severity"><span class="badge badge-${f.severity === 'critical' || f.severity === 'high' ? 'bad' : 'warn'}">${esc(f.severity)}</span></td>
                <td data-label="Unit">${esc(f.unit || '—')}</td>
                <td data-label="Amount" class="num">${esc(fmtMoney(f.value_base || f.value, ccy))}</td>
                <td data-label="Status">${esc(f.status)}</td>
              </tr>`).join('') || `<tr><td colspan="5" class="empty-cell">No open findings in this sample case.</td></tr>`}
          </tbody>
        </table></div>`;
    } else if (safeTab === 'actions') {
      bodyHtml = `
        <div class="table-wrap"><table class="data cards">
          <thead><tr><th>Action</th><th>Status</th><th class="num">Expected</th><th class="num">Cash received</th></tr></thead>
          <tbody>
            ${(data.actions || []).map(a => `
              <tr>
                <td data-label="Action"><strong>${esc(a.title)}</strong><div class="small muted">${esc(a.description || '')}</div></td>
                <td data-label="Status"><span class="badge badge-${a.status === 'completed' ? 'good' : a.status === 'approved' ? 'info' : 'warn'}">${esc(a.status)}</span></td>
                <td data-label="Expected" class="num">${esc(fmtMoney(a.expected_base || a.expected_value, ccy))}</td>
                <td data-label="Cash received" class="num">${a.recovered_amount ? esc(fmtMoney(a.recovered_base || a.recovered_amount, ccy)) : '—'}</td>
              </tr>`).join('') || `<tr><td colspan="4" class="empty-cell">No actions proposed yet.</td></tr>`}
          </tbody>
        </table></div>`;
    } else if (safeTab === 'ledger') {
      bodyHtml = `
        <div class="table-wrap"><table class="data cards">
          <thead><tr><th>When</th><th>Decision</th><th>Actor</th><th>Summary</th><th class="num">Amount</th></tr></thead>
          <tbody>
            ${(data.ledger || []).map(l => `
              <tr>
                <td data-label="When" class="mono">${esc(String(l.ts || '').slice(0, 10))}</td>
                <td data-label="Decision">${esc(l.decision)}</td>
                <td data-label="Actor">${esc(l.actor_label || '—')}</td>
                <td data-label="Summary">${esc(l.summary || '')}</td>
                <td data-label="Amount" class="num">${l.amount ? esc(fmtMoney(l.amount_base || l.amount, ccy)) : '—'}</td>
              </tr>`).join('') || `<tr><td colspan="5" class="empty-cell">No ledger entries yet.</td></tr>`}
          </tbody>
        </table></div>`;
    } else if (safeTab === 'team') {
      bodyHtml = `
        <div class="card">
          <h3>Case team &amp; roles</h3>
          <p class="muted small" style="margin-top:0">Email addresses are omitted in the public preview.</p>
          ${(data.team || []).map(m => `
            <div class="evidence-row">
              <strong>${esc(m.name)}</strong>
              <span class="muted small">${esc(m.rolePlain)}${m.unit ? ' · ' + esc(m.unit) : ''}</span>
            </div>`).join('')}
        </div>`;
    }

    const main = $('.pub-main', root);
    main.innerHTML = `
      <div class="pub-sample-wrap">
        <div class="spread" style="margin-bottom:12px">
          <a class="small" href="#/welcome">${esc(t('backWelcome'))}</a>
          <a class="btn btn-primary btn-sm pub-signin-btn" href="${isSignedIn() ? '#/home' : '#/login'}">${esc(isSignedIn() ? 'Open workspace' : t('signIn'))}</a>
        </div>

        <div class="alert alert-warn">${esc(t('sampleBanner'))}</div>

        <div class="pub-case-switcher" role="tablist" aria-label="Sample cases">
          ${allCases.map(sc => `<button type="button" role="tab" data-switch-sample="${Number(sc.id)}" aria-selected="${Number(sc.id) === Number(c.id)}">${esc(sc.name)}</button>`).join('')}
        </div>

        <div class="spread" style="margin:14px 0 8px;align-items:flex-start">
          <div style="min-width:0">
            <h1 style="margin:0 0 6px">${esc(c.name)}</h1>
            <div class="pub-sample-meta">
              <span class="pub-sample-flag">${esc(t('sampleTag'))}</span>
              <span aria-hidden="true">·</span><span>${esc(c.stage)}</span>
              <span aria-hidden="true">·</span><span>${esc(c.severity)}</span>
              ${c.entity ? `<span aria-hidden="true">·</span><span>${esc(c.entity)}</span>` : ''}
            </div>
          </div>
          <div class="pub-role-switch" aria-label="${esc(t('roleViewLabel'))}">
            <span class="small muted">${esc(t('roleViewLabel'))}:</span>
            <select id="pub-role-select" style="width:auto;min-height:34px;padding:4px 10px;font-size:13px">
              <option value="executive" ${previewRole === 'executive' ? 'selected' : ''}>Executive</option>
              <option value="analyst" ${previewRole === 'analyst' ? 'selected' : ''}>Analyst</option>
              <option value="department" ${previewRole === 'department' ? 'selected' : ''}>Department</option>
            </select>
          </div>
        </div>

        <p class="small muted" style="margin:0 0 12px">${esc(roleNotes[previewRole])}</p>

        <div class="stage-bar">
          ${stages.map((st, idx) => `
            <span class="stage-pill ${idx < curStageIdx ? 'done' : idx === curStageIdx ? 'current' : 'todo'}">${esc(st)}</span>
            ${idx < stages.length - 1 ? '<span class="stage-arrow" aria-hidden="true">→</span>' : ''}`).join('')}
        </div>

        <div class="kpis" style="margin:16px 0">
          <div class="kpi warn"><div class="kpi-label">${esc(t('moneyFound'))}</div><div class="kpi-value">${esc(fmtMoney(stats.found || 0, ccy))}</div><div class="kpi-hint">Identified, not recovered</div></div>
          <div class="kpi"><div class="kpi-label">${esc(t('moneyApproved'))}</div><div class="kpi-value">${esc(fmtMoney(stats.approved || 0, ccy))}</div><div class="kpi-hint">Signed off for action</div></div>
          <div class="kpi good"><div class="kpi-label">${esc(t('moneyReceived'))}</div><div class="kpi-value">${esc(fmtMoney(stats.received || 0, ccy))}</div><div class="kpi-hint">Confirmed cash only</div></div>
        </div>

        <div class="tab-strip" role="tablist">
          ${tabs.map(([k, lbl]) => `<button type="button" role="tab" data-pub-tab="${k}" aria-selected="${safeTab === k}">${esc(lbl)}</button>`).join('')}
        </div>

        <div>${bodyHtml}</div>
      </div>`;

    $$('[data-switch-sample]', main).forEach(b => {
      b.onclick = () => { location.hash = `#/sample/${b.getAttribute('data-switch-sample')}`; };
    });
    $$('[data-pub-tab]', main).forEach(b => {
      b.onclick = () => renderSampleExplorer(c.id, b.getAttribute('data-pub-tab'), previewRole);
    });
    const rSel = $('#pub-role-select', main);
    if (rSel) rSel.onchange = () => renderSampleExplorer(c.id, safeTab, rSel.value);
  }

  function refreshAuthCta() {
    const signedIn = isSignedIn();
    const label = signedIn ? 'Open workspace' : t('signIn');
    const href = signedIn ? '#/home' : '#/login';
    $$('.pub-signin-btn, .pub-hero-ctas a.btn-primary').forEach(a => {
      a.setAttribute('href', href);
      a.textContent = label;
    });
  }

  window.WelcomeUI = { renderWelcome, renderSampleExplorer, openRulesLibraryModal, openLegalModal, refreshAuthCta };
})();
