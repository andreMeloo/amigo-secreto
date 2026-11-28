import type { EventStatus } from './database.types';

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Rascunho',
  registration_open: 'Inscrições abertas',
  registration_closed: 'Inscrições encerradas',
  draw_completed: 'Sorteio realizado',
  archived: 'Arquivado',
};

export const EVENT_STATUS_TONES: Record<EventStatus, 'neutral' | 'gold' | 'sky' | 'leaf' | 'muted'> = {
  draft: 'neutral',
  registration_open: 'gold',
  registration_closed: 'sky',
  draw_completed: 'leaf',
  archived: 'muted',
};

export type ParticipantStatus = 'pending_approval' | 'awaiting_draw' | 'no_link' | 'awaiting_reveal' | 'revealed';

export const PARTICIPANT_STATUS_LABELS: Record<ParticipantStatus, string> = {
  pending_approval: 'Inscrição pendente',
  awaiting_draw: 'Aguardando sorteio',
  no_link: 'Link não gerado',
  awaiting_reveal: 'Aguardando revelação',
  revealed: 'Revelado',
};

export const PARTICIPANT_STATUS_TONES: Record<ParticipantStatus, 'neutral' | 'gold' | 'sky' | 'leaf' | 'berry'> = {
  pending_approval: 'berry',
  awaiting_draw: 'neutral',
  no_link: 'gold',
  awaiting_reveal: 'sky',
  revealed: 'leaf',
};

export function computeParticipantStatus(input: {
  approved: boolean;
  inDrawnCategory: boolean;
  hasActiveLink: boolean;
  firstRevealedAt: string | null;
}): ParticipantStatus {
  if (!input.approved) return 'pending_approval';
  if (!input.inDrawnCategory) return 'awaiting_draw';
  if (input.firstRevealedAt) return 'revealed';
  if (!input.hasActiveLink) return 'no_link';
  return 'awaiting_reveal';
}

export type CategoryState = 'pending_configuration' | 'ready' | 'drawn';

export const CATEGORY_STATE_LABELS: Record<CategoryState, string> = {
  pending_configuration: 'Configuração pendente',
  ready: 'Pronta para sortear',
  drawn: 'Sorteio realizado',
};
