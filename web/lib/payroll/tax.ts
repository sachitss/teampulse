// Nepali income-tax slab maths. Pure functions, unit-tested directly.
// Everything is integer paisa; rates are basis points (1% = 100 bp).
//
// Slabs are annual, contiguous from 0 to an open-ended top band (the database's
// app.tax_slabs_complete() guarantees this before a run can start). The first
// band is the 1% Social Security Tax (SST); for employees enrolled in the SSF
// that band is waived when the fiscal year's `sst_waived_for_ssf` rule is on,
// because they contribute to the SSF instead.

export interface TaxSlab {
  band: number;
  lower_paisa: number;
  upper_paisa: number | null; // null = open-ended top band
  rate_bp: number;
  is_sst_band: boolean;
}

function ordered(slabs: TaxSlab[]): TaxSlab[] {
  return [...slabs].sort((a, b) => a.band - b.band);
}

function effectiveRate(s: TaxSlab, sstWaived: boolean): number {
  return s.is_sst_band && sstWaived ? 0 : s.rate_bp;
}

/** Annual tax on an assessable (taxable, after deductions) income, in paisa. */
export function annualTaxPaisa(assessablePaisa: number, slabs: TaxSlab[], opts: { sstWaived: boolean }): number {
  if (assessablePaisa <= 0 || slabs.length === 0) return 0;
  let tax = 0;
  for (const s of ordered(slabs)) {
    if (assessablePaisa <= s.lower_paisa) break;
    const upper = s.upper_paisa ?? Number.POSITIVE_INFINITY;
    const inBand = Math.min(assessablePaisa, upper) - s.lower_paisa;
    if (inBand > 0) tax += (inBand * effectiveRate(s, opts.sstWaived)) / 10000;
  }
  return Math.round(tax);
}

/** The marginal rate (bp) that applies to the next paisa of income at this level. */
export function marginalRateBp(assessablePaisa: number, slabs: TaxSlab[], opts: { sstWaived: boolean }): number {
  let rate = 0;
  for (const s of ordered(slabs)) {
    if (assessablePaisa > s.lower_paisa) rate = effectiveRate(s, opts.sstWaived);
  }
  return rate;
}
