import type { Tone } from '../../components/ui/primitives';
import type { LolPlayerRow, TournamentFormat, TournamentStatus } from './types';
import { TIERS, TIER_LABELS, tierHasDivision, tierPoints, type Tier } from './tiers';

export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  round_robin: 'Pontos corridos',
  single_elimination: 'Mata-mata',
  groups_knockout: 'Grupos + mata-mata',
};

export const FORMAT_DESCRIPTIONS: Record<TournamentFormat, string> = {
  round_robin: 'Todos jogam contra todos. Vence quem somar mais pontos (3 por série vencida).',
  single_elimination: 'Chaveamento eliminatório: quem perde sai. Byes automáticos quando faltar time.',
  groups_knockout: 'Fase de grupos em pontos corridos; os melhores de cada grupo vão para o mata-mata.',
};

export const STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: 'Montando',
  teams_ready: 'Times definidos',
  in_progress: 'Em andamento',
  finished: 'Encerrado',
};

export const STATUS_TONES: Record<TournamentStatus, Tone> = {
  draft: 'neutral',
  teams_ready: 'sky',
  in_progress: 'gold',
  finished: 'leaf',
};

export function playerStrength(p: Pick<LolPlayerRow, 'tier' | 'division'>): number {
  return tierPoints(p.tier, p.division);
}

/** Closest tier label for an average of points (e.g. a team average). */
export function averageTierLabel(points: number): string {
  let best = { label: TIER_LABELS.iron, diff: Infinity };
  for (const tier of TIERS as readonly Tier[]) {
    if (tier === 'unranked') continue;
    const divisions = tierHasDivision(tier) ? [4, 3, 2, 1] : [null];
    for (const d of divisions) {
      const diff = Math.abs(tierPoints(tier, d) - points);
      if (diff < best.diff) {
        best = { label: d ? `${TIER_LABELS[tier]} ${['', 'I', 'II', 'III', 'IV'][d]}` : TIER_LABELS[tier], diff };
      }
    }
  }
  return best.label;
}

export const TIER_TONES: Record<Tier, string> = {
  unranked: 'bg-cream-200 text-ink-soft',
  iron: 'bg-stone-200 text-stone-700',
  bronze: 'bg-orange-100 text-orange-800',
  silver: 'bg-slate-200 text-slate-700',
  gold: 'bg-amber-100 text-amber-800',
  platinum: 'bg-teal-100 text-teal-800',
  emerald: 'bg-emerald-100 text-emerald-800',
  diamond: 'bg-sky-100 text-sky-800',
  master: 'bg-purple-100 text-purple-800',
  grandmaster: 'bg-rose-100 text-rose-800',
  challenger: 'bg-yellow-100 text-yellow-800',
};
