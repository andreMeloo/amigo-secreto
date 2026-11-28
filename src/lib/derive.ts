import type { EventBundle } from './api';
import type { CategoryRow, CustomFieldRow, ParticipantRow } from './database.types';
import { computeParticipantStatus, type CategoryState, type ParticipantStatus } from './statuses';

export function displayName(p: Pick<ParticipantRow, 'full_name' | 'nickname'>): string {
  return p.nickname?.trim() || p.full_name;
}

export function categoryIdsOf(bundle: EventBundle, participantId: string): string[] {
  return bundle.memberships.filter((m) => m.participant_id === participantId).map((m) => m.category_id);
}

export function membersOf(bundle: EventBundle, categoryId: string): ParticipantRow[] {
  const ids = new Set(bundle.memberships.filter((m) => m.category_id === categoryId).map((m) => m.participant_id));
  return bundle.participants.filter((p) => ids.has(p.id));
}

export function isDrawn(category: Pick<CategoryRow, 'drawn_at'>): boolean {
  return category.drawn_at !== null;
}

/** Required fields (of the participant's categories) without a value. */
export function missingRequiredFields(bundle: EventBundle, participantId: string): CustomFieldRow[] {
  const cats = new Set(categoryIdsOf(bundle, participantId));
  const filled = new Set(bundle.values.filter((v) => v.participant_id === participantId).map((v) => v.field_id));
  return bundle.fields.filter((f) => f.is_required && cats.has(f.category_id) && !filled.has(f.id));
}

export function categoryState(bundle: EventBundle, category: CategoryRow): CategoryState {
  if (isDrawn(category)) return 'drawn';
  const approved = membersOf(bundle, category.id).filter((p) => p.registration_status === 'approved');
  return approved.length >= 2 ? 'ready' : 'pending_configuration';
}

export interface ParticipantView {
  participant: ParticipantRow;
  categories: CategoryRow[];
  status: ParticipantStatus;
  linkCreatedAt: string | null;
  missing: CustomFieldRow[];
}

export function participantViews(bundle: EventBundle): ParticipantView[] {
  const drawnIds = new Set(bundle.categories.filter(isDrawn).map((c) => c.id));
  const linkByParticipant = new Map(bundle.links.map((l) => [l.participant_id, l.link_created_at]));
  return bundle.participants.map((participant) => {
    const catIds = categoryIdsOf(bundle, participant.id);
    const categories = bundle.categories.filter((c) => catIds.includes(c.id));
    return {
      participant,
      categories,
      linkCreatedAt: linkByParticipant.get(participant.id) ?? null,
      missing: missingRequiredFields(bundle, participant.id),
      status: computeParticipantStatus({
        approved: participant.registration_status === 'approved',
        inDrawnCategory: catIds.some((id) => drawnIds.has(id)),
        hasActiveLink: linkByParticipant.has(participant.id),
        firstRevealedAt: participant.first_revealed_at,
      }),
    };
  });
}

export interface EventMetrics {
  participants: number;
  approved: number;
  pending: number;
  categories: number;
  drawnCategories: number;
  withResults: number;
  linksGenerated: number;
  revealed: number;
  pendingReveal: number;
  revealPercent: number;
}

export function eventMetrics(bundle: EventBundle): EventMetrics {
  const views = participantViews(bundle);
  const withResults = views.filter((v) => v.status === 'no_link' || v.status === 'awaiting_reveal' || v.status === 'revealed');
  const revealed = views.filter((v) => v.status === 'revealed').length;
  return {
    participants: bundle.participants.length,
    approved: bundle.participants.filter((p) => p.registration_status === 'approved').length,
    pending: bundle.participants.filter((p) => p.registration_status === 'pending').length,
    categories: bundle.categories.length,
    drawnCategories: bundle.categories.filter(isDrawn).length,
    withResults: withResults.length,
    linksGenerated: bundle.links.length,
    revealed,
    pendingReveal: withResults.length - revealed,
    revealPercent: withResults.length === 0 ? 0 : (revealed / withResults.length) * 100,
  };
}

/** Case/accent-insensitive search. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}
