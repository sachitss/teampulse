// Parsing rupee amounts typed by people into integer paisa (the database unit).
// Display is handled by npr() in ./format.ts.

/** "12,500" or "12500.50" → 1250050 paisa. Returns null if it is not a sane amount. */
export function rupeesToPaisa(input: unknown): number | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/[,\s]/g, '').replace(/^npr/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const paisa = Math.round(Number(s) * 100);
  return Number.isFinite(paisa) && paisa >= 0 ? paisa : null;
}

/** Whole-number basis points from a percentage string: "11" or "1.5" → 1100 / 150. */
export function percentToBp(input: unknown): number | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/[%\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const bp = Math.round(Number(s) * 100);
  return Number.isFinite(bp) && bp >= 0 ? bp : null;
}
