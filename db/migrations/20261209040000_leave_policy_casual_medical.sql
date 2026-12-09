-- =============================================================================
-- PEACE company leave policy (2026-12-09).
--
-- The employer uses a single annual leave called "Casual leave" (12 days/year)
-- and renames Sick leave to "Medical" at 5 days/year. Home leave is retired from
-- the selectable set (Casual replaces it).
--
-- COMPLIANCE NOTE: both depart from the Labour Act 2074 minimums (home/earned
-- leave ~18 days/year; sick leave 12 days/year). Applied per the employer's
-- stated company policy; the Home-leave row is kept (deactivated) so historical
-- requests and ledger entries stay intact.
-- =============================================================================

-- Retire Home leave from the selectable list (kept for history).
update public.leave_types set active = false where code = 'home';

-- Rename Sick leave -> Medical.
update public.leave_types set name_en = 'Medical' where code = 'sick';

-- Add Casual leave: the company's annual leave, 12 days/year, paid, discretionary.
insert into public.leave_types (code, name_en, name_ne, is_paid, is_statutory_right, tracks_balance, sort_order, active)
values ('casual', 'Casual leave', 'आकस्मिक बिदा', true, false, true, 10, true)
on conflict (code) do update
  set name_en = excluded.name_en, name_ne = excluded.name_ne, is_paid = excluded.is_paid,
      is_statutory_right = excluded.is_statutory_right, tracks_balance = excluded.tracks_balance,
      sort_order = excluded.sort_order, active = true;

-- Casual leave entitlement: 12 days per fiscal year.
insert into public.leave_rules (leave_type_id, effective_from_ad, accrual, annual_days, applies_to, source_note)
select t.id, date '2017-09-04', 'annual_grant'::public.leave_accrual, 12.00, 'all'::public.leave_applies,
       'PEACE company policy: 12 days casual/annual leave per fiscal year'
  from public.leave_types t where t.code = 'casual'
on conflict (leave_type_id, effective_from_ad) do update set accrual = excluded.accrual, annual_days = excluded.annual_days;

-- Medical (sick) entitlement reduced to 5 days per fiscal year (company policy).
update public.leave_rules set annual_days = 5.00
 where leave_type_id = (select id from public.leave_types where code = 'sick');
