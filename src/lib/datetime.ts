export const DEFAULT_TIMEZONE = 'America/Fortaleza';

/** Formats a UTC timestamp in pt-BR using the event timezone. */
export function formatDateTime(iso: string | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Formats an event date (YYYY-MM-DD, no timezone shift) and optional time (HH:MM[:SS]). */
export function formatEventDate(date: string | null | undefined, time?: string | null, long = false): string {
  if (!date) return 'Data a definir';
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 'Data a definir';
  const asUtc = new Date(Date.UTC(y, m - 1, d, 12));
  const options: Intl.DateTimeFormatOptions = long
    ? { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
    : { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' };
  const text = new Intl.DateTimeFormat('pt-BR', options).format(asUtc);
  const hhmm = time ? time.slice(0, 5) : '';
  return hhmm ? `${text} às ${hhmm.replace(':', 'h')}` : text;
}

export const COMMON_TIMEZONES: Array<{ value: string; label: string }> = [
  { value: 'America/Fortaleza', label: 'Fortaleza / Nordeste (UTC−3)' },
  { value: 'America/Sao_Paulo', label: 'São Paulo / Brasília (UTC−3)' },
  { value: 'America/Recife', label: 'Recife (UTC−3)' },
  { value: 'America/Bahia', label: 'Salvador (UTC−3)' },
  { value: 'America/Belem', label: 'Belém (UTC−3)' },
  { value: 'America/Manaus', label: 'Manaus (UTC−4)' },
  { value: 'America/Cuiaba', label: 'Cuiabá (UTC−4)' },
  { value: 'America/Porto_Velho', label: 'Porto Velho (UTC−4)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco (UTC−5)' },
  { value: 'America/Noronha', label: 'Fernando de Noronha (UTC−2)' },
];
