// End-to-end against the real schema: approve a loan, run payroll for the month,
// calculate lines, approve the run, and confirm the loan repayment is posted and
// every line satisfies the database's net-pay constraint.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildDatabase, asUser, closePool, DEMO } from './helpers.ts';
import { calculateRun, generateAttendance } from '../lib/payroll/engine.ts';

const RUN_Y = 2083;
const RUN_M = 9; // BS month with a loan instalment (demo loan first_bs_month = 9)

before(() => buildDatabase());
after(() => closePool());

test('loan approve → disburse builds a schedule', async () => {
  const loan = await asUser(DEMO.hr, (d) => d.one<{ id: string; user_id: string }>(
    `select id, user_id from employee_loans where status = 'requested' limit 1`), true);
  assert.ok(loan, 'demo has a requested loan');

  // Admin approves (not their own, with MFA) → schedule generated.
  await asUser(DEMO.admin, (d) => d.query(
    `update employee_loans set status = 'approved', decision_note = 'ok' where id = $1`, [loan!.id]), true);
  const sched = await asUser(DEMO.hr, (d) => d.query(
    `select seq, bs_year, bs_month, due_paisa from loan_schedule where loan_id = $1 order by seq`, [loan!.id]), true);
  assert.equal(sched.length, 12);
  assert.equal(Number(sched[0].bs_year), RUN_Y);
  assert.equal(Number(sched[0].bs_month), RUN_M);
  // Instalments sum to the principal (60,00,000 paisa).
  assert.equal(sched.reduce((s, r) => s + Number(r.due_paisa), 0), 6_000_000);

  // HR records the disbursement → loan becomes active, disbursement posts to the ledger.
  await asUser(DEMO.hr, (d) => d.query(
    `update employee_loans set status = 'active', disbursed_on = current_date, disbursement_ref = 'TEST' where id = $1`,
    [loan!.id]), true);
  const bal = await asUser(DEMO.hr, (d) => d.one<{ outstanding_paisa: string }>(
    `select outstanding_paisa from loan_balances where loan_id = $1`, [loan!.id]), true);
  assert.equal(Number(bal!.outstanding_paisa), 6_000_000);
});

test('payroll run: calculate, verify net constraint, approve, post loan repayment', async () => {
  // Create the draft run (HR).
  const run = await asUser(DEMO.hr, (d) => d.one<{ id: string }>(
    `insert into payroll_runs (bs_year, bs_month) values ($1, $2) returning id`, [RUN_Y, RUN_M]), true);
  assert.ok(run);

  // Generate attendance, then calculate every line.
  const employees = await asUser(DEMO.hr, (d) => generateAttendance(d, run!.id), true);
  assert.ok(employees > 0);
  const totals = await asUser(DEMO.hr, (d) => calculateRun(d, run!.id), true);
  assert.equal(totals.employees, employees);
  assert.ok(totals.gross_paisa > 0);
  assert.ok(totals.net_paisa > 0);
  // Exactly one employee (the borrower) has a loan deduction this month.
  assert.ok(totals.loan_deduction_paisa > 0);

  // Every line must satisfy: net = gross − ssf_employee − tds − loan − other. (DB would reject otherwise;
  // the insert already succeeded, but assert it explicitly for the register maths.)
  const bad = await asUser(DEMO.hr, (d) => d.query(
    `select user_id from payroll_lines
      where run_id = $1 and net_paisa <> gross_paisa - ssf_employee_paisa - tds_paisa - loan_deduction_paisa - other_deductions_paisa`,
    [run!.id]), true);
  assert.equal(bad.length, 0, 'all lines reconcile');

  // The borrower's line carries the scheduled instalment.
  const borrower = await asUser(DEMO.hr, (d) => d.one<{ loan_deduction_paisa: string; user_id: string }>(
    `select user_id, loan_deduction_paisa from payroll_lines where run_id = $1 and loan_deduction_paisa > 0`, [run!.id]), true);
  assert.ok(borrower);

  // review → approved (admin, MFA). Approval posts the loan repayment to the ledger.
  await asUser(DEMO.hr, (d) => d.query(`update payroll_runs set status = 'review' where id = $1`, [run!.id]), true);
  await asUser(DEMO.admin, (d) => d.query(`update payroll_runs set status = 'approved' where id = $1`, [run!.id]), true);

  const run2 = await asUser(DEMO.hr, (d) => d.one<{ status: string; rules_snapshot: unknown }>(
    `select status, rules_snapshot from payroll_runs where id = $1`, [run!.id]), true);
  assert.equal(run2!.status, 'approved');
  assert.ok(run2!.rules_snapshot, 'rules snapshot frozen on approval');

  // The instalment is now marked deducted and posted as a repayment on the ledger.
  const deducted = await asUser(DEMO.hr, (d) => d.one<{ n: string }>(
    `select count(*) n from loan_schedule where payroll_run_id = $1 and status = 'deducted'`, [run!.id]), true);
  assert.equal(Number(deducted!.n), 1);
  const repay = await asUser(DEMO.hr, (d) => d.one<{ n: string }>(
    `select count(*) n from loan_ledger where payroll_run_id = $1 and kind = 'repayment_payroll'`, [run!.id]), true);
  assert.equal(Number(repay!.n), 1);
});

test('an approved run is locked against recalculation', async () => {
  const run = await asUser(DEMO.hr, (d) => d.one<{ id: string }>(
    `select id from payroll_runs where status = 'approved' limit 1`), true);
  await assert.rejects(asUser(DEMO.hr, (d) => calculateRun(d, run!.id), true), /locked/);
});
