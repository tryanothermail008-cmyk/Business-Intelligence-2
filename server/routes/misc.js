'use strict';
/**
 * Home feed ("what needs my attention today"), global search, glossary,
 * placeholder endpoints for later phases (clearly marked, never fake data).
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const { getDb } = require('../db');
const { requireAuth } = require('../rbac');
const { dataHealth, aggregate, parseFilters, fmtMoney } = require('../metrics');
const { getFindingsSummary } = require('../detect');
const { evaluateAll } = require('../alerts');

const router = express.Router();
router.use(requireAuth);

/* ---- Home: attention items, computed from real state ---- */
router.get('/home', (req, res) => {
  const db = getDb();
  const items = [];

  // 1. datasets waiting for mapping / cleaning / import
  const pending = db.prepare(`
    SELECT id, name, kind, status, row_count FROM datasets
    WHERE company_id = ? AND status IN ('uploaded','mapped','cleaned')
    ORDER BY created_at
  `).all(req.user.companyId);
  for (const d of pending) {
    const step = d.status === 'uploaded' ? 'map its columns'
      : d.status === 'mapped' ? 'run the data-quality checks'
      : 'review flagged rows and import';
    items.push({
      id: 'ds-' + d.id, severity: 'high', icon: 'upload',
      title: `"${d.name}" is waiting for you`,
      body: `${d.row_count.toLocaleString()} rows uploaded. Next step: ${step}.`,
      cta: { label: 'Open dataset', href: `#/data/${d.id}` },
      category: 'setup',
    });
  }

  // 2. data-quality issues on active data
  const health = dataHealth(req.user.companyId);
  if (!health.insufficient && (health.flagged > 0 || health.excluded > 0)) {
    items.push({
      id: 'dq', severity: 'medium', icon: 'alert',
      title: `${health.flagged} rows carry data-quality flags`,
      body: `${health.excluded} rows are excluded from dashboards (duplicates, missing or invalid values). Review them so your numbers stay trustworthy.`,
      cta: { label: 'Open Data Health', href: '#/dashboards/data-health' },
      category: 'data',
    });
  }

  // 3. first-run guided setup
  if (health.insufficient) {
    items.push({
      id: 'setup', severity: 'high', icon: 'rocket',
      title: 'Finish guided setup',
      body: 'Upload contracts, invoices and payments (or load the clearly-labelled sample data), map columns, check quality, then view your first dashboard.',
      cta: { label: 'Start setup', href: '#/data' },
      category: 'setup',
    });
  }

  // 4. security nudge
  if (!req.user.mfaEnabled) {
    items.push({
      id: 'mfa', severity: 'low', icon: 'shield',
      title: 'Turn on two-factor authentication',
      body: 'Add a second sign-in step to protect your account. It takes about a minute.',
      cta: { label: 'Secure my account', href: '#/profile' },
      category: 'security',
    });
  }

  // 5. department scope note
  if (req.user.role === 'department' && req.user.businessUnit) {
    items.push({
      id: 'scope', severity: 'info', icon: 'info',
      title: `Your view is scoped to ${req.user.businessUnit}`,
      body: 'Role and business-unit limits are applied on the server, on every request.',
      cta: { label: 'See my dashboard', href: '#/dashboards/department' },
      category: 'security',
    });
  }

  // 6. leakage findings (Phase 2)
  let fsum = null;
  try { fsum = getFindingsSummary(req.user.companyId, req.user); } catch (e) { fsum = null; }
  if (fsum) {
    if (fsum.lastRun && fsum.dataChangedSinceRun) {
      items.push({
        id: 'detect-stale', severity: 'medium', icon: 'alert',
        title: 'Data changed since the last detection run',
        body: 'New or updated data has arrived. Run detection again so findings reflect the latest rows.',
        cta: { label: 'Open Findings', href: '#/findings' },
        category: 'findings',
      });
    } else if (!fsum.lastRun && !health.insufficient) {
      items.push({
        id: 'detect-none', severity: 'medium', icon: 'rocket',
        title: 'Run leakage detection',
        body: 'Your data is imported but no rules have run yet. Detection scans for overdue invoices, discounts below customer norms, contract gaps and more.',
        cta: { label: 'Run detection', href: '#/findings' },
        category: 'findings',
      });
    } else if (fsum.criticalHigh > 0) {
      items.push({
        id: 'findings-ch', severity: 'high', icon: 'alert',
        title: `${fsum.criticalHigh} critical/high finding${fsum.criticalHigh === 1 ? '' : 's'} need review`,
        body: `${fsum.identifiedCount} open finding(s) identify ${fmtMoney(fsum.identified, process.env.BASE_CURRENCY || 'NGN')} (rule-based, not yet recovered). Review the top ones and dismiss false positives with a reason.`,
        cta: { label: 'Open Findings', href: '#/findings' },
        category: 'findings',
      });
    }
  }

  // 4. actions waiting for approval / in flight (Phase 3)
  const awaitingActions = db.prepare(`
    SELECT COUNT(*) AS n FROM actions WHERE company_id = ? AND status = 'proposed'
  `).get(req.user.companyId).n;
  if (awaitingActions > 0) {
    const canApprove = ['admin', 'executive'].includes(req.user.role);
    items.push({
      id: 'actions-approve', severity: canApprove ? 'high' : 'medium', icon: 'shield',
      title: canApprove
        ? `${awaitingActions} action proposal${awaitingActions === 1 ? ' awaits' : 's await'} your approval`
        : `${awaitingActions} action proposal${awaitingActions === 1 ? ' awaits' : 's await'} approval`,
      body: 'Nothing is ever executed without approval. Review the proposal, check the expected value, then approve or reject with a note - every decision is recorded in the Decision Ledger.',
      cta: { label: 'Open Actions', href: '#/actions' },
      category: 'actions',
    });
  }

  // 7. active alerts (Phase 4) - at most two, highest severity first
  let alertEv = null;
  try { alertEv = evaluateAll(req.user.companyId, req.user); } catch (e) { alertEv = null; }
  if (alertEv && alertEv.active.length > 0) {
    const top = alertEv.active.slice(0, 2);
    for (const a of top) {
      items.push({
        id: 'alert-' + a.code, severity: a.severity === 'low' ? 'medium' : a.severity, icon: 'alert',
        title: `Alert: ${a.label}`,
        body: `${a.display}. ${a.detail} Thresholds are configurable on the Alerts page.`,
        cta: { label: 'Open Alerts', href: '#/alerts' },
        category: 'alerts',
      });
    }
    if (alertEv.active.length > 2) {
      items.push({
        id: 'alert-more', severity: 'info', icon: 'info',
        title: `${alertEv.active.length} alerts are active`,
        body: 'Review them on the Alerts page - each one shows the computed value against its threshold.',
        cta: { label: 'Open Alerts', href: '#/alerts' },
        category: 'alerts',
      });
    }
  }

  const baseCurrency = req.user.baseCurrency || process.env.BASE_CURRENCY || 'NGN';
  let quick = null;
  if (!health.insufficient) {
    const a = aggregate(req.user.companyId, parseFilters({}, req.user));
    quick = [
      { label: 'Money customers owe us', value: fmtMoney(a.outstandingBase, baseCurrency), tone: a.outstandingBase > 0 ? 'warn' : 'good' },
      { label: 'Overdue invoices', value: fmtMoney(a.overdueBase, baseCurrency), tone: a.overdueCount ? 'bad' : 'good' },
      { label: 'Collection rate', value: a.collectionRate === null ? 'n/a' : a.collectionRate + '%' },
      { label: 'Data quality score', value: health.score + ' / 100', tone: health.score >= 80 ? 'good' : 'warn' },
    ];
    if (fsum && fsum.lastRun) {
      quick.push({
        label: 'Money we may be losing',
        value: fmtMoney(fsum.identified, baseCurrency),
        hint: `${fsum.identifiedCount} open finding(s) — identified, not yet recovered`,
        tone: fsum.identified > 0 ? 'bad' : 'good',
      });
    }
    if (fsum && fsum.completedCount > 0 && quick.length < 6) {
      quick.push({
        label: 'Money received',
        value: fmtMoney(fsum.recovered, baseCurrency),
        hint: `from ${fsum.completedCount} completed action(s) — kept separate from estimates`,
        tone: fsum.recovered > 0 ? 'good' : '',
      });
    }
  }

  // Case-first home data (Page 5): Waiting on me, recent cases, separated money summary
  const { visibleCaseIds, caseStats, computeWaiting, caseRoleFor } = require('../cases');
  const vIds = visibleCaseIds(db, req.user);
  let waitingCases = [];
  let recentCases = [];
  const moneySummary = { identified: 0, approved: 0, received: 0, baseCurrency };
  if (vIds.length) {
    const ph = vIds.map(() => '?').join(',');
    const cRows = db.prepare(`SELECT * FROM cases WHERE id IN (${ph}) ORDER BY updated_at DESC`).all(...vIds);
    const enriched = cRows.map(c => {
      const stats = caseStats(db, c);
      const role = caseRoleFor(db, c, req.user);
      const waiting = computeWaiting(db, c, req.user, role);
      moneySummary.identified += Number(stats.found || 0);
      moneySummary.approved += Number(stats.approved || 0);
      moneySummary.received += Number(stats.received || 0);
      return {
        id: c.id, name: c.name, stage: c.stage, severity: c.severity,
        sample: !!c.sample_label, dueDate: c.due_date || null, updatedAt: c.updated_at,
        moneyAtRisk: stats.found, moneyApproved: stats.approved, moneyReceived: stats.received,
        waiting,
      };
    });
    waitingCases = enriched.filter(c => c.waiting && c.waiting.waiting).slice(0, 5);
    recentCases = enriched.slice(0, 4);
  }

  const sortedItems = items.sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2, info: 3 };
    return rank[a.severity] - rank[b.severity];
  });
  const roleHeadline = {
    executive: 'Your executive briefing — approvals pending and verified money received.',
    analyst: 'Your analyst desk — data quality checks, open findings, and active cases.',
    department: `Your team queue${req.user.businessUnit ? ' for ' + req.user.businessUnit : ''} — assigned work and updates.`,
    admin: 'Workspace overview — cases, security health, and items waiting for action.',
  }[req.user.role] || 'Everything here is computed from your data.';

  res.json({
    items: sortedItems,
    topThree: sortedItems.slice(0, 3),
    waitingCases,
    recentCases,
    moneySummary,
    roleHeadline,
    canCreateCase: ['admin', 'analyst'].includes(req.user.role),
    quick,
    phaseNote: 'Identified, approved, and cash received are always kept separate so estimates never count as results.',
    activeAlerts: alertEv ? alertEv.active.length : 0,
  });
});

/* ---- clearly-labelled sample files for guided setup / re-runs ---- */
router.get('/samples', (req, res) => {
  const dir = require('../paths').SAMPLES_DIR;
  if (!fs.existsSync(dir)) return res.json({ samples: [] });
  const files = fs.readdirSync(dir).filter(f => f.toUpperCase().startsWith('SAMPLE_') && /\.(csv|xlsx)$/i.test(f));
  res.json({
    samples: files.map(f => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, sizeBytes: st.size };
    }),
    note: 'These are SAMPLE files with generated data - clearly labelled, not real customer records.',
  });
});

router.get('/samples/:name', (req, res) => {
  const name = path.basename(String(req.params.name)); // strip any path
  if (!name.toUpperCase().startsWith('SAMPLE_') || !/^[\w.-]+$/.test(name)) {
    return res.status(400).json({ error: 'Unknown sample file.' });
  }
  const dir = require('../paths').SAMPLES_DIR;
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'Sample file not found. Run npm run seed.' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(fs.readFileSync(file, 'utf8'));
});

/* ---- global search (datasets, pages, users for admins) ---- */
router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q.length < 2) return res.json({ results: [] });
  const db = getDb();
  const results = [];

  const pages = [
    { title: 'Cases', href: '#/cases', keywords: 'cases case list case workspace team stage approval waiting' },
    { title: 'Portfolio', href: '#/portfolio', keywords: 'portfolio all cases summary totals' },
    { title: 'Home', href: '#/home', keywords: 'home attention setup what needs my attention' },
    { title: 'Findings', href: '#/findings', keywords: 'findings leakage detect rules overdue discount contract evidence' },
    { title: 'Executive dashboard', href: '#/dashboards/executive', keywords: 'dashboard executive kpi revenue' },
    { title: 'Finance dashboard', href: '#/dashboards/finance', keywords: 'finance invoices outstanding overdue' },
    { title: 'Operations dashboard', href: '#/dashboards/operations', keywords: 'operations contracts on time' },
    { title: 'Department dashboard', href: '#/dashboards/department', keywords: 'department unit my' },
    { title: 'Data Health', href: '#/dashboards/data-health', keywords: 'data health quality duplicates missing' },
    { title: 'Profile & security', href: '#/profile', keywords: 'profile password extra sign-in check mfa two factor sessions devices' },
    { title: 'Settings', href: '#/settings', keywords: 'settings appearance theme notifications privacy language help' },
    { title: 'Findings', href: '#/findings', keywords: 'findings leakage rules explain' },
    { title: 'Actions & approvals', href: '#/actions', keywords: 'actions approvals approve reject recover workflow' },
    { title: 'Stakeholder report', href: '#/reports', keywords: 'report stakeholder outcomes approved recovered' },
    { title: 'Decision Ledger', href: '#/reports', keywords: 'ledger decisions hash chained tamper evident' },
    { title: 'Ask (Phase 4)', href: '#/ask', keywords: 'ask chat question' },
  ];
  if (['admin', 'analyst'].includes(req.user.role)) {
    // Only offer pages these roles may open - the server 403s the rest.
    pages.push(
      { title: 'Data & uploads', href: '#/data', keywords: 'data upload csv excel map clean import' },
      { title: 'Company screening', href: '#/screening', keywords: 'screening company risk ranking receivables collection cwg scoa transcorp scenarios' },
    );
  }
  if (req.user.role === 'admin') {
    pages.push(
      { title: 'Admin: users', href: '#/admin/users', keywords: 'admin users roles' },
      { title: 'Admin: metrics', href: '#/admin/metrics', keywords: 'admin metric definitions' },
      { title: 'Admin: history of who did what', href: '#/admin/audit', keywords: 'admin audit log history who did what tamper' },
      { title: 'Admin: security', href: '#/admin/security', keywords: 'admin security settings retention backup' },
      { title: 'Admin: who can see and do what', href: '#/admin/matrix', keywords: 'admin access table roles permissions case matrix' },
    );
  }
  for (const p of pages) {
    if ((p.title + ' ' + p.keywords).toLowerCase().includes(q)) {
      results.push({ type: 'page', title: p.title, href: p.href });
    }
  }

  const ds = db.prepare(`
    SELECT id, name, kind, status FROM datasets
    WHERE company_id = ? AND (LOWER(name) LIKE ? OR LOWER(filename) LIKE ?)
    LIMIT 8
  `).all(req.user.companyId, `%${q}%`, `%${q}%`);
  for (const d of ds) {
    results.push({ type: 'dataset', title: d.name, subtitle: d.status, href: `#/data/${d.id}` });
  }

  if (req.user.role === 'admin') {
    const us = db.prepare(`
      SELECT id, name, email, role FROM users
      WHERE company_id = ? AND (LOWER(name) LIKE ? OR LOWER(email) LIKE ?)
      LIMIT 8
    `).all(req.user.companyId, `%${q}%`, `%${q}%`);
    for (const u of us) {
      results.push({ type: 'user', title: u.name, subtitle: u.email, href: '#/admin/users' });
    }
  }
  res.json({ results: results.slice(0, 20) });
});

/* ---- glossary tooltips ---- */
router.get('/glossary', (req, res) => {
  res.json({
    terms: [
      { term: 'Outstanding', def: 'Invoiced amount not yet matched to a payment.' },
      { term: 'Overdue', def: 'Outstanding invoices whose due date has passed (today\'s date, computed by the server).' },
      { term: 'Collection rate', def: 'Collected divided by invoiced, for the selected period.' },
      { term: 'Business unit', def: 'The organisational slice you belong to (e.g. Lagos Operations). Department users only ever see their own.' },
      { term: 'Sample data', def: 'Clearly-labelled demonstration data. Not real customer records.' },
      { term: 'Money customers owe us', def: 'What used to be called receivables: invoices we have sent but not been paid for yet.' },
      { term: 'Work done but not yet billed', def: 'What used to be called contract assets: work completed but the invoice has not been raised yet.' },
      { term: 'Money we may not get back', def: 'What used to be called impairment or expected credit loss: the part of what customers owe that might never be collected.' },
      { term: 'Money we may be losing', def: 'What used to be called revenue leakage: found from data — not proven, not recovered.' },
      { term: 'Matching our records', def: 'What used to be called reconciliation: checking that two sets of numbers agree.' },
      { term: 'History of who did what', def: 'What used to be called the audit log: a tamper-evident record of sign-ins, views, exports and changes.' },
      { term: 'Extra sign-in check', def: 'What used to be called MFA or two-factor: a 6-digit code from an authenticator app at sign-in.' },
      { term: 'Who can see and do what', def: 'What used to be called RBAC or permissions: the roles and rules that decide each person\'s access.' },
      { term: 'Something unusual', def: 'What used to be called an anomaly: a pattern that differs from what we usually see.' },
      { term: 'Found vs received', def: '“Found” is money we may be losing, identified from data. “Received” is cash confirmed with proof and a second check. They are never mixed.' },
      { term: 'FX rate', def: 'Conversion rate to the company base currency. Sample reference data, shown with its date.' },
      { term: 'Excluded row', def: 'A row kept for evidence but left out of dashboard figures on purpose (duplicate, missing or invalid values).' },
      { term: 'Headline figure', def: 'One of the six numbers shown at the top of a dashboard. Every one is calculated by code from your rows.' },
    ],
  });
});

/* ---- phases 2-4: honest placeholders (no invented numbers) ---- */
router.get('/phase-status', (req, res) => {
  res.json({
    phases: [
      { n: 1, title: 'Secure foundation', status: 'live', includes: 'Login, MFA, roles, data isolation, audit log, upload, cleaning, first dashboards' },
      { n: 2, title: 'Leakage detection', status: 'live', includes: 'Leakage rules, findings with value/severity/source rows, plain-language explanations' },
      { n: 3, title: 'Decisions & proof', status: 'live', includes: 'Actions with mandatory approvals, Decision Ledger, Stakeholder Report with outcomes' },
      { n: 4, title: 'Intelligence & alerts', status: 'live', includes: 'Ask with row citations, cash-flow forecasting, what-if scenarios, alerts, scheduled email digests (outbox)' },
    ],
  });
});

/* ---- user preferences: language, display currency, notifications, recents ---- */
router.get('/preferences', (req, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(req.user.id);
  const fxRows = db.prepare('SELECT currency, rate_to_base, as_of FROM fx_rates ORDER BY currency').all();
  const baseCurrency = req.user.baseCurrency || process.env.BASE_CURRENCY || 'NGN';
  const defaultNotifications = {
    inApp: true, mentions: true, handoffs: true, stageChanges: true,
    approvals: true, securityAlerts: true, digests: true,
  };
  let notifications = defaultNotifications;
  let recents = [];
  if (row) {
    try { notifications = { ...defaultNotifications, ...JSON.parse(row.notifications_json || '{}') }; } catch (_) {}
    try { recents = JSON.parse(row.recents_json || '[]'); } catch (_) {}
  }
  res.json({
    language: row ? row.language : 'en',
    displayCurrency: row ? row.display_currency : baseCurrency,
    baseCurrency,
    availableCurrencies: [
      { code: baseCurrency, rateToBase: 1, asOf: 'base' },
      ...fxRows.map(f => ({ code: f.currency, rateToBase: f.rate_to_base, asOf: f.as_of })),
    ],
    notifications,
    recents: Array.isArray(recents) ? recents.slice(0, 8) : [],
  });
});

router.put('/preferences', (req, res) => {
  const db = getDb();
  const b = req.body || {};
  const existing = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(req.user.id);
  const baseCurrency = req.user.baseCurrency || process.env.BASE_CURRENCY || 'NGN';
  const language = ['en', 'fr', 'pt', 'es', 'ar'].includes(b.language) ? b.language : (existing ? existing.language : 'en');
  const fxCodes = new Set([baseCurrency, ...db.prepare('SELECT currency FROM fx_rates').all().map(r => r.currency)]);
  const requestedCcy = String(b.displayCurrency || '').toUpperCase();
  const displayCurrency = fxCodes.has(requestedCcy) ? requestedCcy : (existing ? existing.display_currency : baseCurrency);
  let curNotif = { inApp: true, mentions: true, handoffs: true, stageChanges: true, approvals: true, securityAlerts: true, digests: true };
  if (existing) {
    try { curNotif = { ...curNotif, ...JSON.parse(existing.notifications_json || '{}') }; } catch (_) {}
  }
  if (b.notifications && typeof b.notifications === 'object') {
    for (const k of Object.keys(curNotif)) {
      if (b.notifications[k] !== undefined) curNotif[k] = !!b.notifications[k];
    }
  }
  const curRecents = existing ? (existing.recents_json || '[]') : '[]';
  const ts = new Date().toISOString();
  db.prepare(`
    INSERT INTO user_preferences (user_id, company_id, language, display_currency, notifications_json, recents_json, updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET
      language = excluded.language,
      display_currency = excluded.display_currency,
      notifications_json = excluded.notifications_json,
      updated_at = excluded.updated_at
  `).run(req.user.id, req.user.companyId, language, displayCurrency, JSON.stringify(curNotif), curRecents, ts);
  res.json({ ok: true, language, displayCurrency, notifications: curNotif, message: 'Preferences saved.' });
});

router.post('/preferences/recent', (req, res) => {
  const db = getDb();
  const b = req.body || {};
  const href = String(b.href || '').trim().slice(0, 120);
  const title = String(b.title || '').trim().slice(0, 120);
  const type = String(b.type || 'page').trim().slice(0, 20);
  if (!href.startsWith('#/') || !title) return res.json({ ok: false });
  const existing = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(req.user.id);
  let recents = [];
  if (existing) { try { recents = JSON.parse(existing.recents_json || '[]'); } catch (_) { recents = []; } }
  recents = [{ href, title, type, at: new Date().toISOString() }, ...recents.filter(r => r && r.href !== href)].slice(0, 8);
  const baseCurrency = req.user.baseCurrency || process.env.BASE_CURRENCY || 'NGN';
  db.prepare(`
    INSERT INTO user_preferences (user_id, company_id, language, display_currency, notifications_json, recents_json, updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET recents_json = excluded.recents_json, updated_at = excluded.updated_at
  `).run(req.user.id, req.user.companyId, existing ? existing.language : 'en',
    existing ? existing.display_currency : baseCurrency,
    existing ? existing.notifications_json : '{}', JSON.stringify(recents), new Date().toISOString());
  res.json({ ok: true, recents });
});

module.exports = router;
