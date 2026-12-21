// Server-side payroll orchestration: turn a draft run into calculated lines.
// Runs as the signed-in HR/admin person, so every write is checked by RLS and the
// database's own guards. The pure maths lives in ./calc.ts; this module only loads
// the inputs, links loan instalments, and writes attendance summaries and lines.
import type { Db } from '../db.ts';
import { calculateLine, type AllowanceInput, type LineInput, type RulesInput } from './calc.ts';
import type { TaxSlab } from './tax.ts';

export interface RunRow {
  id: string;
  bs_year: number;
  bs_month: number;
  fiscal_year: string;
  period_start_ad: string;
  period_end_ad: string;
  status: string;
}

export async function getRun(db: Db, runId: string): Promise<RunRow | null> {
  return db.one<RunRow>(
    `select id, bs_year, bs_month, fiscal_year, period_start_ad::text, period_end_ad::text, status
       from payroll_runs where id = $1`,
    [runId],
  );
}

async function loadRules(db: Db, fiscalYear: string): Promise<RulesInput> {
  const rows = await db.query<{ rule_key: string; value_numeric: string | null; value_text: string | null }>(
    `select rule_key, value_numeric, value_text from payroll_rules where fiscal_year = $1`,
    [fiscalYear],
  );
  const num = (k: string, d = 0) => {
    const r = rows.find((x) => x.rule_key === k);
    return r && r.value_numeric != null ? Number(r.value_numeric) : d;
  };
  return {
    ssf_employee_rate_bp: num('ssf_employee_rate_bp'),
    ssf_employer_rate_bp: num('ssf_employer_rate_bp'),
    sst_waived_for_ssf: num('sst_waived_for_ssf') === 1,
    festival_allowance_months: num('festival_allowance_months'),
    festival_allowance_bs_month: num('festival_allowance_bs_month'),
    overtime_multiplier: num('overtime_multiplier', 1.5),
    daily_hours_limit: num('daily_hours_limit', 8),
  };
}

async function loadSlabs(db: Db, fiscalYear: string): Promise<TaxSlab[]> {
  return db.query<TaxSlab>(
    `select band, lower_paisa::float8 as lower_paisa, upper_paisa::float8 as upper_paisa, rate_bp, is_sst_band
       from tax_slabs where fiscal_year = $1 order by band`,
    [fiscalYear],
  );
}

/**
 * Draft the month's attendance for every active employee with a current salary:
 * working days from the BS calendar and each person's holidays, and paid/unpaid
 * leave from approved leave requests. HR reviews and adjusts before the run is approved.
 */
export async function generateAttendance(db: Db, runId: string): Promise<number> {
  const run = await getRun(db, runId);
  if (!run) throw new Error('Run not found');
  const employees = await db.query<{ user_id: string }>(
    `select cs.user_id from current_salary cs join profiles p on p.id = cs.user_id where p.active`,
  );
  for (const { user_id } of employees) {
    // Calendar: working days and holidays (weekly-off, public and personal) for this person.
    const cal = await db.one<{ days_in_month: number; working_days: number; weekly_holidays: number; public_holidays: number }>(
      `with d as (select generate_series($2::date, $3::date, interval '1 day')::date as ad),
            m as (select ad, app.is_holiday_for($1, ad) as holiday, extract(isodow from ad) as dow from d)
       select count(*)::int as days_in_month,
              count(*) filter (where not holiday)::int as working_days,
              count(*) filter (where holiday and dow = 6)::int as weekly_holidays,
              count(*) filter (where holiday and dow <> 6)::int as public_holidays
         from m`,
      [user_id, run.period_start_ad, run.period_end_ad],
    );
    // Approved leave falling on working days within the period, split paid/unpaid by type.
    const leave = await db.query<{ code: string; is_paid: boolean; days: number }>(
      `with d as (select generate_series($2::date, $3::date, interval '1 day')::date as ad)
       select lt.code, lt.is_paid, count(*)::int as days
         from d
         join leave_requests lr on lr.user_id = $1 and lr.status = 'approved' and d.ad between lr.start_ad and lr.end_ad
         join leave_types lt on lt.id = lr.leave_type_id
        where not app.is_holiday_for($1, d.ad)
        group by lt.code, lt.is_paid`,
      [user_id, run.period_start_ad, run.period_end_ad],
    );
    const paid: Record<string, number> = {};
    let unpaid = 0;
    let leaveTotal = 0;
    for (const l of leave) {
      leaveTotal += l.days;
      if (l.is_paid) paid[l.code] = (paid[l.code] ?? 0) + l.days;
      else unpaid += l.days;
    }
    const working = cal?.working_days ?? 0;
    const daysWorked = Math.max(0, working - leaveTotal);
    await db.query(
      `insert into attendance_summaries
         (user_id, bs_year, bs_month, days_in_month, working_days, days_worked, paid_leave_days, unpaid_leave_days,
          public_holidays, weekly_holidays)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (user_id, bs_year, bs_month) do update set
         days_in_month = excluded.days_in_month, working_days = excluded.working_days, days_worked = excluded.days_worked,
         paid_leave_days = excluded.paid_leave_days, unpaid_leave_days = excluded.unpaid_leave_days,
         public_holidays = excluded.public_holidays, weekly_holidays = excluded.weekly_holidays,
         status = 'draft', generated_at = now()
       where attendance_summaries.status = 'draft'`,
      [user_id, run.bs_year, run.bs_month, cal?.days_in_month ?? 0, working, daysWorked,
       JSON.stringify(paid), unpaid, cal?.public_holidays ?? 0, cal?.weekly_holidays ?? 0],
    );
  }
  return employees.length;
}

/** Link each active loan's instalment for this run's month to the run (so payroll can deduct it). */
export async function linkLoanInstalments(db: Db, runId: string): Promise<void> {
  const run = await getRun(db, runId);
  if (!run) throw new Error('Run not found');
  await db.query(
    `update loan_schedule s set payroll_run_id = $1
       from employee_loans l
      where s.loan_id = l.id and l.status = 'active' and s.status = 'planned'
        and s.bs_year = $2 and s.bs_month = $3`,
    [runId, run.bs_year, run.bs_month],
  );
}

export interface RunTotals {
  employees: number;
  gross_paisa: number;
  ssf_employee_paisa: number;
  ssf_employer_paisa: number;
  tds_paisa: number;
  loan_deduction_paisa: number;
  net_paisa: number;
  flagged: number;
}

/**
 * Calculate (or recalculate) every line of a draft/review run and write it to
 * public.payroll_lines. Returns the run totals. The run must not be approved yet.
 */
export async function calculateRun(db: Db, runId: string): Promise<RunTotals> {
  const run = await getRun(db, runId);
  if (!run) throw new Error('Run not found');
  if (run.status === 'approved' || run.status === 'published') {
    throw new Error('This run is locked; corrections go into the next month as adjustments.');
  }
  await linkLoanInstalments(db, runId);
  const rules = await loadRules(db, run.fiscal_year);
  const slabs = await loadSlabs(db, run.fiscal_year);

  // Each employee's current salary as of the period end, with its allowances.
  const salaries = await db.query<{
    salary_record_id: string; user_id: string; basic_paisa: string; ssf_enrolled: boolean;
  }>(
    `select distinct on (s.user_id) s.id as salary_record_id, s.user_id, s.basic_paisa, s.ssf_enrolled
       from salary_records s join profiles p on p.id = s.user_id
      where p.active and s.effective_from_ad <= $1
      order by s.user_id, s.effective_from_ad desc`,
    [run.period_end_ad],
  );

  const totals: RunTotals = {
    employees: 0, gross_paisa: 0, ssf_employee_paisa: 0, ssf_employer_paisa: 0,
    tds_paisa: 0, loan_deduction_paisa: 0, net_paisa: 0, flagged: 0,
  };

  await db.query(`delete from payroll_lines where run_id = $1`, [runId]);

  for (const s of salaries) {
    const allowances = await db.query<AllowanceInput>(
      `select t.code, a.amount_paisa::float8 as amount_paisa, t.part_of_basic, t.taxable, t.fixed_monthly
         from salary_allowances a join allowance_types t on t.id = a.allowance_type_id
        where a.salary_record_id = $1`,
      [s.salary_record_id],
    );
    const att = await db.one<{ working_days: string; unpaid_leave_days: string; overtime_hours_approved: string }>(
      `select working_days, unpaid_leave_days, overtime_hours_approved from attendance_summaries
        where user_id = $1 and bs_year = $2 and bs_month = $3`,
      [s.user_id, run.bs_year, run.bs_month],
    );
    const adjustments = await db.query<{ kind: 'addition' | 'deduction'; amount_paisa: string; taxable: boolean }>(
      `select kind, amount_paisa, taxable from payroll_adjustments where run_id = $1 and user_id = $2`,
      [runId, s.user_id],
    );
    const loan = await db.one<{ due: string }>(
      `select coalesce(sum(s.due_paisa), 0) as due
         from loan_schedule s join employee_loans l on l.id = s.loan_id
        where s.payroll_run_id = $1 and l.user_id = $2 and s.status = 'planned'`,
      [runId, s.user_id],
    );

    const input: LineInput = {
      bs_month: run.bs_month,
      salary: { basic_paisa: Number(s.basic_paisa), ssf_enrolled: s.ssf_enrolled, allowances },
      attendance: {
        working_days: att ? Number(att.working_days) : 0,
        unpaid_leave_days: att ? Number(att.unpaid_leave_days) : 0,
        overtime_hours_approved: att ? Number(att.overtime_hours_approved) : 0,
      },
      rules,
      slabs,
      adjustments: adjustments.map((a) => ({ kind: a.kind, amount_paisa: Number(a.amount_paisa), taxable: a.taxable })),
      loan_deduction_paisa: loan ? Number(loan.due) : 0,
    };
    const line = calculateLine(input);

    // Data-quality flags that need the database (missing PAN / bank account).
    const bank = await db.one<{ pan_last4: string | null; bank_account_last4: string | null }>(
      `select pan_last4, bank_account_last4 from employee_bank_details where user_id = $1`,
      [s.user_id],
    );
    const flags = [...line.flags];
    if (!bank?.pan_last4) flags.push('no_pan');
    if (!bank?.bank_account_last4) flags.push('no_bank_account');

    await db.query(
      `insert into payroll_lines
         (run_id, user_id, salary_record_id, basic_paisa, allowances, overtime_paisa, festival_allowance_paisa,
          additions_paisa, unpaid_leave_deduction_paisa, gross_paisa, ssf_employee_paisa, ssf_employer_paisa,
          tds_paisa, other_deductions_paisa, net_paisa, loan_deduction_paisa, working, flags)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [runId, s.user_id, s.salary_record_id, line.basic_paisa, JSON.stringify(line.allowances), line.overtime_paisa,
       line.festival_allowance_paisa, line.additions_paisa, line.unpaid_leave_deduction_paisa, line.gross_paisa,
       line.ssf_employee_paisa, line.ssf_employer_paisa, line.tds_paisa, line.other_deductions_paisa, line.net_paisa,
       line.loan_deduction_paisa, JSON.stringify(line.working), flags],
    );

    totals.employees += 1;
    totals.gross_paisa += line.gross_paisa;
    totals.ssf_employee_paisa += line.ssf_employee_paisa;
    totals.ssf_employer_paisa += line.ssf_employer_paisa;
    totals.tds_paisa += line.tds_paisa;
    totals.loan_deduction_paisa += line.loan_deduction_paisa;
    totals.net_paisa += line.net_paisa;
    if (flags.length > 0) totals.flagged += 1;
  }
  return totals;
}
