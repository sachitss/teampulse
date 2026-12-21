// Payroll line calculation — the one piece of payroll the database does NOT do.
// Pure function: given one employee's salary, attendance, the fiscal year's rules
// and tax slabs, their adjustments and this month's loan instalment, it produces
// exactly the row that goes into public.payroll_lines (and satisfies its net check:
//   net = gross − ssf_employee − tds − loan_deduction − other_deductions).
//
// All amounts are integer paisa. The `working` trace is shown on the register so a
// reviewer can see input → rule → result for every figure.
import { annualTaxPaisa, marginalRateBp, type TaxSlab } from './tax.ts';

export interface AllowanceInput {
  code: string;
  amount_paisa: number;
  part_of_basic: boolean; // counts toward the SSF base
  taxable: boolean;
  fixed_monthly: boolean; // part of the unpaid-leave deduction base, and recurring for TDS
}

export interface SalaryInput {
  basic_paisa: number;
  ssf_enrolled: boolean;
  allowances: AllowanceInput[];
}

export interface AttendanceInput {
  working_days: number; // scheduled working days in the month
  unpaid_leave_days: number; // unpaid absence
  overtime_hours_approved: number;
}

export interface RulesInput {
  ssf_employee_rate_bp: number;
  ssf_employer_rate_bp: number;
  sst_waived_for_ssf: boolean;
  festival_allowance_months: number;
  festival_allowance_bs_month: number;
  overtime_multiplier: number;
  daily_hours_limit: number; // hours/day; also the divisor for the hourly basic rate
}

export interface AdjustmentInput {
  kind: 'addition' | 'deduction';
  amount_paisa: number;
  taxable: boolean;
}

export interface LineInput {
  bs_month: number; // the run's BS month (1–12), decides festival-allowance timing
  salary: SalaryInput;
  attendance: AttendanceInput;
  rules: RulesInput;
  slabs: TaxSlab[];
  adjustments: AdjustmentInput[];
  loan_deduction_paisa: number; // this run's scheduled instalment(s) for the person
}

export interface WorkingStep {
  label: string;
  detail: string;
  amount_paisa: number;
}

export interface CalculatedLine {
  basic_paisa: number;
  allowances: Record<string, number>;
  overtime_paisa: number;
  festival_allowance_paisa: number;
  additions_paisa: number;
  unpaid_leave_deduction_paisa: number;
  gross_paisa: number;
  ssf_employee_paisa: number;
  ssf_employer_paisa: number;
  tds_paisa: number;
  loan_deduction_paisa: number;
  other_deductions_paisa: number;
  net_paisa: number;
  working: WorkingStep[];
  flags: string[];
}

const bp = (base: number, rateBp: number) => Math.round((base * rateBp) / 10000);

export function calculateLine(input: LineInput): CalculatedLine {
  const { salary, attendance, rules, slabs, adjustments } = input;
  const basic = salary.basic_paisa;
  const working: WorkingStep[] = [];
  const add = (label: string, detail: string, amount_paisa: number) => working.push({ label, detail, amount_paisa });

  // --- Earnings ---
  const allowances: Record<string, number> = {};
  let allowancesTotal = 0;
  for (const a of salary.allowances) {
    allowances[a.code] = a.amount_paisa;
    allowancesTotal += a.amount_paisa;
  }
  add('Basic', 'Monthly basic salary', basic);
  if (allowancesTotal > 0) add('Allowances', `${salary.allowances.length} allowance(s)`, allowancesTotal);

  // Overtime: hourly basic = basic ÷ (working days × hours/day), then × multiplier × approved hours.
  const standardMonthlyHours = attendance.working_days * rules.daily_hours_limit;
  const hourlyBasic = standardMonthlyHours > 0 ? basic / standardMonthlyHours : 0;
  const overtime = Math.round(hourlyBasic * rules.overtime_multiplier * attendance.overtime_hours_approved);
  if (overtime > 0) {
    add('Overtime', `${attendance.overtime_hours_approved}h × ${rules.overtime_multiplier} × hourly basic`, overtime);
  }

  // Festival allowance: paid only in the configured BS month.
  const festival =
    rules.festival_allowance_months > 0 && input.bs_month === rules.festival_allowance_bs_month
      ? Math.round(basic * rules.festival_allowance_months)
      : 0;
  if (festival > 0) add('Festival allowance', `${rules.festival_allowance_months} month(s) of basic`, festival);

  // Adjustments.
  let additions = 0;
  let otherDeductions = 0;
  for (const adj of adjustments) {
    if (adj.kind === 'addition') additions += adj.amount_paisa;
    else otherDeductions += adj.amount_paisa;
  }
  if (additions > 0) add('Additions', 'One-off additions this month', additions);

  // Unpaid-leave deduction: (basic + fixed-monthly allowances) pro-rated by unpaid days.
  const fixedBase = basic + salary.allowances.filter((a) => a.fixed_monthly).reduce((s, a) => s + a.amount_paisa, 0);
  const unpaidDeduction =
    attendance.unpaid_leave_days > 0 && attendance.working_days > 0
      ? Math.round((fixedBase * attendance.unpaid_leave_days) / attendance.working_days)
      : 0;
  if (unpaidDeduction > 0) {
    add('Unpaid leave', `${attendance.unpaid_leave_days} day(s) of ${attendance.working_days}`, -unpaidDeduction);
  }

  const gross = basic + allowancesTotal + overtime + festival + additions - unpaidDeduction;
  add('Gross pay', 'Earnings less unpaid leave', gross);

  // --- SSF (on basic + allowances that count toward basic) ---
  const ssfBase = basic + salary.allowances.filter((a) => a.part_of_basic).reduce((s, a) => s + a.amount_paisa, 0);
  const ssfEmployee = salary.ssf_enrolled ? bp(ssfBase, rules.ssf_employee_rate_bp) : 0;
  const ssfEmployer = salary.ssf_enrolled ? bp(ssfBase, rules.ssf_employer_rate_bp) : 0;
  if (ssfEmployee > 0) add('SSF (employee)', `${(rules.ssf_employee_rate_bp / 100).toFixed(1)}% of SSF base`, -ssfEmployee);

  // --- TDS (income tax), annualised ---
  const sstWaived = salary.ssf_enrolled && rules.sst_waived_for_ssf;
  // Recurring taxable pay: basic + taxable, fixed-monthly allowances.
  const recurringTaxableMonthly =
    basic + salary.allowances.filter((a) => a.taxable && a.fixed_monthly).reduce((s, a) => s + a.amount_paisa, 0);
  const festivalAnnual = Math.round(basic * rules.festival_allowance_months); // festival is taxable, once a year
  const ssfAnnualDeduction = ssfEmployee * 12; // SSF contributions reduce taxable income
  const annualAssessable = Math.max(0, recurringTaxableMonthly * 12 + festivalAnnual - ssfAnnualDeduction);
  const annualTax = annualTaxPaisa(annualAssessable, slabs, { sstWaived });
  const baseMonthlyTds = Math.round(annualTax / 12);
  // Variable taxable pay this month (overtime + one-off taxable additions) taxed at the marginal rate.
  const variableTaxable = overtime + adjustments.filter((a) => a.kind === 'addition' && a.taxable).reduce((s, a) => s + a.amount_paisa, 0);
  const marginal = marginalRateBp(annualAssessable, slabs, { sstWaived });
  const variableTds = bp(variableTaxable, marginal);
  const tds = baseMonthlyTds + variableTds;
  if (tds > 0) add('TDS', `Annual tax ${(annualTax / 100).toFixed(0)} ÷ 12 + marginal on variable pay`, -tds);

  if (otherDeductions > 0) add('Other deductions', 'One-off deductions this month', -otherDeductions);
  if (input.loan_deduction_paisa > 0) add('Loan instalment', 'Scheduled repayment this month', -input.loan_deduction_paisa);

  const net = gross - ssfEmployee - tds - input.loan_deduction_paisa - otherDeductions;
  add('Net pay', 'Take-home', net);

  // --- Flags for the reviewer ---
  const flags: string[] = [];
  if (net < 0) flags.push('negative_net');

  return {
    basic_paisa: basic,
    allowances,
    overtime_paisa: overtime,
    festival_allowance_paisa: festival,
    additions_paisa: additions,
    unpaid_leave_deduction_paisa: unpaidDeduction,
    gross_paisa: gross,
    ssf_employee_paisa: ssfEmployee,
    ssf_employer_paisa: ssfEmployer,
    tds_paisa: tds,
    loan_deduction_paisa: input.loan_deduction_paisa,
    other_deductions_paisa: otherDeductions,
    net_paisa: net,
    working,
    flags,
  };
}
