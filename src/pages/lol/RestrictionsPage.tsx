import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Plus, Trash2 } from 'lucide-react';
import { lolKeys, usePlayersQuery, useRestrictionsQuery } from '../../hooks/lolQueries';
import { createRestriction, deleteRestriction } from '../../lib/lol/api';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/form';
import { Alert, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';

export function RestrictionsPage() {
  const players = usePlayersQuery();
  const restrictions = useRestrictionsQuery();
  const client = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const nameOf = (id: string) => players.data?.find((p) => p.id === id)?.name ?? '—';
  const sorted = [...(players.data ?? [])].sort((x, y) => x.name.localeCompare(y.name));

  async function save() {
    setError(null);
    if (!a || !b) return setError('Escolha os dois jogadores.');
    if (a === b) return setError('Escolha duas pessoas diferentes.');
    setSaving(true);
    try {
      await createRestriction(a, b, note.trim() || null);
      await client.invalidateQueries({ queryKey: lolKeys.restrictions });
      toast.success('Restrição criada.');
      setAdding(false);
      setA('');
      setB('');
      setNote('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    try {
      await deleteRestriction(id);
      await client.invalidateQueries({ queryKey: lolKeys.restrictions });
      toast.success('Restrição removida.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Restrições"
        description="Pares que nunca devem cair no mesmo time. Valem para todos os campeonatos."
        actions={
          <Button icon={<Plus className="size-5" aria-hidden />} onClick={() => setAdding(true)} disabled={(players.data?.length ?? 0) < 2}>
            Nova restrição
          </Button>
        }
      />
      {(players.isLoading || restrictions.isLoading) && <Spinner />}
      {restrictions.error && <Alert tone="berry">{errorMessage(restrictions.error)}</Alert>}
      {restrictions.data && restrictions.data.length === 0 && (
        <EmptyState
          icon={<Ban className="size-8" aria-hidden />}
          title="Nenhuma restrição"
          description="Exemplo: dois irmãos que brigam quando jogam juntos, ou um casal que prefere jogar contra."
        />
      )}
      <ul className="space-y-2">
        {restrictions.data?.map((r) => (
          <li key={r.id}>
            <Card className="flex items-center gap-3 p-4">
              <Ban className="size-5 shrink-0 text-berry-600" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {nameOf(r.player_a_id)} <span className="font-normal text-ink-soft">não cai com</span> {nameOf(r.player_b_id)}
                </p>
                {r.note && <p className="text-sm text-ink-muted">{r.note}</p>}
              </div>
              <Button variant="danger" size="sm" aria-label="Remover restrição" onClick={() => void remove(r.id)}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </Card>
          </li>
        ))}
      </ul>

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Nova restrição"
        busy={saving}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              Salvar
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert tone="berry">{error}</Alert>}
          <SelectField label="Jogador" value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Escolha…</option>
            {sorted.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField label="Não pode cair no mesmo time que" value={b} onChange={(e) => setB(e.target.value)}>
            <option value="">Escolha…</option>
            {sorted
              .filter((p) => p.id !== a)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </SelectField>
          <TextField label="Motivo (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
        </div>
      </Dialog>
    </>
  );
}
