import { useState } from 'react';
import { Link } from 'react-router';
import { Archive, CalendarDays, ChevronRight, MapPin, PartyPopper, Plus } from 'lucide-react';
import { useEventsQuery } from '../hooks/queries';
import { buttonClasses } from '../components/ui/Button';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui/primitives';
import { EVENT_STATUS_LABELS, EVENT_STATUS_TONES } from '../lib/statuses';
import { formatEventDate } from '../lib/datetime';
import { errorMessage } from '../lib/errors';

export function EventsPage() {
  const { data: events, isLoading, error } = useEventsQuery();
  const [showArchived, setShowArchived] = useState(false);

  const active = events?.filter((e) => e.status !== 'archived') ?? [];
  const archived = events?.filter((e) => e.status === 'archived') ?? [];
  const list = showArchived ? archived : active;

  return (
    <>
      <PageHeader
        title="Meus eventos"
        description="Cada evento pode ter vários amigos secretos, como Amigo Doce e Amigo Havaiana."
        actions={
          <Link to="/events/new" className={buttonClasses('primary')}>
            <Plus className="size-5" aria-hidden />
            Novo evento
          </Link>
        }
      />

      {archived.length > 0 && (
        <div className="mb-4 flex gap-2" role="tablist" aria-label="Filtrar eventos">
          <button
            role="tab"
            aria-selected={!showArchived}
            className={buttonClasses(showArchived ? 'ghost' : 'secondary', 'sm')}
            onClick={() => setShowArchived(false)}
          >
            Ativos ({active.length})
          </button>
          <button
            role="tab"
            aria-selected={showArchived}
            className={buttonClasses(showArchived ? 'secondary' : 'ghost', 'sm')}
            onClick={() => setShowArchived(true)}
          >
            <Archive className="size-4" aria-hidden /> Arquivados ({archived.length})
          </button>
        </div>
      )}

      {isLoading && <Spinner label="Carregando eventos…" />}
      {error && <Alert tone="berry">{errorMessage(error)}</Alert>}

      {!isLoading && !error && list.length === 0 && (
        <EmptyState
          icon={<PartyPopper className="size-8" aria-hidden />}
          title={showArchived ? 'Nenhum evento arquivado' : 'Vamos começar a festa?'}
          description={
            showArchived
              ? 'Eventos concluídos que você arquivar aparecem aqui para consulta.'
              : 'Crie seu primeiro evento — por exemplo, “Natal da Família 2026” — e depois adicione as brincadeiras e os participantes.'
          }
          action={
            !showArchived && (
              <Link to="/events/new" className={buttonClasses('primary')}>
                <Plus className="size-5" aria-hidden /> Criar evento
              </Link>
            )
          }
        />
      )}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((event) => (
          <li key={event.id}>
            <Link to={`/events/${event.id}`} className="group block h-full rounded-[var(--radius-card)]">
              <Card className="flex h-full flex-col gap-3 transition-shadow group-hover:shadow-lifted">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-extrabold leading-snug">{event.name}</h2>
                  <ChevronRight className="mt-1 size-5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
                </div>
                <div className="space-y-1 text-sm text-ink-soft">
                  <p className="flex items-center gap-1.5">
                    <CalendarDays className="size-4" aria-hidden />
                    {formatEventDate(event.event_date, event.event_time)}
                  </p>
                  {event.location && (
                    <p className="flex items-center gap-1.5">
                      <MapPin className="size-4" aria-hidden />
                      <span className="truncate">{event.location}</span>
                    </p>
                  )}
                </div>
                <div className="mt-auto">
                  <Badge tone={EVENT_STATUS_TONES[event.status]}>{EVENT_STATUS_LABELS[event.status]}</Badge>
                </div>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
