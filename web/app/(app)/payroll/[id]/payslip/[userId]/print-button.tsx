'use client';
export function PrintButton() {
  return <button type="button" className="btn small secondary" onClick={() => window.print()}>Print / save PDF</button>;
}
