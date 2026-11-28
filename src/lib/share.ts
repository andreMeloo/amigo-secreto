/**
 * Link building and manual sharing helpers (WhatsApp wa.me links, Web Share
 * API and clipboard). No messaging API is used: the app can only know that
 * the organizer *started* a sharing action, never that a message was
 * delivered or read.
 */

export const DEFAULT_SHARE_TEMPLATE = `Olá, {nome}! 🎁
O sorteio da nossa confraternização ({evento}) foi realizado!
Você já pode descobrir quem você tirou: {categorias}.
Acesse seu link exclusivo:
{link}
🤫 Guarde seu resultado em segredo e não compartilhe este link com ninguém!`;

export const DEFAULT_REGISTRATION_TEMPLATE = `Oi, pessoal! 🎉
Estamos organizando o {evento}.
Faça sua inscrição e conte suas preferências de presente pelo link:
{link}`;

/** Base URL of the published app, always ending with "/". */
export function appBaseUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_SITE_URL as string | undefined)?.trim();
  if (configured) return configured.endsWith('/') ? configured : `${configured}/`;
  const base = import.meta.env.BASE_URL || '/';
  return `${window.location.origin}${base.endsWith('/') ? base : `${base}/`}`;
}

/** Secret links use the URL fragment (#), which browsers never send to the server. */
export function buildRevealUrl(token: string): string {
  return `${appBaseUrl()}#/reveal/${token}`;
}

export function buildRegistrationUrl(token: string): string {
  return `${appBaseUrl()}#/register/${token}`;
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export interface TemplateValues {
  nome?: string;
  evento?: string;
  categorias?: string;
  link: string;
  data?: string;
}

export function renderTemplate(template: string | null | undefined, values: TemplateValues): string {
  const source = template?.trim() ? template : DEFAULT_SHARE_TEMPLATE;
  let text = source.replace(/\{(nome|evento|categorias|link|data)\}/g, (_, key: keyof TemplateValues) => values[key] ?? '');
  // The link is mandatory: append it if the custom template forgot it.
  if (!source.includes('{link}')) text = `${text.trimEnd()}\n${values.link}`;
  return text;
}

/** wa.me link. With a phone number opens that chat; without, lets the user pick a contact. */
export function buildWhatsAppUrl(message: string, phone?: string | null): string {
  const text = encodeURIComponent(message);
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Web Share API when available (mobile), clipboard otherwise. */
export async function shareText(text: string, title?: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(title ? { title, text } : { text });
      return 'shared';
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyToClipboard(text)) ? 'copied' : 'failed';
}
