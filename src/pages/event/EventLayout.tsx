import { NavLink, Outlet, useOutletContext, useParams, Link, useMatch } from 'react-router';
import {
  Archive,
  ArrowLeft,
  Ban,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  Layers,
  Link2,
  MapPin,
  Settings,
  Shuffle,
  Users,
} from 'lucide-react';
import { useBundleQuery, useEventQuery } from '../../hooks/queries';
import type { EventBundle } from '../../lib/api';
import type { EventRow } from '../../lib/database.types';
import { formatEventDate } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { EVENT_STATUS_LABELS, EVENT_STATUS_TONES } from '../../lib/statuses';
import { buttonClasses } from '../../components/ui/Button';
import { Alert, Badge, Spinner } from '../../components/ui/primitives';

export interface EventContext {
  event: EventRow;
  bundle: EventBundle;
  readOnly: boolean;
  refetchBundle: () => Promise<unknown>;
}

export function useEventContext(): EventContext {
  return useOutletContext<EventContext>();
}

const TABS = [
  { to: '', label: 'Visão geral', icon: LayoutDashboard, end: true },
  { to: 'categories', label: 'Brincadeiras', icon: Layers },
  { to: 'participants', label: 'Participantes', icon: Users },
  { to: 'restrictions', label: 'Restrições', icon: Ban },
  { to: 'draw', label: 'Sorteio', icon: Shuffle },
  { to: 'links', label: 'Links e revelações', icon: Link2 },
  { to: 'report', label: 'Relatório', icon: ClipboardList },
  { to: 'settings', label: 'Configurações', icon: Settings },
];

export function EventLayout() {
  const { eventId = '' } = useParams();
  const isEditRoute = Boolean(useMatch('/events/:eventId/edit'));
  const eventQuery = useEventQuery(eventId);
  const bundleQuery = useBundleQuery(eventId);

  if (eventQuery.isLoading || bundleQuery.isLoading) return <Spinner label="Carregando evento…" />;
  if (eventQuery.error || bundleQuery.error || !eventQuery.data || !bundleQuery.data) {
    return (
      <div className="space-y-4">
        <Alert tone="berry">{errorMessage(eventQuery.error ?? bundleQuery.error)}</Alert>
        <Link to="/events" className={buttonClasses('secondary')}>
          Voltar para meus eventos
        </Link>
      </div>
    );
  }

  const event = eventQuery.data;
  const readOnly = event.status === 'archived';
  const context: EventContext = {
    event,
    bundle: bundleQuery.data,
    readOnly,
    refetchBundle: () => bundleQuery.refetch(),
  };

  if (isEditRoute) return <Outlet context={context} />;

  return (
    <div>
      <Link to="/events" className={buttonClasses('ghost', 'sm', '-ml-2 mb-2 print:hidden')}>
        <ArrowLeft className="size-4" aria-hidden /> Meus eventos
      </Link>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{event.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-4" aria-hidden />
              {formatEventDate(event.event_date, event.event_time)}
            </span>
            {event.location && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden />
                {event.location}
              </span>
            )}
            <Badge tone={EVENT_STATUS_TONES[event.status]}>{EVENT_STATUS_LABELS[event.status]}</Badge>
          </div>
        </div>
      </div>

      {readOnly && (
        <div className="mb-4 print:hidden">
          <Alert tone="gold" icon={<Archive className="size-5" aria-hidden />} title="Evento arquivado">
            Disponível apenas para consulta. Para fazer alterações, desarquive-o em Configurações.
          </Alert>
        </div>
      )}

      <nav aria-label="Seções do evento" className="-mx-4 mb-6 overflow-x-auto px-4 print:hidden">
        <ul className="flex min-w-max gap-1 rounded-2xl bg-white p-1 shadow-soft ring-1 ring-cream-200">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  `inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
                    isActive ? 'bg-berry-500 text-white' : 'text-ink-soft hover:bg-cream-100 hover:text-ink'
                  }`
                }
              >
                <tab.icon className="size-4" aria-hidden />
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Outlet context={context} />
    </div>
  );
}
