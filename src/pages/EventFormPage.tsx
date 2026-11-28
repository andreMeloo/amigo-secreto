import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useEventQuery, queryKeys } from '../hooks/queries';
import { createEvent, updateEvent } from '../lib/api';
import type { EventRow, EventStatus } from '../lib/database.types';
import { COMMON_TIMEZONES, DEFAULT_TIMEZONE } from '../lib/datetime';
import { errorMessage } from '../lib/errors';
import { Button, buttonClasses } from '../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../components/ui/form';
import { Alert, Card, PageHeader, Spinner } from '../components/ui/primitives';
import { useToast } from '../components/ui/Toast';

export function EventFormPage() {
  const { eventId } = useParams();
  const { data: event, isLoading } = useEventQuery(eventId ?? '');
  if (eventId && isLoading) return <Spinner />;
  return <EventForm key={event?.id ?? 'new'} event={eventId ? event : undefined} />;
}

const EDITABLE_STATUSES: EventStatus[] = ['draft', 'registration_open', 'registration_closed'];

function EventForm({ event }: { event?: EventRow }) {
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const isEdit = Boolean(event);

  const [name, setName] = useState(event?.name ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [eventDate, setEventDate] = useState(event?.event_date ?? '');
  const [eventTime, setEventTime] = useState(event?.event_time?.slice(0, 5) ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [instructions, setInstructions] = useState(event?.instructions ?? '');
  const [timezone, setTimezone] = useState(event?.timezone ?? DEFAULT_TIMEZONE);
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'draft');
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const statusEditable = !event || EDITABLE_STATUSES.includes(event.status);
  const archived = event?.status === 'archived';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setNameError('Dê um nome ao evento (pelo menos 2 letras).');
      return;
    }
    setNameError(null);
    setSaving(true);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      event_date: eventDate || null,
      event_time: eventTime || null,
      location: location.trim() || null,
      instructions: instructions.trim() || null,
      timezone,
      ...(statusEditable ? { status } : {}),
    };
    try {
      const saved = event ? await updateEvent(event.id, payload) : await createEvent(payload);
      await client.invalidateQueries({ queryKey: queryKeys.events });
      client.setQueryData(queryKeys.event(saved.id), saved);
      toast.success(isEdit ? 'Evento atualizado!' : 'Evento criado! Agora adicione as brincadeiras.');
      navigate(isEdit ? `/events/${saved.id}` : `/events/${saved.id}/categories`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link to={event ? `/events/${event.id}` : '/events'} className={buttonClasses('ghost', 'sm', 'mb-3 -ml-2')}>
        <ArrowLeft className="size-4" aria-hidden /> Voltar
      </Link>
      <PageHeader
        title={isEdit ? 'Editar evento' : 'Novo evento'}
        description={isEdit ? undefined : 'Você poderá alterar essas informações depois.'}
      />
      {archived && (
        <div className="mb-4">
          <Alert tone="gold">Este evento está arquivado. Desarquive-o em Configurações para editar.</Alert>
        </div>
      )}
      <Card className="p-6">
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          {error && <Alert tone="berry">{error}</Alert>}
          <fieldset disabled={archived || saving} className="space-y-5">
            <TextField
              label="Nome do evento"
              placeholder="Ex.: Natal da Família 2026"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
              error={nameError}
            />
            <TextAreaField
              label="Descrição"
              placeholder="Uma frase para animar a turma"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField label="Data" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              <TextField
                label="Horário (opcional)"
                type="time"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
              />
            </div>
            <TextField
              label="Local (opcional)"
              placeholder="Ex.: Casa da vó"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              maxLength={200}
            />
            <TextAreaField
              label="Instruções gerais (opcional)"
              placeholder="Ex.: Traga o presente embrulhado e com o nome de quem vai receber escondido."
              hint="Aparece para cada participante junto com o resultado."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={4}
              maxLength={4000}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField label="Fuso horário" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </SelectField>
              {statusEditable && (
                <SelectField
                  label="Situação"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EventStatus)}
                  hint="“Inscrições abertas” permite a autoinscrição pelo link do evento."
                >
                  <option value="draft">Rascunho</option>
                  <option value="registration_open">Inscrições abertas</option>
                  <option value="registration_closed">Inscrições encerradas</option>
                </SelectField>
              )}
            </div>
          </fieldset>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Link to={event ? `/events/${event.id}` : '/events'} className={buttonClasses('ghost')}>
              Cancelar
            </Link>
            <Button type="submit" loading={saving} disabled={archived}>
              {isEdit ? 'Salvar alterações' : 'Criar evento'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
