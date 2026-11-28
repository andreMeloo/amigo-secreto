/**
 * Data access layer. Every function throws an AppError with a PT-BR message.
 *
 * Organizer data is read straight from tables protected by RLS. Sensitive
 * operations (draw, links, reveal, registration) go through database
 * functions. There is intentionally NO function that returns assignments to
 * the organizer.
 */
import { supabase } from './supabase';
import { AppError, toAppError } from './errors';
import type {
  CategoryInsert,
  CategoryParticipantRow,
  CategoryRow,
  CustomFieldRow,
  DrawRow,
  EventInsert,
  EventRow,
  FieldType,
  FieldValueRow,
  ParticipantRow,
  RegistrationStatus,
  RestrictionInsert,
  RestrictionRow,
} from './database.types';
import type { FieldDraft } from './presets';

function unwrap<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw toAppError(result.error);
  return result.data as NonNullable<T>;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
export async function listEvents(): Promise<EventRow[]> {
  return unwrap(await supabase.from('events').select('*').order('created_at', { ascending: false }));
}

export async function getEvent(eventId: string): Promise<EventRow> {
  const data = unwrap(await supabase.from('events').select('*').eq('id', eventId).maybeSingle());
  if (!data) throw new AppError('NOT_FOUND', 'Evento não encontrado.');
  return data;
}

export async function createEvent(input: EventInsert): Promise<EventRow> {
  return unwrap(await supabase.from('events').insert(input).select('*').single());
}

export async function updateEvent(eventId: string, patch: Partial<EventInsert>): Promise<EventRow> {
  return unwrap(await supabase.from('events').update(patch).eq('id', eventId).select('*').single());
}

export async function archiveEvent(eventId: string): Promise<void> {
  unwrap(await supabase.rpc('archive_event', { p_event_id: eventId }));
}

export async function unarchiveEvent(eventId: string): Promise<void> {
  unwrap(await supabase.rpc('unarchive_event', { p_event_id: eventId }));
}

export async function deleteEvent(eventId: string, confirmationName: string): Promise<void> {
  unwrap(await supabase.rpc('delete_event', { p_event_id: eventId, p_confirmation_name: confirmationName }));
}

// ---------------------------------------------------------------------------
// Event bundle (everything the admin screens need, without assignments)
// ---------------------------------------------------------------------------
export interface LinkStatus {
  participant_id: string;
  link_created_at: string;
  link_last_used_at: string | null;
}

export interface EventBundle {
  categories: CategoryRow[];
  fields: CustomFieldRow[];
  participants: ParticipantRow[];
  memberships: CategoryParticipantRow[];
  values: FieldValueRow[];
  restrictions: RestrictionRow[];
  draws: DrawRow[];
  links: LinkStatus[];
}

export async function getEventBundle(eventId: string): Promise<EventBundle> {
  const [categories, fields, participants, memberships, values, restrictions, draws, links] = await Promise.all([
    supabase.from('gift_exchange_categories').select('*').eq('event_id', eventId).order('position').order('created_at'),
    supabase.from('category_custom_fields').select('*').eq('event_id', eventId).order('position').order('created_at'),
    supabase.from('participants').select('*').eq('event_id', eventId).order('full_name'),
    supabase.from('category_participants').select('*').eq('event_id', eventId),
    supabase.from('participant_field_values').select('*').eq('event_id', eventId),
    supabase.from('draw_restrictions').select('*').eq('event_id', eventId).order('created_at'),
    supabase
      .from('draws')
      .select('id, event_id, category_id, performed_by, participant_count, method, attempts, created_at')
      .eq('event_id', eventId),
    supabase.rpc('get_link_statuses', { p_event_id: eventId }),
  ]);
  return {
    categories: unwrap(categories),
    fields: unwrap(fields),
    participants: unwrap(participants),
    memberships: unwrap(memberships),
    values: unwrap(values),
    restrictions: unwrap(restrictions),
    draws: unwrap(draws),
    links: (links.error ? unwrap(links) : links.data) ?? [],
  };
}

// ---------------------------------------------------------------------------
// Categories + custom fields
// ---------------------------------------------------------------------------
export interface CategoryInput {
  name: string;
  description: string | null;
  icon: string;
  min_value: number | null;
  max_value: number | null;
  instructions: string | null;
}

function cleanFields(fields: FieldDraft[]) {
  return fields
    .filter((f) => f.label.trim() !== '')
    .map((f, index) => ({
      label: f.label.trim(),
      help_text: f.help_text.trim() || null,
      field_type: f.field_type,
      options: f.field_type === 'select' ? f.options.map((o) => o.trim()).filter(Boolean) : [],
      is_required: f.is_required,
      position: index,
    }));
}

export async function createCategory(
  eventId: string,
  input: CategoryInput & { preset: CategoryInsert['preset']; position: number },
  fields: FieldDraft[],
): Promise<CategoryRow> {
  const category = unwrap(
    await supabase
      .from('gift_exchange_categories')
      .insert({ event_id: eventId, ...input })
      .select('*')
      .single(),
  );
  const rows = cleanFields(fields).map((f) => ({ ...f, event_id: eventId, category_id: category.id }));
  if (rows.length > 0) {
    const res = await supabase.from('category_custom_fields').insert(rows);
    if (res.error) {
      await supabase.from('gift_exchange_categories').delete().eq('id', category.id);
      throw toAppError(res.error);
    }
  }
  return category;
}

export async function updateCategory(
  category: CategoryRow,
  input: CategoryInput,
  fields: FieldDraft[],
  existing: CustomFieldRow[],
): Promise<void> {
  unwrap(await supabase.from('gift_exchange_categories').update(input).eq('id', category.id).select('id'));

  const cleaned = cleanFields(fields);
  const keptIds = new Set(fields.filter((f) => f.id && f.label.trim()).map((f) => f.id!));
  const removed = existing.filter((f) => !keptIds.has(f.id)).map((f) => f.id);
  if (removed.length > 0) unwrap(await supabase.from('category_custom_fields').delete().in('id', removed));

  for (const [index, draft] of fields.filter((f) => f.label.trim() !== '').entries()) {
    const row = cleaned[index]!;
    if (draft.id) {
      unwrap(
        await supabase
          .from('category_custom_fields')
          .update({
            label: row.label,
            help_text: row.help_text,
            field_type: row.field_type,
            options: row.options,
            is_required: row.is_required,
            position: row.position,
          })
          .eq('id', draft.id)
          .select('id'),
      );
    } else {
      unwrap(
        await supabase
          .from('category_custom_fields')
          .insert({ ...row, event_id: category.event_id, category_id: category.id })
          .select('id'),
      );
    }
  }
}

export async function deleteCategory(categoryId: string): Promise<void> {
  unwrap(await supabase.from('gift_exchange_categories').delete().eq('id', categoryId));
}

// ---------------------------------------------------------------------------
// Participants
// ---------------------------------------------------------------------------
export interface ParticipantInput {
  full_name: string;
  nickname: string | null;
  whatsapp_phone: string | null;
  categoryIds: string[];
  /** field_id -> value ('' removes the value) */
  values: Record<string, string>;
}

async function syncMembershipsAndValues(
  eventId: string,
  participantId: string,
  input: ParticipantInput,
  currentCategoryIds: string[],
  currentValues: FieldValueRow[],
  fields: CustomFieldRow[],
) {
  const target = new Set(input.categoryIds);
  const current = new Set(currentCategoryIds);
  const toAdd = [...target].filter((id) => !current.has(id));
  const toRemove = [...current].filter((id) => !target.has(id));

  if (toRemove.length > 0) {
    unwrap(
      await supabase
        .from('category_participants')
        .delete()
        .eq('participant_id', participantId)
        .in('category_id', toRemove),
    );
  }
  if (toAdd.length > 0) {
    unwrap(
      await supabase
        .from('category_participants')
        .insert(toAdd.map((category_id) => ({ event_id: eventId, category_id, participant_id: participantId }))),
    );
  }

  const relevantFields = fields.filter((f) => target.has(f.category_id));
  const valueByField = new Map(currentValues.map((v) => [v.field_id, v.value]));
  // Note: no upsert here. PostgREST's upsert updates every column of the
  // payload, but organizers may only UPDATE the `value` column (column-level
  // privilege), so new answers are inserted and existing ones updated.
  const inserts: Array<{ event_id: string; participant_id: string; field_id: string; value: string }> = [];
  const updates: Array<{ field_id: string; value: string }> = [];
  const deletes: string[] = [];
  for (const f of relevantFields) {
    const next = (input.values[f.id] ?? '').trim();
    const prev = valueByField.get(f.id);
    if (next === '' && prev !== undefined) deletes.push(f.id);
    else if (next !== '' && prev === undefined)
      inserts.push({ event_id: eventId, participant_id: participantId, field_id: f.id, value: next });
    else if (next !== '' && next !== prev) updates.push({ field_id: f.id, value: next });
  }
  // values of categories the participant left
  for (const v of currentValues) {
    const f = fields.find((x) => x.id === v.field_id);
    if (f && !target.has(f.category_id)) deletes.push(v.field_id);
  }
  if (deletes.length > 0) {
    unwrap(
      await supabase
        .from('participant_field_values')
        .delete()
        .eq('participant_id', participantId)
        .in('field_id', deletes),
    );
  }
  if (inserts.length > 0) {
    unwrap(await supabase.from('participant_field_values').insert(inserts));
  }
  for (const u of updates) {
    unwrap(
      await supabase
        .from('participant_field_values')
        .update({ value: u.value })
        .eq('participant_id', participantId)
        .eq('field_id', u.field_id),
    );
  }
}

export async function createParticipant(
  eventId: string,
  input: ParticipantInput,
  fields: CustomFieldRow[],
): Promise<ParticipantRow> {
  const participant = unwrap(
    await supabase
      .from('participants')
      .insert({
        event_id: eventId,
        full_name: input.full_name,
        nickname: input.nickname,
        whatsapp_phone: input.whatsapp_phone,
      })
      .select('*')
      .single(),
  );
  try {
    await syncMembershipsAndValues(eventId, participant.id, input, [], [], fields);
  } catch (error) {
    await supabase.from('participants').delete().eq('id', participant.id);
    throw error;
  }
  return participant;
}

export async function updateParticipant(
  participant: ParticipantRow,
  input: ParticipantInput,
  bundle: EventBundle,
): Promise<void> {
  unwrap(
    await supabase
      .from('participants')
      .update({ full_name: input.full_name, nickname: input.nickname, whatsapp_phone: input.whatsapp_phone })
      .eq('id', participant.id)
      .select('id'),
  );
  await syncMembershipsAndValues(
    participant.event_id,
    participant.id,
    input,
    bundle.memberships.filter((m) => m.participant_id === participant.id).map((m) => m.category_id),
    bundle.values.filter((v) => v.participant_id === participant.id),
    bundle.fields,
  );
}

export async function setParticipantStatus(participantId: string, status: RegistrationStatus): Promise<void> {
  unwrap(
    await supabase.from('participants').update({ registration_status: status }).eq('id', participantId).select('id'),
  );
}

export async function deleteParticipant(participantId: string): Promise<void> {
  unwrap(await supabase.from('participants').delete().eq('id', participantId));
}

export async function bulkCreateParticipants(eventId: string, names: string[], categoryIds: string[]): Promise<number> {
  const rows = unwrap(
    await supabase
      .from('participants')
      .insert(names.map((full_name) => ({ event_id: eventId, full_name })))
      .select('id'),
  );
  if (categoryIds.length > 0 && rows.length > 0) {
    unwrap(
      await supabase.from('category_participants').insert(
        rows.flatMap((p) =>
          categoryIds.map((category_id) => ({ event_id: eventId, category_id, participant_id: p.id })),
        ),
      ),
    );
  }
  return rows.length;
}

// ---------------------------------------------------------------------------
// Restrictions
// ---------------------------------------------------------------------------
export async function createRestriction(input: RestrictionInsert): Promise<void> {
  unwrap(await supabase.from('draw_restrictions').insert(input));
}

export async function deleteRestriction(id: string): Promise<void> {
  unwrap(await supabase.from('draw_restrictions').delete().eq('id', id));
}

// ---------------------------------------------------------------------------
// Draw
// ---------------------------------------------------------------------------
export interface DrawPreviewCategory {
  category_id: string;
  name: string;
  icon: string;
  drawn_at: string | null;
  participant_count: number;
  pending_count: number;
  restriction_count: number;
  missing_required: Array<{ participant: string; fields: string[] }>;
  feasible: boolean | null;
}

export async function previewDraw(eventId: string): Promise<DrawPreviewCategory[]> {
  const data = unwrap(await supabase.rpc('preview_draw', { p_event_id: eventId })) as unknown as {
    categories: DrawPreviewCategory[];
  };
  return data.categories;
}

export async function performDraw(eventId: string, categoryIds: string[]): Promise<void> {
  unwrap(await supabase.rpc('perform_draw', { p_event_id: eventId, p_category_ids: categoryIds }));
}

export async function resetDraw(
  categoryId: string,
  confirmation: string,
): Promise<{ affected_participants: number; previously_revealed: number; revoked_links: number }> {
  return unwrap(
    await supabase.rpc('reset_draw', { p_category_id: categoryId, p_confirmation: confirmation }),
  ) as unknown as { affected_participants: number; previously_revealed: number; revoked_links: number };
}

/** Inserts an approved participant into an already drawn category without redrawing it. */
export async function addParticipantToDrawnCategory(categoryId: string, participantId: string): Promise<void> {
  unwrap(
    await supabase.rpc('add_participant_to_drawn_category', { p_category_id: categoryId, p_participant_id: participantId }),
  );
}

// ---------------------------------------------------------------------------
// Secret links
// ---------------------------------------------------------------------------
export async function generateAccessLinks(eventId: string): Promise<Array<{ participant_id: string; token: string }>> {
  const data = unwrap(await supabase.rpc('generate_access_links', { p_event_id: eventId })) as unknown as {
    links: Array<{ participant_id: string; token: string }>;
  };
  return data.links;
}

export async function regenerateAccessLink(participantId: string): Promise<string> {
  const data = unwrap(await supabase.rpc('regenerate_access_link', { p_participant_id: participantId })) as unknown as {
    token: string;
  };
  return data.token;
}

// ---------------------------------------------------------------------------
// Registration link
// ---------------------------------------------------------------------------
export async function createRegistrationLink(eventId: string): Promise<string> {
  const data = unwrap(await supabase.rpc('create_registration_link', { p_event_id: eventId })) as unknown as {
    token: string;
  };
  return data.token;
}

export async function revokeRegistrationLink(eventId: string): Promise<void> {
  unwrap(await supabase.rpc('revoke_registration_link', { p_event_id: eventId }));
}

export async function getRegistrationLinkStatus(eventId: string): Promise<{ exists: boolean; created_at: string | null }> {
  return unwrap(await supabase.rpc('get_registration_link_status', { p_event_id: eventId })) as unknown as {
    exists: boolean;
    created_at: string | null;
  };
}

// ---------------------------------------------------------------------------
// Public (participants, no account)
// ---------------------------------------------------------------------------
export interface PublicEventInfo {
  name: string;
  description?: string | null;
  event_date: string | null;
  event_time: string | null;
  location: string | null;
  instructions?: string | null;
  timezone: string;
}

export type RevealLanding =
  | {
      status: 'ok';
      event: PublicEventInfo;
      participant: { name: string; full_name: string };
      categories: Array<{ name: string; icon: string }>;
      has_revealed: boolean;
    }
  | { status: 'invalid' | 'revoked' | 'rate_limited' };

export interface RevealResultItem {
  category: string;
  icon: string;
  description: string | null;
  instructions: string | null;
  min_value: number | null;
  max_value: number | null;
  recipient: { name: string; full_name: string };
  fields: Array<{ label: string; value: string }>;
}

export type RevealResponse =
  | {
      status: 'ok';
      event: PublicEventInfo;
      participant: { name: string };
      first_revealed_at: string;
      results: RevealResultItem[];
    }
  | { status: 'invalid' | 'revoked' | 'rate_limited' };

export async function getRevealLanding(token: string): Promise<RevealLanding> {
  return unwrap(await supabase.rpc('get_reveal_landing', { p_token: token })) as unknown as RevealLanding;
}

export async function revealResults(token: string): Promise<RevealResponse> {
  return unwrap(await supabase.rpc('reveal_results', { p_token: token })) as unknown as RevealResponse;
}

export interface RegistrationField {
  id: string;
  label: string;
  help_text: string | null;
  field_type: FieldType;
  options: string[];
  is_required: boolean;
}

export interface RegistrationCategory {
  id: string;
  name: string;
  icon: string;
  description: string | null;
  instructions: string | null;
  min_value: number | null;
  max_value: number | null;
  fields: RegistrationField[];
}

export type RegistrationForm =
  | { status: 'ok'; event: PublicEventInfo; categories: RegistrationCategory[] }
  | { status: 'closed'; event: { name: string } }
  | { status: 'invalid' | 'rate_limited' };

export async function getRegistrationForm(token: string): Promise<RegistrationForm> {
  return unwrap(await supabase.rpc('get_registration_form', { p_token: token })) as unknown as RegistrationForm;
}

export interface RegistrationPayload {
  full_name: string;
  nickname: string | null;
  whatsapp_phone: string | null;
  category_ids: string[];
  values: Record<string, string>;
}

export type RegistrationResult =
  | { status: 'ok' }
  | { status: 'error'; code: string; field?: string }
  | { status: 'invalid' | 'closed' | 'rate_limited' };

export async function submitRegistration(token: string, payload: RegistrationPayload): Promise<RegistrationResult> {
  return unwrap(
    await supabase.rpc('submit_registration', {
      p_token: token,
      p_payload: payload as unknown as Record<string, string>,
    }),
  ) as unknown as RegistrationResult;
}
