import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { History, Medal, Plus, Trash2, Trophy } from 'lucide-react';
import { lolKeys, useHistoryQuery, usePlayersQuery, useSeasonsQuery } from '../../hooks/lolQueries';
import { createSeason, deleteSeason } from '../../lib/lol/api';
import { buildHistory } from '../../lib/lol/history';
import { FORMAT_LABELS, STATUS_LABELS, STATUS_TONES } from '../../lib/lol/labels';
import { formatEventDate } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { InlineSelect, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { TierBadge } from '../../components/lol/LolUi';

export function HistoryPage() {
  const seasons = useSeasonsQuery();
  const players = usePlayersQuery();
  const [seasonId, setSeasonId] = useState<string>('');
  const history = useHistoryQuery(seasonId || null);
  const client = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  const data = useMemo(() => (history.data ? buildHistory(history.data) : null), [history.data]);
  const playerById = new Map((players.data ?? []).map((p) => [p.id, p]));
  const season = seasons.data?.find((s) => s.id === seasonId);

  async function create() {
    if (newName.trim().length < 2) return;
    setBusy(true);
    try {
      const s = await createSeason(newName.trim().slice(0, 60));
      await client.invalidateQueries({ queryKey: lolKeys.seasons });
      setSeasonId(s.id);
      setCreating(false);
      setNewName('');
      toast.success('Temporada criada. Escolha-a ao criar ou editar um campeonato.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Histórico"
        description="Campeões, vice-campeões e o retrospecto de cada jogador, por temporada ou geral."
        actions={
          <Button variant="secondary" icon={<Plus className="size-5" aria-hidden />} onClick={() => setCreating(true)}>
            Nova temporada
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <InlineSelect aria-label="Temporada" className="!w-64" value={seasonId} onChange={(e) => setSeasonId(e.target.value)}>
          <option value="">Todos os campeonatos</option>
          {seasons.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </InlineSelect>
        {season && (
          <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setDeleting(true)}>
            Excluir temporada
          </Button>
        )}
      </div>

      {(history.isLoading || players.isLoading) && <Spinner />}
      {history.error && <Alert tone="berry">{errorMessage(history.error)}</Alert>}
      {data && data.tournaments.length === 0 && (
        <EmptyState
          icon={<History className="size-8" aria-hidden />}
          title="Nada por aqui ainda"
          description={season ? 'Nenhum campeonato nesta temporada. Associe um campeonato a ela em Editar.' : 'Os campeonatos aparecem aqui conforme forem jogados.'}
        />
      )}

      {data && data.tournaments.length > 0 && (
        <div className="space-y-6">
          <section className="space-y-2">
            <h2 className="text-lg font-extrabold">Campeonatos</h2>
            <ul className="grid gap-2 md:grid-cols-2">
              {data.tournaments.map((s) => (
                <li key={s.tournament.id}>
                  <Link to={`/lol/tournaments/${s.tournament.id}`} className="block rounded-[var(--radius-card)]">
                    <Card className="space-y-1 p-4 transition hover:ring-gold-400">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-extrabold">{s.tournament.name}</p>
                        <Badge tone={STATUS_TONES[s.tournament.status as keyof typeof STATUS_TONES]}>
                          {STATUS_LABELS[s.tournament.status as keyof typeof STATUS_LABELS]}
                        </Badge>
                      </div>
                      <p className="text-xs text-ink-muted">
                        {FORMAT_LABELS[s.tournament.format as keyof typeof FORMAT_LABELS]} · {formatEventDate(s.tournament.starts_on)} ·{' '}
                        {s.seriesPlayed} série(s)
                      </p>
                      {s.champion && (
                        <p className="flex items-center gap-1.5 text-sm">
                          <Trophy className="size-4 text-gold-600" aria-hidden /> <strong>{s.champion.name}</strong>
                          {s.runnerUp && <span className="text-ink-soft">· vice: {s.runnerUp.name}</span>}
                        </p>
                      )}
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-extrabold">Jogadores</h2>
            <div className="overflow-x-auto rounded-2xl ring-1 ring-cream-200">
              <table className="w-full min-w-[640px] bg-white text-sm">
                <thead className="bg-cream-50 text-xs uppercase tracking-wide text-ink-soft">
                  <tr>
                    <th className="px-3 py-2 text-left">Jogador</th>
                    <th className="px-2 py-2 text-center" title="Campeonatos disputados">Camp.</th>
                    <th className="px-2 py-2 text-center" title="Títulos">Títulos</th>
                    <th className="px-2 py-2 text-center" title="Séries vencidas">V</th>
                    <th className="px-2 py-2 text-center" title="Séries perdidas">D</th>
                    <th className="px-2 py-2 text-center" title="Aproveitamento em séries">Aprov.</th>
                    <th className="px-2 py-2 text-center" title="Jogos (partidas dentro das séries) vencidos e perdidos">Jogos</th>
                  </tr>
                </thead>
                <tbody>
                  {data.players.map((r) => {
                    const p = playerById.get(r.playerId);
                    if (!p) return null;
                    return (
                      <tr key={r.playerId} className="border-t border-cream-200">
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-2">
                            <span className="font-bold">{p.name}</span>
                            <TierBadge tier={p.tier} division={p.division} />
                          </span>
                        </td>
                        <td className="px-2 py-2 text-center">{r.tournaments}</td>
                        <td className="px-2 py-2 text-center">
                          {r.titles > 0 ? (
                            <span className="inline-flex items-center gap-1 font-extrabold text-gold-800">
                              <Medal className="size-4" aria-hidden /> {r.titles}
                            </span>
                          ) : (
                            0
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">{r.seriesWon}</td>
                        <td className="px-2 py-2 text-center">{r.seriesLost}</td>
                        <td className="px-2 py-2 text-center">{r.winRate === null ? '—' : `${Math.round(r.winRate * 100)}%`}</td>
                        <td className="px-2 py-2 text-center">
                          {r.gamesWon}–{r.gamesLost}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-ink-muted">
              Contabiliza o time em que cada jogador está hoje em cada campeonato. Reservas não somam séries.
            </p>
          </section>
        </div>
      )}

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="Nova temporada"
        busy={busy}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void create()} loading={busy} disabled={newName.trim().length < 2}>
              Criar
            </Button>
          </>
        }
      >
        <TextField label="Nome" placeholder="Ex.: Temporada 2027" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
      </Dialog>

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Excluir temporada?"
        confirmLabel="Excluir"
        confirmVariant="danger"
        loading={busy}
        onConfirm={async () => {
          if (!season) return;
          setBusy(true);
          try {
            await deleteSeason(season.id);
            await client.invalidateQueries({ queryKey: lolKeys.seasons });
            await client.invalidateQueries({ queryKey: lolKeys.tournaments });
            setSeasonId('');
            setDeleting(false);
            toast.success('Temporada excluída. Os campeonatos continuam existindo, sem temporada.');
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          A temporada <strong>{season?.name}</strong> será excluída. Os campeonatos dela <strong>não</strong> são
          apagados — apenas ficam sem temporada.
        </p>
      </ConfirmDialog>
    </>
  );
}
