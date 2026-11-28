import { beforeEach, describe, expect, it } from 'vitest';
import { formatPhone, normalizeWhatsAppPhone } from './phone';
import { buildRevealUrl, buildWhatsAppUrl, joinNames, renderTemplate } from './share';
import { formatDateTime, formatEventDate } from './datetime';
import { formatValueRange, parseMoney } from './money';
import { computeParticipantStatus } from './statuses';
import { linkStore } from './linkStore';
import { messageForCode, toAppError } from './errors';

describe('normalizeWhatsAppPhone', () => {
  it.each([
    ['(85) 99999-1234', '5585999991234'],
    ['85 99999 1234', '5585999991234'],
    ['+55 85 99999-1234', '5585999991234'],
    ['5585999991234', '5585999991234'],
    ['085999991234', '5585999991234'],
    ['(11) 3333-4444', '551133334444'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeWhatsAppPhone(input)).toEqual({ ok: true, value: expected });
  });

  it('accepts empty values (phone is optional)', () => {
    expect(normalizeWhatsAppPhone('')).toEqual({ ok: true, value: null });
    expect(normalizeWhatsAppPhone(null)).toEqual({ ok: true, value: null });
  });

  it.each(['123', '(85) 8999-12345', '00 0000-0000', 'abc'])('rejects %s', (input) => {
    expect(normalizeWhatsAppPhone(input).ok).toBe(false);
  });

  it('accepts explicit international numbers', () => {
    expect(normalizeWhatsAppPhone('+351 912 345 678')).toEqual({ ok: true, value: '351912345678' });
  });

  it('formats Brazilian numbers for display', () => {
    expect(formatPhone('5585999991234')).toBe('(85) 99999-1234');
    expect(formatPhone('551133334444')).toBe('(11) 3333-4444');
  });
});

describe('sharing', () => {
  it('builds reveal links with the token in the URL fragment', () => {
    const url = buildRevealUrl('abc_DEF-123');
    expect(url).toMatch(/\/#\/reveal\/abc_DEF-123$/);
    expect(new URL(url).search).toBe('');
  });

  it('builds wa.me links with an encoded message', () => {
    expect(buildWhatsAppUrl('Olá, Maria! 🎁', '5585999991234')).toBe(
      `https://wa.me/5585999991234?text=${encodeURIComponent('Olá, Maria! 🎁')}`,
    );
    expect(buildWhatsAppUrl('oi')).toBe('https://wa.me/?text=oi');
  });

  it('renders the default template without any draw result', () => {
    const text = renderTemplate(null, {
      nome: 'Maria',
      evento: 'Natal',
      categorias: 'Amigo Doce e Amigo Havaiana',
      link: 'https://x/#/reveal/t',
    });
    expect(text).toContain('Olá, Maria!');
    expect(text).toContain('https://x/#/reveal/t');
    expect(text).toContain('Amigo Doce e Amigo Havaiana');
  });

  it('always includes the link even if a custom template forgets it', () => {
    expect(renderTemplate('Oi {nome}', { nome: 'Ana', link: 'L' })).toBe('Oi Ana\nL');
  });

  it('joins names in Portuguese', () => {
    expect(joinNames(['A'])).toBe('A');
    expect(joinNames(['A', 'B'])).toBe('A e B');
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B e C');
  });
});

describe('dates and money', () => {
  it('formats UTC timestamps in the event timezone (pt-BR)', () => {
    expect(formatDateTime('2026-12-24T22:30:00Z', 'America/Fortaleza')).toBe('24/12/2026, 19:30');
    expect(formatDateTime(null)).toBe('—');
  });

  it('formats event dates without timezone shifts', () => {
    expect(formatEventDate('2026-12-24', '19:30:00')).toBe('24/12/2026 às 19h30');
    expect(formatEventDate(null)).toBe('Data a definir');
  });

  it('parses and formats money', () => {
    expect(parseMoney('49,90')).toBe(49.9);
    expect(parseMoney('R$ 1.234,56')).toBe(1234.56);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('abc')).toBeNaN();
    expect(formatValueRange(20, 50)).toMatch(/R\$\s?20,00 a R\$\s?50,00/);
    expect(formatValueRange(null, null)).toBeNull();
  });
});

describe('participant status', () => {
  const base = { approved: true, inDrawnCategory: true, hasActiveLink: true, firstRevealedAt: null };
  it('computes dashboard statuses', () => {
    expect(computeParticipantStatus({ ...base, approved: false })).toBe('pending_approval');
    expect(computeParticipantStatus({ ...base, inDrawnCategory: false })).toBe('awaiting_draw');
    expect(computeParticipantStatus({ ...base, hasActiveLink: false })).toBe('no_link');
    expect(computeParticipantStatus(base)).toBe('awaiting_reveal');
    expect(computeParticipantStatus({ ...base, firstRevealedAt: '2026-12-01T10:00:00Z' })).toBe('revealed');
  });
});

describe('linkStore', () => {
  beforeEach(() => localStorage.clear());

  it('binds fresh tokens to the active server link and drops replaced ones', () => {
    linkStore.saveTokens('e1', { p1: 'token-1', p2: 'token-2' });
    const created = new Date().toISOString();
    let links = linkStore.reconcile('e1', [
      { participant_id: 'p1', link_created_at: created },
      { participant_id: 'p2', link_created_at: created },
    ]);
    expect(links.p1).toEqual({ token: 'token-1', createdAt: created });

    // p2 regenerated on another device -> server created_at changes -> local token dropped
    links = linkStore.reconcile('e1', [
      { participant_id: 'p1', link_created_at: created },
      { participant_id: 'p2', link_created_at: new Date(Date.now() + 1000).toISOString() },
    ]);
    expect(links.p1?.token).toBe('token-1');
    expect(links.p2).toBeUndefined();
  });

  it('keeps freshly generated tokens while server data is stale', () => {
    linkStore.saveTokens('e2', { p1: 'token-1' });
    expect(linkStore.reconcile('e2', []).p1?.token).toBe('token-1');
  });
});

describe('errors', () => {
  it('maps backend codes to friendly PT-BR messages and never exposes raw errors', () => {
    expect(toAppError({ message: 'DRAW_IMPOSSIBLE', details: 'Amigo Doce' }).message).toContain('Amigo Doce');
    expect(toAppError({ message: 'syntax error at or near "select"' }).message).toBe(
      'Algo deu errado. Tente novamente em instantes.',
    );
    expect(toAppError({ message: 'Invalid login credentials' }).message).toBe('E-mail ou senha incorretos.');
    expect(messageForCode('CATEGORY_DRAWN')).toMatch(/sorteio/);
  });
});
