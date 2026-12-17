import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { UserMinus, UserPlus, Users } from 'lucide-react';
import { useTournament } from './TournamentLayout';
import { addPlayersToTournament, removePlayerFromTournament } from '../../lib/lol/api';
import { errorMessage } from '../../lib/errors';
import { Button, buttonClasses } from '../../components/ui/Button';
import { SearchInput } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { RoleChip, TierBadge } from '../../components/lol/LolUi';

export function RosterPage() {
  const { tournament, roster, teams, players, playerById, refresh, teamName } = useTournament();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const enrolled = new Set(roster.map((r) => r.player_id));
  const capacity = tournament.team_count * 5;
  const available = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter(
      (p) => p.is_active && !enrolled.has(p.id) && (!q || p.name.toLowerCase().includes(q) || (p.riot_id ?? '').toLowerCase().includes(q)),
    );
  }, [players, roster, search]);
  const enrolledRows = roster
    .map((r) => ({ entry: r, player: playerById.get(r.player_id) }))
    .filter((x) => x.player)
    .sort((a, b) => a.player!.name.localeCompare(b.player!.name));

  async function add(ids: string[]) {
    setBusy(true);
    try {
      await addPlayersToTournament(tournament.id, ids);
      await refresh();
      setSelected(new Set());
      toast.success(
        teams.length > 0 ? `${ids.length} inscrito(s). Entraram na reserva — mova para um time em Times.` : `${ids.length} inscrito(s).`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await removePlayerFromTournament(tournament.id, id);
      await refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (players.length === 0) {
    return (
      <EmptyState
        icon={<Users className="size-8" aria-hidden />}
        title="Cadastre os jogadores primeiro"
        description="O cadastro é feito uma vez e reaproveitado em todos os campeonatos."
        action={
          <Link to="/lol/players" className={buttonClasses('primary')}>
            Ir para Jogadores
          </Link>
        }
      />
    );
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="space-y-4">
      <Alert tone={roster.length >= capacity ? 'leaf' : 'sky'}>
        <strong>{roster.length}</strong> inscrito(s) para {tournament.team_count} times de 5 ({capacity} vagas).{' '}
        {roster.length > capacity
          ? `${roster.length - capacity} ficará(ão) na reserva, escolhidos por sorteio.`
          : roster.length < capacity
            ? `Faltam ${capacity - roster.length} para completar todos os times (dá para jogar com times incompletos).`
            : 'Times completos!'}
      </Alert>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold">Disponíveis ({available.length})</h2>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(available.map((p) => p.id)))} disabled={available.length === 0}>
                Marcar todos
              </Button>
              <Button size="sm" icon={<UserPlus className="size-4" aria-hidden />} disabled={selected.size === 0} loading={busy} onClick={() => void add([...selected])}>
                Inscrever {selected.size || ''}
              </Button>
            </div>
          </div>
          <SearchInput placeholder="Buscar…" aria-label="Buscar jogador disponível" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ul className="max-h-[480px] space-y-1 overflow-y-auto pr-1">
            {available.map((p) => (
              <li key={p.id}>
                <label className={`flex cursor-pointer items-center gap-3 rounded-xl p-2 ${selected.has(p.id) ? 'bg-gold-100' : 'hover:bg-cream-100'}`}>
                  <input type="checkbox" className="size-5 accent-berry-500" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                  <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
                  <RoleChip role={p.primary_role} muted />
                  <TierBadge tier={p.tier} division={p.division} />
                </label>
              </li>
            ))}
            {available.length === 0 && <li className="p-2 text-sm text-ink-soft">Todos os jogadores ativos já estão inscritos.</li>}
          </ul>
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-extrabold">Inscritos ({roster.length})</h2>
          <ul className="max-h-[540px] space-y-1 overflow-y-auto pr-1">
            {enrolledRows.map(({ entry, player }) => (
              <li key={entry.player_id} className="flex items-center gap-3 rounded-xl p-2 hover:bg-cream-100">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{player!.name}</span>
                  <span className="text-xs text-ink-muted">{entry.team_id ? teamName(entry.team_id) : teams.length ? 'Reserva' : ''}</span>
                </span>
                <TierBadge tier={player!.tier} division={player!.division} />
                {!entry.team_id && teams.length > 0 && <Badge tone="muted">Reserva</Badge>}
                <Button variant="ghost" size="sm" aria-label={`Remover ${player!.name}`} disabled={busy} onClick={() => void remove(entry.player_id)}>
                  <UserMinus className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
            {roster.length === 0 && <li className="p-2 text-sm text-ink-soft">Ninguém inscrito ainda.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
