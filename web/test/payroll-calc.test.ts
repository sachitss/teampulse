import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annualTaxPaisa, marginalRateBp, type TaxSlab } from '../lib/payroll/tax.ts';
import { calculateLine, type LineInput } from '../lib/payroll/calc.ts';

// Nepal FY 2083/84 single-assessee slabs from the demo data (annual, in paisa).
const SLABS: TaxSlab[] = [
  { band: 1, lower_paisa: 0, upper_paisa: 100_000_000, rate_bp: 100, is_sst_band: true },
  { band: 2, lower_paisa: 100_000_000, upper_paisa: 150_000_000, rate_bp: 1000, is_sst_band: false },
  { band: 3, lower_paisa: 150_000_000, upper_paisa: 250_000_000, rate_bp: 2000, is_sst_band: false },
  { band: 4, lower_paisa: 250_000_000, upper_paisa: 400_000_000, rate_bp: 2700, is_sst_band: false },
  { band: 5, lower_paisa: 400_000_000, upper_paisa: null, rate_bp: 2900, is_sst_band: false },
];

const RULES = {
  ssf_employee_rate_bp: 1100,
  ssf_employer_rate_bp: 2000,
  sst_waived_for_ssf: true,
  festival_allowance_months: 1,
  festival_allowance_bs_month: 6,
  overtime_multiplier: 1.5,
  daily_hours_limit: 8,
};

// ---------------------------------------------------------------------------
// Tax slabs
// ---------------------------------------------------------------------------
test('tax: below the first ceiling, SST (1%) applies when not waived, 0 when waived', () => {
  // Assessable NPR 8,00,000 = 80,000,000 paisa, entirely within band 1.
  assert.equal(annualTaxPaisa(80_000_000, SLABS, { sstWaived: false }), 800_000); // 1% = NPR 8,000
  assert.equal(annualTaxPaisa(80_000_000, SLABS, { sstWaived: true }), 0); // SSF member: SST waived
});

test('tax: a middle income sums band by band', () => {
  // Assessable NPR 20,00,000 = 200,000,000 paisa (an SSF member, SST waived):
  // band1 0–10,00,000 @0% = 0; band2 10,00,000–15,00,000 @10% = 50,000; band3 15,00,000–20,00,000 @20% = 1,00,000.
  // Total NPR 1,50,000 = 15,000,000 paisa.
  assert.equal(annualTaxPaisa(200_000_000, SLABS, { sstWaived: true }), 15_000_000);
});

test('tax: top open-ended band applies above the last threshold', () => {
  // NPR 50,00,000 = 500,000,000 paisa, SST waived:
  // b2 50,000 + b3 2,00,000 + b4 (25–40L)=15L@27%=4,05,000 + b5 (40–50L)=10L@29%=2,90,000
  // = 50,000+200,000+405,000+290,000 = NPR 9,45,000 = 94,500,000 paisa.
  assert.equal(annualTaxPaisa(500_000_000, SLABS, { sstWaived: true }), 94_500_000);
});

test('tax: zero and negative assessable income are zero', () => {
  assert.equal(annualTaxPaisa(0, SLABS, { sstWaived: true }), 0);
  assert.equal(annualTaxPaisa(-5000, SLABS, { sstWaived: true }), 0);
});

test('tax: marginal rate picks the right band (and honours the SST waiver)', () => {
  assert.equal(marginalRateBp(80_000_000, SLABS, { sstWaived: false }), 100);
  assert.equal(marginalRateBp(80_000_000, SLABS, { sstWaived: true }), 0);
  assert.equal(marginalRateBp(200_000_000, SLABS, { sstWaived: true }), 2000);
  assert.equal(marginalRateBp(999_000_000, SLABS, { sstWaived: true }), 2900);
});

// ---------------------------------------------------------------------------
// Full line calculation
// ---------------------------------------------------------------------------
function baseInput(over: Partial<LineInput> = {}): LineInput {
  return {
    bs_month: 3, // not the festival month
    salary: {
      basic_paisa: 5_000_000, // NPR 50,000
      ssf_enrolled: true,
      allowances: [
        { code: 'transport', amount_paisa: 300_000, part_of_basic: false, taxable: true, fixed_monthly: true },
        { code: 'communication', amount_paisa: 200_000, part_of_basic: false, taxable: true, fixed_monthly: true },
      ],
    },
    attendance: { working_days: 22, unpaid_leave_days: 0, overtime_hours_approved: 0 },
    rules: RULES,
    slabs: SLABS,
    adjustments: [],
    loan_deduction_paisa: 0,
    ...over,
  };
}

test('line: a clean month — gross, SSF, TDS, net all reconcile', () => {
  const l = calculateLine(baseInput());
  // Gross = basic 50,000 + allowances 5,000 = NPR 55,000 = 5,500,000 paisa.
  assert.equal(l.gross_paisa, 5_500_000);
  // SSF base = basic only (allowances not part_of_basic) = 50,000; employee 11% = 5,500; employer 20% = 10,000.
  assert.equal(l.ssf_employee_paisa, 550_000);
  assert.equal(l.ssf_employer_paisa, 1_000_000);
  // TDS: recurring taxable = basic + taxable fixed allowances = 55,000/mo → annual 6,60,000;
  // festival 1×50,000 = 50,000; less SSF annual 5,500×12 = 66,000 → assessable 6,44,000 = 64,400,000 paisa,
  // entirely in band 1 which is waived for SSF members → annual tax 0 → monthly TDS 0.
  assert.equal(l.tds_paisa, 0);
  // Net = gross − SSF employee − 0 − 0 − 0.
  assert.equal(l.net_paisa, l.gross_paisa - l.ssf_employee_paisa);
  // The database's net constraint must hold.
  assert.equal(
    l.net_paisa,
    l.gross_paisa - l.ssf_employee_paisa - l.tds_paisa - l.loan_deduction_paisa - l.other_deductions_paisa,
  );
});

test('line: a higher earner pays TDS across bands', () => {
  const l = calculateLine(
    baseInput({
      salary: { basic_paisa: 15_000_000, ssf_enrolled: true, allowances: [] }, // NPR 1,50,000/mo basic
    }),
  );
  // Recurring taxable 1,50,000/mo → annual 18,00,000; festival 1,50,000; SSF ee 11%×1,50,000=16,500 ×12 = 1,98,000.
  // Assessable = 18,00,000 + 1,50,000 − 1,98,000 = 17,52,000 = 175,200,000 paisa.
  // Tax (SST waived): b2 10–15L 50,000 + b3 15–17.52L = 2,52,000@20% = 50,400 → 1,00,400 = 10,040,000 paisa.
  // Monthly = round(10,040,000/12) = 836,667.
  const expectedAnnual = annualTaxPaisa(175_200_000, SLABS, { sstWaived: true });
  assert.equal(expectedAnnual, 10_040_000);
  assert.equal(l.tds_paisa, Math.round(10_040_000 / 12));
  assert.equal(l.net_paisa, l.gross_paisa - l.ssf_employee_paisa - l.tds_paisa);
});

test('line: festival allowance only in the festival month', () => {
  const out = calculateLine(baseInput({ bs_month: 6 }));
  assert.equal(out.festival_allowance_paisa, 5_000_000); // 1 month of basic
  assert.ok(out.gross_paisa > calculateLine(baseInput({ bs_month: 3 })).gross_paisa);
});

test('line: unpaid leave reduces gross and taxable base', () => {
  const l = calculateLine(baseInput({ attendance: { working_days: 22, unpaid_leave_days: 2, overtime_hours_approved: 0 } }));
  // Fixed base = basic 50,000 + fixed allowances 5,000 = 55,000; 2/22 days = round(5,500,000×2/22)=500,000.
  assert.equal(l.unpaid_leave_deduction_paisa, 500_000);
  assert.equal(l.gross_paisa, 5_500_000 - 500_000);
});

test('line: overtime uses hourly basic × multiplier', () => {
  const l = calculateLine(baseInput({ attendance: { working_days: 22, unpaid_leave_days: 0, overtime_hours_approved: 10 } }));
  // hourly = 5,000,000 / (22×8) = 28,409.09…; ×1.5×10 = round(426,136.36) = 426,136.
  assert.equal(l.overtime_paisa, Math.round((5_000_000 / (22 * 8)) * 1.5 * 10));
  assert.equal(l.gross_paisa, 5_500_000 + l.overtime_paisa);
});

test('line: loan instalment and deductions feed the net equation', () => {
  const l = calculateLine(
    baseInput({
      loan_deduction_paisa: 400_000,
      adjustments: [{ kind: 'deduction', amount_paisa: 100_000, taxable: false }],
    }),
  );
  assert.equal(l.loan_deduction_paisa, 400_000);
  assert.equal(l.other_deductions_paisa, 100_000);
  assert.equal(
    l.net_paisa,
    l.gross_paisa - l.ssf_employee_paisa - l.tds_paisa - 400_000 - 100_000,
  );
});

test('line: a non-SSF member pays the 1% SST and no SSF', () => {
  const l = calculateLine(
    baseInput({ salary: { basic_paisa: 5_000_000, ssf_enrolled: false, allowances: [] } }),
  );
  assert.equal(l.ssf_employee_paisa, 0);
  assert.equal(l.ssf_employer_paisa, 0);
  // Assessable = basic 50,000×12 = 6,00,000 + festival 50,000 = 6,50,000 = 65,000,000 paisa, in band 1 @1% (not waived).
  // Annual tax = 650,000 paisa → monthly round(650,000/12)=54,167.
  assert.equal(l.tds_paisa, Math.round(annualTaxPaisa(65_000_000, SLABS, { sstWaived: false }) / 12));
});

test('line: flags negative net', () => {
  const l = calculateLine(baseInput({ adjustments: [{ kind: 'deduction', amount_paisa: 9_000_000, taxable: false }] }));
  assert.ok(l.net_paisa < 0);
  assert.ok(l.flags.includes('negative_net'));
});
