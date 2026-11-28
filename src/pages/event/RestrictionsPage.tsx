import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, ArrowRightLeft, Ban, Lock, Plus, Trash2 } from 'lucide-react';
import { useEventContext } from './EventLayout';
import { createRestriction, deleteRestriction } from '../../lib/api';
import { displayName } from '../../lib/derive';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { Checkbox, SelectField, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';

export function RestrictionsPage() {
  const { event, bundle, readOnly, refetchBundle } = useEventContext();
  const toast = useToast();
  const [giver, setGiver] = useState('');
  const [receiver, setReceiver] = useState('');
  const [bidirectional, setBidirectional] = useState(true);
  const [scope, setScope] = useState('all');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const people = useMemo(
    () => [...bundle.participants].sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR')),
    [bundle.participants],
  );
  const nameOf = (id: string) => {
    const p = bundle.participants.find((x) => x.id === id);
    return p ? displayName(p) : '—';
  };
  const categoryOf = (id: string | null) => (id ? bundle.categories.find((c) => c.id === id) : undefined);
  const openCategories = bundle.categories.filter((c) => !c.drawn_at);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!giver || !receiver) return setError('Escolha as duas pessoas.');
    if (giver === receiver) return setError('Escolha duas pessoas diferentes.');
    setSaving(true);
    try {
      await createRestriction({
        event_id: event.id,
        category_id: scope === 'all' ? null : scope,
        giver_participant_id: giver,
        receiver_participant_id: receiver,
        is_bidirectional: bidirectional,
        note: note.trim() || null,
      });
      await refetchBundle();
      toast.success('Restrição adicionada.');
      setGiver('');
      setReceiver('');
      setNote('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    setRemovingId(id);
    try {
      await deleteRestriction(id);
      await refetchBundle();
      toast.success('Restrição removida.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Restrições"
        description="Opcional. Use para evitar pares específicos — por exemplo, casais ou pessoas que moram juntas."
      />

      <div className="grid gap-6 lg:grid-cols-5">
        {!readOnly && (
          <Card className="lg:col-span-2">
            <h2 className="mb-4 text-lg font-extrabold">Nova restrição</h2>
            {people.length < 2 ? (
              <p className="text-ink-soft">Cadastre pelo menos duas pessoas para criar restrições.</p>
            ) : (
              <form onSubmit={add} className="space-y-4" noValidate>
                {error && <Alert tone="berry">{error}</Alert>}
                <SelectField label="Quem" value={giver} onChange={(e) => setGiver(e.target.value)}>
                  <option value="">Selecione…</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name}
                    </option>
                  ))}
                </SelectField>
                <SelectField label="não pode tirar" value={receiver} onChange={(e) => setReceiver(e.target.value)}>
                  <option value="">Selecione…</option>
                  {people
                    .filter((p) => p.id !== giver)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                </SelectField>
                <Checkbox
                  label="Nos dois sentidos"
                  description="Nenhum dos dois pode tirar o outro (ideal para casais)."
                  checked={bidirectional}
                  onChange={setBidirectional}
                />
                <SelectField label="Vale para" value={scope} onChange={(e) => setScope(e.target.value)}>
                  <option value="all">Todas as brincadeiras</option>
                  {openCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      Somente {c.name}
                    </option>
                  ))}
                </SelectField>
                <TextField label="Observação (opcional)" placeholder="Ex.: casal" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
                <Button type="submit" className="w-full" loading={saving} icon={<Plus className="size-5" aria-hidden />}>
                  Adicionar restrição
                </Button>
                {bundle.categories.some((c) => c.drawn_at) && (
                  <p className="text-xs text-ink-muted">
                    Restrições novas valem apenas para brincadeiras ainda não sorteadas.
                  </p>
                )}
              </form>
            )}
          </Card>
        )}

        <div className={readOnly ? 'lg:col-span-5' : 'lg:col-span-3'}>
          {bundle.restrictions.length === 0 ? (
            <EmptyState
              icon={<Ban className="size-8" aria-hidden />}
              title="Nenhuma restrição"
              description="Sem restrições, qualquer pessoa pode tirar qualquer outra (menos ela mesma)."
            />
          ) : (
            <ul className="space-y-2">
              {bundle.restrictions.map((r) => {
                const cat = categoryOf(r.category_id);
                const locked = cat ? Boolean(cat.drawn_at) : false;
                return (
                  <li key={r.id}>
                    <Card className="flex items-center gap-3 p-4">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 font-bold">
                          {nameOf(r.giver_participant_id)}
                          {r.is_bidirectional ? (
                            <ArrowRightLeft className="size-4 text-berry-600" aria-label="não pode tirar nem ser tirado(a) por" />
                          ) : (
                            <ArrowRight className="size-4 text-berry-600" aria-label="não pode tirar" />
                          )}
                          {nameOf(r.receiver_participant_id)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-2">
                          <Badge tone={r.is_bidirectional ? 'berry' : 'gold'}>
                            {r.is_bidirectional ? 'Nos dois sentidos' : 'Só neste sentido'}
                          </Badge>
                          <Badge tone="muted">{cat ? `Somente ${cat.name}` : 'Todas as brincadeiras'}</Badge>
                          {r.note && <span className="text-sm text-ink-soft">{r.note}</span>}
                        </div>
                      </div>
                      {!readOnly &&
                        (locked ? (
                          <Lock className="size-4 text-ink-muted" aria-label="Brincadeira já sorteada" />
                        ) : (
                          <Button
                            variant="danger"
                            size="sm"
                            loading={removingId === r.id}
                            onClick={() => void remove(r.id)}
                            aria-label="Remover restrição"
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        ))}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
