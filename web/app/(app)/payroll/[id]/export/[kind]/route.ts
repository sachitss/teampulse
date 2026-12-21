// GET /payroll/{id}/export/{kind} — statutory/accounting CSV exports for a run.
// HR/admin only (RLS also limits the rows). Amounts are rupees with two decimals so
// the file reconciles with the on-screen register.
import { type NextRequest } from 'next/server';
import { getMe, db, isHr } from '@/lib/me';

const KINDS = ['register_csv', 'ssf_sheet', 'tds_summary', 'bank_csv'] as const;
type Kind = (typeof KINDS)[number];

const rupees = (paisa: string | number | null) => (Number(paisa ?? 0) / 100).toFixed(2);
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (headers: string[], rows: (string | number | null)[][]) =>
  [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return new Response('Bad id', { status: 400 });
  if (!KINDS.includes(kind as Kind)) return new Response('Unknown export', { status: 404 });
  const me = await getMe();
  if (!me) return new Response('Sign in', { status: 401 });
  if (!isHr(me)) return new Response('Not allowed', { status: 403 });

  const result = await db(me, async (d) => {
    const run = await d.one<{ bs_year: number; bs_month: number }>(`select bs_year, bs_month from payroll_runs where id = $1`, [id]);
    if (!run) return null;
    const lines = await d.query<Record<string, string>>(`
      select p.full_name, coalesce(bd.pan_last4, '') as pan_last4, coalesce(bd.bank_name, '') as bank_name,
             coalesce(bd.bank_account_last4, '') as bank_account_last4,
             l.basic_paisa, l.overtime_paisa, l.festival_allowance_paisa, l.additions_paisa,
             l.unpaid_leave_deduction_paisa, l.gross_paisa, l.ssf_employee_paisa, l.ssf_employer_paisa,
             l.tds_paisa, l.loan_deduction_paisa, l.other_deductions_paisa, l.net_paisa,
             (select coalesce(sum(value::bigint), 0) from jsonb_each_text(l.allowances)) as allowances_paisa
        from payroll_lines l join profiles p on p.id = l.user_id
        left join employee_bank_details bd on bd.user_id = l.user_id
       where l.run_id = $1 order by p.full_name`, [id]);
    return { run, lines };
  });
  if (!result) return new Response('Run not found', { status: 404 });
  const { run, lines } = result;
  const tag = `${run.bs_year}-${String(run.bs_month).padStart(2, '0')}`;

  let body: string;
  let name: string;
  if (kind === 'register_csv') {
    name = `payroll-register-${tag}.csv`;
    body = toCsv(
      ['Employee', 'Basic', 'Allowances', 'Overtime', 'Festival', 'Additions', 'Unpaid leave', 'Gross', 'SSF employee', 'SSF employer', 'TDS', 'Loan', 'Other deductions', 'Net'],
      lines.map((l) => [l.full_name, rupees(l.basic_paisa), rupees(l.allowances_paisa), rupees(l.overtime_paisa),
        rupees(l.festival_allowance_paisa), rupees(l.additions_paisa), rupees(l.unpaid_leave_deduction_paisa), rupees(l.gross_paisa),
        rupees(l.ssf_employee_paisa), rupees(l.ssf_employer_paisa), rupees(l.tds_paisa), rupees(l.loan_deduction_paisa),
        rupees(l.other_deductions_paisa), rupees(l.net_paisa)]));
  } else if (kind === 'ssf_sheet') {
    name = `ssf-${tag}.csv`;
    body = toCsv(
      ['Employee', 'SSF employee', 'SSF employer', 'Total SSF'],
      lines.filter((l) => Number(l.ssf_employee_paisa) + Number(l.ssf_employer_paisa) > 0)
        .map((l) => [l.full_name, rupees(l.ssf_employee_paisa), rupees(l.ssf_employer_paisa),
          rupees(Number(l.ssf_employee_paisa) + Number(l.ssf_employer_paisa))]));
  } else if (kind === 'tds_summary') {
    name = `tds-${tag}.csv`;
    body = toCsv(
      ['Employee', 'PAN (last 4)', 'Gross', 'TDS'],
      lines.map((l) => [l.full_name, l.pan_last4 ? `…${l.pan_last4}` : '', rupees(l.gross_paisa), rupees(l.tds_paisa)]));
  } else {
    name = `bank-transfer-${tag}.csv`;
    body = toCsv(
      ['Employee', 'Bank', 'Account (last 4)', 'Amount'],
      lines.map((l) => [l.full_name, l.bank_name, l.bank_account_last4 ? `…${l.bank_account_last4}` : '', rupees(l.net_paisa)]));
  }

  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'private, no-store',
    },
  });
}
