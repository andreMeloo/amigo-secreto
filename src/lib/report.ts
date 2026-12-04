/**
 * Participants report: name, nickname and the answers to each category's
 * questions. Deliberately excludes WhatsApp phone numbers and any draw data.
 */
import type { EventBundle } from './api';
import type { CategoryRow, CustomFieldRow } from './database.types';

export interface ReportOptions {
  /** 'all' or a category id. */
  categoryId: string;
  /** Include self-registrations still awaiting approval. */
  includePending: boolean;
}

export interface ReportRow {
  participantId: string;
  fullName: string;
  nickname: string;
  pending: boolean;
  /** One answer per field of the section, in field order ('' when unanswered). */
  answers: string[];
}

export interface ReportSection {
  /** null = participants not enrolled in any category. */
  category: CategoryRow | null;
  fields: CustomFieldRow[];
  rows: ReportRow[];
}

export function buildReport(bundle: EventBundle, options: ReportOptions): ReportSection[] {
  const participants = bundle.participants
    .filter((p) => options.includePending || p.registration_status === 'approved')
    .slice()
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'));
  const valueOf = new Map(bundle.values.map((v) => [`${v.participant_id}:${v.field_id}`, v.value]));
  const membership = new Set(bundle.memberships.map((m) => `${m.category_id}:${m.participant_id}`));

  const categories = bundle.categories.filter((c) => options.categoryId === 'all' || c.id === options.categoryId);
  const sections: ReportSection[] = categories.map((category) => {
    const fields = bundle.fields
      .filter((f) => f.category_id === category.id)
      .sort((a, b) => a.position - b.position);
    const rows = participants
      .filter((p) => membership.has(`${category.id}:${p.id}`))
      .map((p) => ({
        participantId: p.id,
        fullName: p.full_name,
        nickname: p.nickname?.trim() ?? '',
        pending: p.registration_status !== 'approved',
        answers: fields.map((f) => valueOf.get(`${p.id}:${f.id}`)?.trim() ?? ''),
      }));
    return { category, fields, rows };
  });

  if (options.categoryId === 'all') {
    const enrolled = new Set(bundle.memberships.map((m) => m.participant_id));
    const loose = participants.filter((p) => !enrolled.has(p.id));
    if (loose.length > 0) {
      sections.push({
        category: null,
        fields: [],
        rows: loose.map((p) => ({
          participantId: p.id,
          fullName: p.full_name,
          nickname: p.nickname?.trim() ?? '',
          pending: p.registration_status !== 'approved',
          answers: [],
        })),
      });
    }
  }
  return sections;
}

function csvCell(value: string): string {
  // Neutralize spreadsheet formulas (CSV injection) and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * One block per category (its questions differ), each with Nome; Apelido;
 * then one column per question. Uses ";" and a UTF-8 BOM so
 * Excel in pt-BR opens it with accents and columns intact.
 */
export function reportToCsv(sections: ReportSection[]): string {
  const multipleCategories = sections.filter((s) => s.category).length > 1 || sections.some((s) => !s.category);
  const lines: string[][] = [];

  if (multipleCategories) {
    // Questions differ per category, so each category gets its own header block.
    sections.forEach((section, index) => {
      if (index > 0) lines.push([]);
      lines.push([section.category?.name ?? 'Sem brincadeira']);
      lines.push(['Nome', 'Apelido', ...section.fields.map((f) => f.label)]);
      for (const row of section.rows) lines.push([row.fullName, row.nickname, ...row.answers]);
    });
  } else {
    const section = sections[0];
    lines.push(['Nome', 'Apelido', ...(section?.fields.map((f) => f.label) ?? [])]);
    for (const row of section?.rows ?? []) lines.push([row.fullName, row.nickname, ...row.answers]);
  }
  return `﻿${lines.map((cells) => cells.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'evento'
  );
}
