const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatMoney(value: number | null | undefined): string {
  return value == null ? '' : brl.format(Number(value));
}

export function formatValueRange(min: number | null | undefined, max: number | null | undefined): string | null {
  if (min != null && max != null) return `${formatMoney(min)} a ${formatMoney(max)}`;
  if (min != null) return `a partir de ${formatMoney(min)}`;
  if (max != null) return `até ${formatMoney(max)}`;
  return null;
}

/** Parses "25", "25,50", "R$ 1.234,56" → number | null. Returns NaN on invalid input. */
export function parseMoney(input: string): number | null {
  const t = input.replace(/[R$\s]/g, '').trim();
  if (t === '') return null;
  const normalized = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : Number.NaN;
}
