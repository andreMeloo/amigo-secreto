import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { getEvent, getEventBundle, listEvents } from '../lib/api';

export const queryKeys = {
  events: ['events'] as const,
  event: (id: string) => ['event', id] as const,
  bundle: (id: string) => ['event', id, 'bundle'] as const,
  registration: (id: string) => ['event', id, 'registration'] as const,
};

export function useEventsQuery() {
  return useQuery({ queryKey: queryKeys.events, queryFn: listEvents });
}

export function useEventQuery(eventId: string) {
  return useQuery({ queryKey: queryKeys.event(eventId), queryFn: () => getEvent(eventId) });
}

/** Admin data for one event. `live` enables periodic refresh (revelation monitoring). */
export function useBundleQuery(eventId: string, live = false) {
  return useQuery({
    queryKey: queryKeys.bundle(eventId),
    queryFn: () => getEventBundle(eventId),
    refetchInterval: live ? 20_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useRefreshEvent(eventId: string) {
  const client = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.event(eventId) }),
      client.invalidateQueries({ queryKey: queryKeys.events }),
    ]);
  }, [client, eventId]);
}
