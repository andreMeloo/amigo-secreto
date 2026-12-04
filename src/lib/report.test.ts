import { describe, expect, it } from 'vitest';
import type { EventBundle } from './api';
import { buildReport, reportToCsv, slugify } from './report';

const ts = '2026-12-01T00:00:00Z';
const cat = (id: string, name: string) =>
  ({ id, event_id: 'e', name, description: null, icon: 'gift', preset: 'custom', min_value: null, max_value: null,
     instructions: null, position: 0, drawn_at: null, created_at: ts, updated_at: ts }) as unknown as EventBundle['categories'][number];
const person = (id: string, full_name: string, nickname: string | null, status: 'approved' | 'pending' = 'approved') =>
  ({ id, event_id: 'e', full_name, nickname, whatsapp_phone: '5585999991234', registration_status: status,
     registration_source: 'organizer', first_revealed_at: null, last_revealed_at: null, reveal_count: 0,
     created_at: ts, updated_at: ts }) as EventBundle['participants'][number];
const field = (id: string, category_id: string, label: string, position: number) =>
  ({ id, event_id: 'e', category_id, label, help_text: null, field_type: 'text', options: [], is_required: false,
     position, created_at: ts }) as EventBundle['fields'][number];

const bundle: EventBundle = {
  categories: [cat('c1', 'Amigo Doce'), cat('c2', 'Amigo Havaiana')],
  fields: [field('f2', 'c1', 'Não gosta de', 1), field('f1', 'c1', 'Chocolate favorito', 0), field('f3', 'c2', 'Número', 0)],
  participants: [person('p2', 'Bruna Lima', 'Bru'), person('p1', 'Ana Souza', null), person('p3', 'Caio', null, 'pending'), person('p4', 'Davi', null)],
  memberships: [
    { event_id: 'e', category_id: 'c1', participant_id: 'p1', created_at: ts },
    { event_id: 'e', category_id: 'c1', participant_id: 'p2', created_at: ts },
    { event_id: 'e', category_id: 'c1', participant_id: 'p3', created_at: ts },
    { event_id: 'e', category_id: 'c2', participant_id: 'p2', created_at: ts },
  ],
  values: [
    { event_id: 'e', participant_id: 'p1', field_id: 'f1', value: 'Ao leite', updated_at: ts },
    { event_id: 'e', participant_id: 'p2', field_id: 'f2', value: 'Coco; "amargo"', updated_at: ts },
    { event_id: 'e', participant_id: 'p2', field_id: 'f3', value: '=38', updated_at: ts },
  ],
  restrictions: [],
  draws: [],
  links: [],
};

describe('buildReport', () => {
  it('groups by category, orders fields and names, excludes pending by default', () => {
    const sections = buildReport(bundle, { categoryId: 'all', includePending: false });
    expect(sections.map((s) => s.category?.name ?? null)).toEqual(['Amigo Doce', 'Amigo Havaiana', null]);
    expect(sections[0]!.fields.map((f) => f.label)).toEqual(['Chocolate favorito', 'Não gosta de']);
    expect(sections[0]!.rows.map((r) => [r.fullName, r.nickname, r.answers])).toEqual([
      ['Ana Souza', '', ['Ao leite', '']],
      ['Bruna Lima', 'Bru', ['', 'Coco; "amargo"']],
    ]);
    expect(sections[2]!.rows.map((r) => r.fullName)).toEqual(['Davi']);
  });

  it('includes pending participants when asked and filters by category', () => {
    const sections = buildReport(bundle, { categoryId: 'c1', includePending: true });
    expect(sections).toHaveLength(1);
    expect(sections[0]!.rows.map((r) => [r.fullName, r.pending])).toEqual([
      ['Ana Souza', false], ['Bruna Lima', false], ['Caio', true],
    ]);
  });
});

describe('reportToCsv', () => {
  it('never includes phone numbers and escapes values for Excel', () => {
    const csv = reportToCsv(buildReport(bundle, { categoryId: 'all', includePending: true }));
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).not.toContain('99999');
    expect(csv).toContain('Nome;Apelido;Chocolate favorito;Não gosta de');
    expect(csv).toContain('Bruna Lima;Bru;;"Coco; ""amargo"""');
    expect(csv).toContain("Bruna Lima;Bru;'=38");
  });

  it('uses a single header when one category is selected', () => {
    const csv = reportToCsv(buildReport(bundle, { categoryId: 'c2', includePending: false }));
    expect(csv).toBe('﻿Nome;Apelido;Número\r\nBruna Lima;Bru;\'=38\r\n');
  });
});

it('slugify', () => {
  expect(slugify('Natal da Família 2026!')).toBe('natal-da-familia-2026');
});
