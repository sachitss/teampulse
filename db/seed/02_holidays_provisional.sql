-- =============================================================================
-- PEACE declared festival holidays — PROVISIONAL (loaded 2026-12-10).
--
-- These are the firm's declared office holidays for BS 2083, 2084 and 2085,
-- loaded as government_holidays with decision = 'observe' so they materialise
-- into the company calendar. Each fiscal year's holiday_policy is left in DRAFT,
-- so app.is_holiday_for does NOT treat them as days off until an admin approves
-- the policy — that review is the "Official BS calendar check" admin task.
--
-- Lunar festival dates shift every year and SOURCES DISAGREE BY A DAY on some;
-- the Dashain/Tihar cluster days around the Vijaya Dashami / Bhai Tika anchors
-- are derived. Confirm every date against the official Nepal gazette before the
-- policy is approved. Teej is women-only (scope = 'female').
-- =============================================================================

insert into public.government_holidays (holiday_ad, name_en, name_ne, scope, decision, gazette_ref) values
  -- Nepali New Year (Baishakh 1)
  ('2026-04-14','Nepali New Year','नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-04-14','Nepali New Year','नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-04-14','Nepali New Year','नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Gai Jatra
  ('2026-08-29','Gai Jatra','गाईजात्रा','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-08-18','Gai Jatra','गाईजात्रा','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-09-06','Gai Jatra','गाईजात्रा','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Teej (women only)
  ('2026-09-14','Teej','हरितालिका तीज','female','observe','Provisional — PEACE declared list; women-only; confirm vs gazette'),
  ('2027-09-04','Teej','हरितालिका तीज','female','observe','Provisional — PEACE declared list; women-only; confirm vs gazette'),
  ('2028-09-22','Teej','हरितालिका तीज','female','observe','Provisional — PEACE declared list; women-only; confirm vs gazette'),
  -- Dashain — Ghatasthapana
  ('2026-10-11','Ghatasthapana','घटस्थापना','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-09-30','Ghatasthapana','घटस्थापना','all','observe','Provisional — derived from Vijaya Dashami anchor; confirm vs gazette'),
  ('2028-09-19','Ghatasthapana','घटस्थापना','all','observe','Provisional — derived from Vijaya Dashami anchor; confirm vs gazette'),
  -- Dashain — Fulpati
  ('2026-10-17','Fulpati','फूलपाती','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-06','Fulpati','फूलपाती','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-09-25','Fulpati','फूलपाती','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Dashain — Maha Astami
  ('2026-10-18','Maha Astami','महाअष्टमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-08','Maha Astami','महाअष्टमी','all','observe','Provisional — derived; confirm vs gazette'),
  ('2028-09-26','Maha Astami','महाअष्टमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Dashain — Maha Navami
  ('2026-10-20','Maha Navami','महानवमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-09','Maha Navami','महानवमी','all','observe','Provisional — derived; confirm vs gazette'),
  ('2028-09-27','Maha Navami','महानवमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Dashain — Vijaya Dashami
  ('2026-10-21','Vijaya Dashami','विजया दशमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-10','Vijaya Dashami','विजया दशमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-09-28','Vijaya Dashami','विजया दशमी','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Dashain — Ekadashi
  ('2026-10-22','Ekadashi','एकादशी','all','observe','Provisional — derived (Dashami+1); confirm vs gazette'),
  ('2027-10-11','Ekadashi','एकादशी','all','observe','Provisional — derived (Dashami+1); confirm vs gazette'),
  ('2028-09-29','Ekadashi','एकादशी','all','observe','Provisional — derived (Dashami+1); confirm vs gazette'),
  -- Dashain — Dwadashi
  ('2026-10-23','Dwadashi','द्वादशी','all','observe','Provisional — derived (Dashami+2); confirm vs gazette'),
  ('2027-10-12','Dwadashi','द्वादशी','all','observe','Provisional — derived (Dashami+2); confirm vs gazette'),
  ('2028-09-30','Dwadashi','द्वादशी','all','observe','Provisional — derived (Dashami+2); confirm vs gazette'),
  -- Tihar — Laxmi Puja
  ('2026-11-08','Laxmi Puja','लक्ष्मी पूजा','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-29','Laxmi Puja','लक्ष्मी पूजा','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-10-17','Laxmi Puja','लक्ष्मी पूजा','all','observe','Provisional — derived; confirm vs gazette'),
  -- Tihar — Govardhan Puja
  ('2026-11-09','Govardhan Puja','गोवर्धन पूजा','all','observe','Provisional — derived; confirm vs gazette'),
  ('2027-10-30','Govardhan Puja','गोवर्धन पूजा','all','observe','Provisional — derived; confirm vs gazette'),
  ('2028-10-18','Govardhan Puja','गोवर्धन पूजा','all','observe','Provisional — derived; confirm vs gazette'),
  -- Tihar — Bhai Tika
  ('2026-11-10','Bhai Tika','भाइटीका','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2027-10-31','Bhai Tika','भाइटीका','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-10-19','Bhai Tika','भाइटीका','all','observe','Provisional — derived; confirm vs gazette'),
  -- New Year (AD)
  ('2027-01-01','New Year (AD)','अंग्रेजी नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-01-01','New Year (AD)','अंग्रेजी नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2029-01-01','New Year (AD)','अंग्रेजी नयाँ वर्ष','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Maghe Sankranti
  ('2027-01-15','Maghe Sankranti','माघे संक्रान्ति','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2028-01-15','Maghe Sankranti','माघे संक्रान्ति','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  ('2029-01-14','Maghe Sankranti','माघे संक्रान्ति','all','observe','Provisional — PEACE declared list; confirm vs gazette'),
  -- Holi Purnima (Fagu Purnima, hilly/Kathmandu date)
  ('2027-03-21','Holi Purnima','फागु पूर्णिमा','all','observe','Provisional — PEACE declared list (hilly date); confirm vs gazette'),
  ('2028-03-10','Holi Purnima','फागु पूर्णिमा','all','observe','Provisional — PEACE declared list (hilly date); confirm vs gazette'),
  ('2029-03-28','Holi Purnima','फागु पूर्णिमा','all','observe','Provisional — PEACE declared list (hilly date); confirm vs gazette')
on conflict (holiday_ad, name_en, group_name) do nothing;

-- Draft (unapproved) policy per fiscal year the festivals fall in, so an admin
-- sees each year to review and approve. Draft = provisional = not yet a day off.
insert into public.holiday_policies (fiscal_year, notes) values
  ('2082/83', 'Auto-created draft for PEACE provisional festival holidays — review and approve.'),
  ('2083/84', 'Auto-created draft for PEACE provisional festival holidays — review and approve.'),
  ('2084/85', 'Auto-created draft for PEACE provisional festival holidays — review and approve.'),
  ('2085/86', 'Auto-created draft for PEACE provisional festival holidays — review and approve.')
on conflict (fiscal_year) do nothing;
