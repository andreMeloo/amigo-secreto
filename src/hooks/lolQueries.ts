import { useQuery } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import {
  getHistory,
  getMyModules,
  getPublicView,
  getTournamentBundle,
  listPlayers,
  listRestrictions,
  listSeasons,
  listTournaments,
} from '../lib/lol/api';

export const lolKeys = {
  modules: (userId: string) => ['modules', userId] as const,
  players: ['lol', 'players'] as const,
  restrictions: ['lol', 'restrictions'] as const,
  seasons: ['lol', 'seasons'] as const,
  tournaments: ['lol', 'tournaments'] as const,
  tournament: (id: string) => ['lol', 'tournament', id] as const,
  history: (seasonId: string | null) => ['lol', 'history', seasonId ?? 'all'] as const,
  publicView: (slug: string) => ['lol', 'public', slug] as const,
};

export function useModulesQuery() {
  const { user } = useAuth();
  return useQuery({
    queryKey: lolKeys.modules(user?.id ?? 'anon'),
    queryFn: getMyModules,
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  });
}

export const usePlayersQuery = () => useQuery({ queryKey: lolKeys.players, queryFn: listPlayers });
export const useRestrictionsQuery = () => useQuery({ queryKey: lolKeys.restrictions, queryFn: listRestrictions });
export const useSeasonsQuery = () => useQuery({ queryKey: lolKeys.seasons, queryFn: listSeasons });
export const useTournamentsQuery = () => useQuery({ queryKey: lolKeys.tournaments, queryFn: listTournaments });

export function useTournamentBundleQuery(id: string) {
  return useQuery({ queryKey: lolKeys.tournament(id), queryFn: () => getTournamentBundle(id) });
}

export function useHistoryQuery(seasonId: string | null) {
  return useQuery({ queryKey: lolKeys.history(seasonId), queryFn: () => getHistory(seasonId) });
}

export function usePublicViewQuery(slug: string) {
  return useQuery({
    queryKey: lolKeys.publicView(slug),
    queryFn: () => getPublicView(slug),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}
