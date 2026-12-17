/** League of Legends tiers, roles and the strength scale used for balancing. */

export const ROLES = ['top', 'jungle', 'mid', 'adc', 'support'] as const;
export type Role = (typeof ROLES)[number];
export type RolePreference = Role | 'fill';

export const ROLE_LABELS: Record<RolePreference, string> = {
  top: 'Top',
  jungle: 'Jungle',
  mid: 'Mid',
  adc: 'ADC',
  support: 'Suporte',
  fill: 'Qualquer rota',
};

export const TIERS = [
  'unranked', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'emerald', 'diamond', 'master', 'grandmaster', 'challenger',
] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_LABELS: Record<Tier, string> = {
  unranked: 'Sem elo',
  iron: 'Ferro',
  bronze: 'Bronze',
  silver: 'Prata',
  gold: 'Ouro',
  platinum: 'Platina',
  emerald: 'Esmeralda',
  diamond: 'Diamante',
  master: 'Mestre',
  grandmaster: 'Grão-Mestre',
  challenger: 'Desafiante',
};

/** Tiers without divisions (I–IV). */
export const APEX_TIERS: ReadonlySet<Tier> = new Set(['unranked', 'master', 'grandmaster', 'challenger']);

export function tierHasDivision(tier: Tier): boolean {
  return !APEX_TIERS.has(tier);
}

const DIVISION_LABELS = ['', 'I', 'II', 'III', 'IV'];

export function formatTier(tier: Tier, division: number | null | undefined): string {
  if (!tierHasDivision(tier) || !division) return TIER_LABELS[tier];
  return `${TIER_LABELS[tier]} ${DIVISION_LABELS[division] ?? ''}`.trim();
}

/** Points used to balance teams: one division = one point. */
export const UNRANKED_POINTS = 9; // same as Silver IV

export function tierPoints(tier: Tier, division: number | null | undefined): number {
  switch (tier) {
    case 'unranked':
      return UNRANKED_POINTS;
    case 'master':
      return 30;
    case 'grandmaster':
      return 33;
    case 'challenger':
      return 36;
    default: {
      const index = TIERS.indexOf(tier) - 1; // iron = 0 … diamond = 6
      const div = division && division >= 1 && division <= 4 ? division : 4;
      return index * 4 + (5 - div); // Iron IV = 1 … Diamond I = 28
    }
  }
}

export function roleOrder(role: string | null | undefined): number {
  const i = ROLES.indexOf(role as Role);
  return i === -1 ? ROLES.length : i;
}
