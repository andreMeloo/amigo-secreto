import { useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ListPlus, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import { lolKeys, usePlayersQuery } from '../../hooks/lolQueries';
import { createPlayers, deletePlayer, updatePlayer } from '../../lib/lol/api';
import type { LolPlayerInsert, LolPlayerRow } from '../../lib/lol/types';
import { ROLE_LABELS, TIERS, TIER_LABELS, tierHasDivision, type RolePreference, type Tier } from '../../lib/lol/tiers';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, InlineSelect, SearchInput, SelectField, TextAreaField, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { RoleChip, TierBadge } from '../../components/lol/LolUi';

const ROLE_OPTIONS: RolePreference[] = ['top', 'jungle', 'mid', 'adc', 'support', 'fill'];

export function PlayersPage() {
  const { data: players, isLoading, error } = usePlayersQuery();
  const client = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | RolePreference>('all');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<LolPlayerRow | 'new' | null>(null);
  const [batch, setBatch] = useState(false);
  const [deleting, setDeleting] = useState<LolPlayerRow | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (players ?? []).filter(
      (p) =>
        (showInactive || p.is_active) &&
        (roleFilter === 'all' || p.primary_role === roleFilter || p.secondary_role === roleFilter) &&
        (!q || p.name.toLowerCase().includes(q) || (p.riot_id ?? '').toLowerCase().includes(q)),
    );
  }, [players, search, roleFilter, showInactive]);

  const refresh = () => client.invalidateQueries({ queryKey: lolKeys.players });

  return (
    <>
      <PageHeader
        title="Jogadores"
        description="Cadastro único, reaproveitado em todos os campeonatos. O elo e as rotas são usados para equilibrar os times."
        actions={
          <>
            <Button variant="secondary" icon={<ListPlus className="size-5" aria-hidden />} onClick={() => setBatch(true)}>
              Adicionar vários
            </Button>
            <Button icon={<UserPlus className="size-5" aria-hidden />} onClick={() => setEditing('new')}>
              Novo jogador
            </Button>
          </>
        }
      />
      {isLoading && <Spinner label="Carregando jogadores…" />}
      {error && <Alert tone="berry">{errorMessage(error)}</Alert>}
      {players && players.length === 0 && (
        <EmptyState
          icon={<Users className="size-8" aria-hidden />}
          title="Nenhum jogador cadastrado"
          description="Cadastre cada pessoa com o elo e as rotas que joga. Dá para colar uma lista de nomes de uma vez."
          action={
            <Button icon={<UserPlus className="size-5" aria-hidden />} onClick={() => setEditing('new')}>
              Cadastrar o primeiro
            </Button>
          }
        />
      )}
      {players && players.length > 0 && (
        <>
          <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_200px_auto]">
            <SearchInput placeholder="Buscar por nome ou Riot ID…" aria-label="Buscar jogador" value={search} onChange={(e) => setSearch(e.target.value)} />
            <InlineSelect aria-label="Filtrar por rota" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as 'all' | RolePreference)}>
              <option value="all">Todas as rotas</option>
              {ROLE_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </InlineSelect>
            <label className="inline-flex items-center gap-2 px-2 text-sm font-bold text-ink-soft">
              <input type="checkbox" className="size-5 accent-berry-500" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Mostrar inativos
            </label>
          </div>
          <p className="mb-2 text-sm text-ink-soft" aria-live="polite">
            {rows.length} de {players.length} jogador(es)
          </p>
          <ul className="space-y-2">
            {rows.map((p) => (
              <li key={p.id}>
                <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-extrabold">{p.name}</p>
                      <TierBadge tier={p.tier} division={p.division} />
                      {!p.is_active && <Badge tone="muted">Inativo</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
                      <RoleChip role={p.primary_role} />
                      {p.secondary_role && <RoleChip role={p.secondary_role} muted />}
                      {p.riot_id && <span className="truncate">{p.riot_id}</span>}
                    </div>
                    {p.notes && <p className="mt-1 text-sm text-ink-muted">{p.notes}</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(p)}>
                      Editar
                    </Button>
                    <Button variant="danger" size="sm" aria-label={`Excluir ${p.name}`} onClick={() => setDeleting(p)}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && (
        <PlayerDialog
          key={editing === 'new' ? 'new' : editing.id}
          player={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            await refresh();
            toast.success(msg);
            setEditing(null);
          }}
        />
      )}
      {batch && (
        <BatchDialog
          onClose={() => setBatch(false)}
          onSaved={async (n) => {
            await refresh();
            toast.success(`${n} jogador(es) adicionado(s). Ajuste o elo e as rotas de cada um.`);
            setBatch(false);
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Excluir jogador?"
        confirmLabel="Excluir"
        confirmVariant="danger"
        loading={busy}
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          try {
            await deletePlayer(deleting.id);
            await refresh();
            toast.success('Jogador excluído.');
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          <strong>{deleting?.name}</strong> sairá de todos os campeonatos, inclusive do histórico. Se a pessoa só não vai
          jogar por um tempo, prefira <strong>desmarcar “Ativo”</strong> no cadastro.
        </p>
      </ConfirmDialog>
    </>
  );
}

function PlayerDialog({
  player,
  onClose,
  onSaved,
}: {
  player: LolPlayerRow | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(player?.name ?? '');
  const [riotId, setRiotId] = useState(player?.riot_id ?? '');
  const [tier, setTier] = useState<Tier>(player?.tier ?? 'unranked');
  const [division, setDivision] = useState(String(player?.division ?? 4));
  const [primary, setPrimary] = useState<RolePreference>(player?.primary_role ?? 'fill');
  const [secondary, setSecondary] = useState<RolePreference | ''>(player?.secondary_role ?? '');
  const [notes, setNotes] = useState(player?.notes ?? '');
  const [active, setActive] = useState(player?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Informe o nome.');
    const rid = riotId.trim();
    if (rid && !/^[^#]{1,}#[^#]{1,}$/.test(rid)) return setError('Riot ID no formato Nome#TAG (ex.: Fulano#BR1).');
    const payload: LolPlayerInsert = {
      name: name.trim(),
      riot_id: rid || null,
      tier,
      division: tierHasDivision(tier) ? Number(division) : null,
      primary_role: primary,
      secondary_role: secondary && secondary !== primary ? secondary : null,
      notes: notes.trim() || null,
      is_active: active,
    };
    setSaving(true);
    try {
      if (player) await updatePlayer(player.id, payload);
      else await createPlayers([payload]);
      await onSaved(player ? 'Jogador atualizado.' : 'Jogador cadastrado.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={player ? 'Editar jogador' : 'Novo jogador'}
      busy={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="berry">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Nome" required value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <TextField label="Riot ID (opcional)" placeholder="Nome#BR1" value={riotId} onChange={(e) => setRiotId(e.target.value)} maxLength={40} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Elo" value={tier} onChange={(e) => setTier(e.target.value as Tier)} hint={tier === 'unranked' ? 'Conta como Prata IV no balanceamento.' : undefined}>
            {TIERS.map((t) => (
              <option key={t} value={t}>
                {TIER_LABELS[t]}
              </option>
            ))}
          </SelectField>
          {tierHasDivision(tier) && (
            <SelectField label="Divisão" value={division} onChange={(e) => setDivision(e.target.value)}>
              <option value="4">IV</option>
              <option value="3">III</option>
              <option value="2">II</option>
              <option value="1">I</option>
            </SelectField>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Rota principal" value={primary} onChange={(e) => setPrimary(e.target.value as RolePreference)}>
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Rota secundária (opcional)" value={secondary} onChange={(e) => setSecondary(e.target.value as RolePreference | '')}>
            <option value="">Nenhuma</option>
            {ROLE_OPTIONS.filter((r) => r !== primary).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
        </div>
        <TextAreaField label="Observações (opcional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} hint="Só você vê. Não aparece na página pública." />
        <Checkbox label="Ativo" description="Jogadores inativos não aparecem para inscrição nos campeonatos." checked={active} onChange={setActive} />
      </form>
    </Dialog>
  );
}

function BatchDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (n: number) => Promise<void> }) {
  const [text, setText] = useState('');
  const [tier, setTier] = useState<Tier>('unranked');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const names = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  async function submit() {
    setError(null);
    if (names.length === 0) return setError('Cole pelo menos um nome.');
    setSaving(true);
    try {
      await createPlayers(
        names.map((line) => {
          const [name, riot] = line.split(/\s*[;|]\s*/);
          return {
            name: name!.slice(0, 60),
            riot_id: riot && /#/.test(riot) ? riot.slice(0, 40) : null,
            tier,
            division: tierHasDivision(tier) ? 4 : null,
          };
        }),
      );
      await onSaved(names.length);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Adicionar vários jogadores"
      busy={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} loading={saving}>
            Adicionar {names.length > 0 ? names.length : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="berry">{error}</Alert>}
        <TextAreaField
          label="Um jogador por linha"
          rows={8}
          placeholder={'Ana\nBruno; Bruno#BR1\nCarla'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          hint="Opcional: depois do nome, use ; e o Riot ID."
        />
        <SelectField label="Elo inicial de todos" value={tier} onChange={(e) => setTier(e.target.value as Tier)} hint="Depois ajuste cada um em Editar.">
          {TIERS.map((t) => (
            <option key={t} value={t}>
              {TIER_LABELS[t]}
              {tierHasDivision(t) ? ' IV' : ''}
            </option>
          ))}
        </SelectField>
      </div>
    </Dialog>
  );
}
