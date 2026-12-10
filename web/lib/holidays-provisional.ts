// PEACE declared festival holidays — PROVISIONAL.
//
// This is the firm's declared office-holiday list for the coming years. It lives
// in app code (not the DB seed) on purpose: the seed/migration baseline must stay
// empty of holidays, so the test and demo databases keep their fixed assumptions.
// An admin loads these into government_holidays on demand from the "Official BS
// calendar check" page — they materialise into the calendar as decision='observe'
// but stay provisional (no day off) until the fiscal year's policy is approved.
//
// Lunar festival dates shift every year and sources disagree by a day on some;
// the Dashain/Tihar cluster days are derived from the Vijaya Dashami / Bhai Tika
// anchors. Every date must be confirmed against the official Nepal gazette before
// the year's policy is approved. Teej is women-only.

export const PROVISIONAL_GAZETTE_REF = 'Provisional — PEACE declared list; confirm against official Nepal gazette';

export interface ProvisionalHoliday {
  ad: string;            // AD date, YYYY-MM-DD
  name_en: string;
  name_ne: string | null;
  scope: 'all' | 'female';
  derived?: boolean;     // date inferred from an anchor, not on the declared list
}

export const PROVISIONAL_HOLIDAYS: ProvisionalHoliday[] = [
  // Nepali New Year (Baishakh 1)
  { ad: '2026-04-14', name_en: 'Nepali New Year', name_ne: 'नयाँ वर्ष', scope: 'all' },
  { ad: '2027-04-14', name_en: 'Nepali New Year', name_ne: 'नयाँ वर्ष', scope: 'all' },
  { ad: '2028-04-14', name_en: 'Nepali New Year', name_ne: 'नयाँ वर्ष', scope: 'all' },
  // Gai Jatra
  { ad: '2026-08-29', name_en: 'Gai Jatra', name_ne: 'गाईजात्रा', scope: 'all' },
  { ad: '2027-08-18', name_en: 'Gai Jatra', name_ne: 'गाईजात्रा', scope: 'all' },
  { ad: '2028-09-06', name_en: 'Gai Jatra', name_ne: 'गाईजात्रा', scope: 'all' },
  // Teej (women only)
  { ad: '2026-09-14', name_en: 'Teej', name_ne: 'हरितालिका तीज', scope: 'female' },
  { ad: '2027-09-04', name_en: 'Teej', name_ne: 'हरितालिका तीज', scope: 'female' },
  { ad: '2028-09-22', name_en: 'Teej', name_ne: 'हरितालिका तीज', scope: 'female' },
  // Dashain — Ghatasthapana
  { ad: '2026-10-11', name_en: 'Ghatasthapana', name_ne: 'घटस्थापना', scope: 'all' },
  { ad: '2027-09-30', name_en: 'Ghatasthapana', name_ne: 'घटस्थापना', scope: 'all', derived: true },
  { ad: '2028-09-19', name_en: 'Ghatasthapana', name_ne: 'घटस्थापना', scope: 'all', derived: true },
  // Dashain — Fulpati
  { ad: '2026-10-17', name_en: 'Fulpati', name_ne: 'फूलपाती', scope: 'all' },
  { ad: '2027-10-06', name_en: 'Fulpati', name_ne: 'फूलपाती', scope: 'all' },
  { ad: '2028-09-25', name_en: 'Fulpati', name_ne: 'फूलपाती', scope: 'all' },
  // Dashain — Maha Astami
  { ad: '2026-10-18', name_en: 'Maha Astami', name_ne: 'महाअष्टमी', scope: 'all' },
  { ad: '2027-10-08', name_en: 'Maha Astami', name_ne: 'महाअष्टमी', scope: 'all', derived: true },
  { ad: '2028-09-26', name_en: 'Maha Astami', name_ne: 'महाअष्टमी', scope: 'all' },
  // Dashain — Maha Navami
  { ad: '2026-10-20', name_en: 'Maha Navami', name_ne: 'महानवमी', scope: 'all' },
  { ad: '2027-10-09', name_en: 'Maha Navami', name_ne: 'महानवमी', scope: 'all', derived: true },
  { ad: '2028-09-27', name_en: 'Maha Navami', name_ne: 'महानवमी', scope: 'all' },
  // Dashain — Vijaya Dashami
  { ad: '2026-10-21', name_en: 'Vijaya Dashami', name_ne: 'विजया दशमी', scope: 'all' },
  { ad: '2027-10-10', name_en: 'Vijaya Dashami', name_ne: 'विजया दशमी', scope: 'all' },
  { ad: '2028-09-28', name_en: 'Vijaya Dashami', name_ne: 'विजया दशमी', scope: 'all' },
  // Dashain — Ekadashi
  { ad: '2026-10-22', name_en: 'Ekadashi', name_ne: 'एकादशी', scope: 'all', derived: true },
  { ad: '2027-10-11', name_en: 'Ekadashi', name_ne: 'एकादशी', scope: 'all', derived: true },
  { ad: '2028-09-29', name_en: 'Ekadashi', name_ne: 'एकादशी', scope: 'all', derived: true },
  // Dashain — Dwadashi
  { ad: '2026-10-23', name_en: 'Dwadashi', name_ne: 'द्वादशी', scope: 'all', derived: true },
  { ad: '2027-10-12', name_en: 'Dwadashi', name_ne: 'द्वादशी', scope: 'all', derived: true },
  { ad: '2028-09-30', name_en: 'Dwadashi', name_ne: 'द्वादशी', scope: 'all', derived: true },
  // Tihar — Laxmi Puja
  { ad: '2026-11-08', name_en: 'Laxmi Puja', name_ne: 'लक्ष्मी पूजा', scope: 'all' },
  { ad: '2027-10-29', name_en: 'Laxmi Puja', name_ne: 'लक्ष्मी पूजा', scope: 'all' },
  { ad: '2028-10-17', name_en: 'Laxmi Puja', name_ne: 'लक्ष्मी पूजा', scope: 'all', derived: true },
  // Tihar — Govardhan Puja
  { ad: '2026-11-09', name_en: 'Govardhan Puja', name_ne: 'गोवर्धन पूजा', scope: 'all', derived: true },
  { ad: '2027-10-30', name_en: 'Govardhan Puja', name_ne: 'गोवर्धन पूजा', scope: 'all', derived: true },
  { ad: '2028-10-18', name_en: 'Govardhan Puja', name_ne: 'गोवर्धन पूजा', scope: 'all', derived: true },
  // Tihar — Bhai Tika
  { ad: '2026-11-10', name_en: 'Bhai Tika', name_ne: 'भाइटीका', scope: 'all' },
  { ad: '2027-10-31', name_en: 'Bhai Tika', name_ne: 'भाइटीका', scope: 'all' },
  { ad: '2028-10-19', name_en: 'Bhai Tika', name_ne: 'भाइटीका', scope: 'all', derived: true },
  // New Year (AD)
  { ad: '2027-01-01', name_en: 'New Year (AD)', name_ne: 'अंग्रेजी नयाँ वर्ष', scope: 'all' },
  { ad: '2028-01-01', name_en: 'New Year (AD)', name_ne: 'अंग्रेजी नयाँ वर्ष', scope: 'all' },
  { ad: '2029-01-01', name_en: 'New Year (AD)', name_ne: 'अंग्रेजी नयाँ वर्ष', scope: 'all' },
  // Maghe Sankranti
  { ad: '2027-01-15', name_en: 'Maghe Sankranti', name_ne: 'माघे संक्रान्ति', scope: 'all' },
  { ad: '2028-01-15', name_en: 'Maghe Sankranti', name_ne: 'माघे संक्रान्ति', scope: 'all' },
  { ad: '2029-01-14', name_en: 'Maghe Sankranti', name_ne: 'माघे संक्रान्ति', scope: 'all' },
  // Holi Purnima (Fagu Purnima — hilly/Kathmandu date)
  { ad: '2027-03-21', name_en: 'Holi Purnima', name_ne: 'फागु पूर्णिमा', scope: 'all' },
  { ad: '2028-03-10', name_en: 'Holi Purnima', name_ne: 'फागु पूर्णिमा', scope: 'all' },
  { ad: '2029-03-28', name_en: 'Holi Purnima', name_ne: 'फागु पूर्णिमा', scope: 'all' },
];
