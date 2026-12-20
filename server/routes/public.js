'use strict';
/**
 * Public read-only endpoints for the welcome page and no-account sample case explorer.
 * Strictly isolated: ONLY exposes explicitly flagged sample cases (kind = 'sample')
 * belonging to the demo company (slug = 'aurora-demo', is_sample = 1).
 * Never exposes real company data, user emails, password hashes, or tokens.
 */
const express = require('express');
const { getDb } = require('../db');
const { caseStats, STAGES, ROLE_PLAIN, closureChecklist } = require('../cases');

const router = express.Router();

const RULES_LIBRARY = [
  {
    country: 'Nigeria',
    code: 'NG',
    dataProtection: 'Nigeria Data Protection Act (NDPA) 2023',
    invoicing: 'FIRS e-invoicing & Finance Act VAT compliance notes',
    retentionNote: 'Typical commercial record retention: 6–7 years (confirm with local counsel).',
    keyChecks: [
      'Consent or legitimate basis documented for customer billing records',
      'Separate duties for invoice adjustment, approval, and receipt posting',
      'Data residency option planned for regulated banking and telecom firms',
    ],
    status: 'Reference guidance — legal review required before pilot',
  },
  {
    country: 'United Kingdom',
    code: 'GB',
    dataProtection: 'UK GDPR & Data Protection Act 2018',
    invoicing: 'HMRC VAT invoicing & Late Payment of Commercial Debts Act',
    retentionNote: 'Standard VAT & company accounting records: 6 years minimum.',
    keyChecks: [
      'Statutory interest and penalty checks on overdue commercial invoices',
      'Documented DSAR response path and audit-ready export log',
      'Clear distinction between disputed receivables and confirmed bad debt',
    ],
    status: 'Reference guidance — legal review required before pilot',
  },
  {
    country: 'European Union',
    code: 'EU',
    dataProtection: 'GDPR (EU 2016/679)',
    invoicing: 'EU VAT Directive & Late Payment Directive 2011/7/EU',
    retentionNote: 'Member-state rules vary (commonly 6–10 years for tax invoices).',
    keyChecks: [
      'Strict regional hosting option and documented data-processing agreement',
      'Data minimization: no unnecessary personal identifiers in analysis tabs',
      'Multi-language notices (English, French, Spanish, Portuguese supported)',
    ],
    status: 'Reference guidance — legal review required before pilot',
  },
  {
    country: 'United States',
    code: 'US',
    dataProtection: 'State privacy laws (e.g. CCPA/CPRA where applicable)',
    invoicing: 'ASC 606 revenue recognition & SOX internal control concepts',
    retentionNote: 'Audit and financial records commonly retained 7 years.',
    keyChecks: [
      'Strict separation of duties: proposer cannot approve or confirm cash',
      'Immutable, hash-linked Decision Ledger for approval traceability',
      'Unbilled work tracked separately from recognized cash collections',
    ],
    status: 'Reference guidance — legal review required before pilot',
  },
  {
    country: 'South Africa',
    code: 'ZA',
    dataProtection: 'Protection of Personal Information Act (POPIA)',
    invoicing: 'SARS VAT Act tax-invoice & credit-note requirements',
    retentionNote: 'Tax and accounting records generally retained 5 years.',
    keyChecks: [
      'Credit notes linked directly to approved policy exceptions',
      'Cross-border transfer controls documented with responsible party',
      'Role-scoped visibility by business unit enforced on the server',
    ],
    status: 'Reference guidance — legal review required before pilot',
  },
];

function getSampleCompany(db) {
  return db.prepare('SELECT id, name, slug, base_currency FROM companies WHERE slug = ? AND is_sample = 1')
    .get('aurora-demo');
}

router.get('/sample-cases', (req, res) => {
  const db = getDb();
  const co = getSampleCompany(db);
  if (!co) return res.json({ cases: [], baseCurrency: 'NGN', sampleNotice: 'No sample cases available.' });

  const rows = db.prepare(`
    SELECT * FROM cases
    WHERE company_id = ? AND kind = 'sample' AND sample_label IS NOT NULL
    ORDER BY id ASC LIMIT 6
  `).all(co.id);

  const cases = rows.map(c => {
    const stats = caseStats(db, c);
    return {
      id: c.id,
      name: c.name,
      summary: c.summary,
      stage: c.stage,
      severity: c.severity,
      entity: c.entity_code || null,
      dueDate: c.due_date || null,
      sampleLabel: c.sample_label,
      baseCurrency: co.base_currency || 'NGN',
      moneyFound: stats.found,
      moneyApproved: stats.approved,
      moneyReceived: stats.received,
      openFindings: stats.openFindings,
      updatedAt: c.updated_at,
    };
  });

  res.json({
    cases,
    companyName: co.name,
    baseCurrency: co.base_currency || 'NGN',
    stages: STAGES,
    sampleNotice: 'These three sample cases use public annual-report figures to show how Decision Layer works. No account is needed, and sample data never touches real company records.',
  });
});

router.get('/sample-cases/:id', (req, res) => {
  const db = getDb();
  const cid = Number(req.params.id);
  if (!Number.isInteger(cid) || cid <= 0) {
    return res.status(404).json({ error: 'Sample case not found.' });
  }
  const co = getSampleCompany(db);
  if (!co) return res.status(404).json({ error: 'Sample case not found.' });

  const c = db.prepare(`
    SELECT * FROM cases
    WHERE id = ? AND company_id = ? AND kind = 'sample' AND sample_label IS NOT NULL
  `).get(cid, co.id);
  if (!c) return res.status(404).json({ error: 'Sample case not found.' });

  const stats = caseStats(db, c);
  const findings = db.prepare(`
    SELECT id, rule_code, title, severity, value, currency, value_base, status, explanation, unit, first_detected_at
    FROM findings WHERE case_id = ? AND company_id = ?
    ORDER BY COALESCE(value_base, value) DESC LIMIT 20
  `).all(c.id, co.id);

  const actions = db.prepare(`
    SELECT id, title, description, status, expected_value, currency, expected_base,
           recovered_amount, recovered_currency, recovered_base, unit, proposed_at, approved_at, completed_at
    FROM actions WHERE case_id = ? AND company_id = ?
    ORDER BY id DESC LIMIT 20
  `).all(c.id, co.id);

  const ledger = db.prepare(`
    SELECT id, ts, actor_label, decision, summary, amount, currency, amount_base
    FROM ledger WHERE case_id = ? AND company_id = ?
    ORDER BY id DESC LIMIT 20
  `).all(c.id, co.id);

  // Safe team preview: role and display name only — never emails or internal auth metadata.
  const team = db.prepare(`
    SELECT u.name, cm.case_role, cm.business_unit
    FROM case_members cm JOIN users u ON u.id = cm.user_id
    WHERE cm.case_id = ?
    ORDER BY CASE cm.case_role
      WHEN 'admin' THEN 0 WHEN 'analyst' THEN 1 WHEN 'executive' THEN 2 ELSE 3 END, u.name
  `).all(c.id).map(m => ({
    name: m.name,
    role: m.case_role,
    rolePlain: ROLE_PLAIN[m.case_role] || m.case_role,
    unit: m.business_unit || null,
  }));

  const checklist = closureChecklist(db, c);

  res.json({
    sample: true,
    companyName: co.name,
    baseCurrency: co.base_currency || 'NGN',
    stages: STAGES,
    case: {
      id: c.id,
      name: c.name,
      summary: c.summary,
      stage: c.stage,
      severity: c.severity,
      entity: c.entity_code || null,
      dueDate: c.due_date || null,
      sampleLabel: c.sample_label,
      updatedAt: c.updated_at,
    },
    stats,
    findings,
    actions,
    ledger,
    team,
    closureChecklist: checklist,
    separationOfDuties: 'The person who proposes an action cannot approve it, and the person who approves cannot mark the money as received.',
  });
});

router.get('/rules-library', (req, res) => {
  res.json({
    updatedAt: '2026-12-20',
    disclaimer: 'Reference checklists only — not legal advice. Every country ruleset requires formal review by qualified local counsel before loading real customer data.',
    countries: RULES_LIBRARY,
  });
});

module.exports = router;
