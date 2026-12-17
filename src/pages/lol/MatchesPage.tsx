import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarClock, Eraser, ListChecks, Swords, Trash2, Trophy } from 'lucide-react';
import { useTournament, type TournamentContext } from './TournamentLayout';
import { clearResult, getTournamentBundle, reportResult, saveMatches, setChampion, setMatchSchedule } from '../../lib/lol/api';
import {
  drawGroups,
  groupStageMatches,
  knockoutSeedsFromGroups,
  roundRobinMatches,
  singleEliminationMatches,
  type PlannedMatch,
} from '../../lib/lol/schedule';
import { shuffle } from '../../lib/lol/random';
import {
  groupStageFinished,
  groupStandings,
  hasKnockout,
  isReady,
  leagueStandings,
  seriesScores,
} from '../../lib/lol/view';
import type { LolMatchRow } from '../../lib/lol/types';
import { formatDateTime } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { matchSections, MatchScoreLine, groupName } from '../../components/lol/LolUi';

function planSchedule(ctx: TournamentContext): PlannedMatch[] {
  const t = ctx.tournament;
  const ids = shuffle(ctx.teams.map((x) => x.id));
  if (t.format === 'round_robin') {
    return roundRobinMatches(ids, { legs: t.round_robin_legs, bestOf: t.group_best_of, stage: 'league' });
  }
  if (t.format === 'single_elimination') {
    return singleEliminationMatches(ids, { bestOf: t.knockout_best_of, finalBestOf: t.final_best_of });
  }
  return groupStageMatches(drawGroups(ids, t.group_count), { legs: t.round_robin_legs, bestOf: t.group_best_of });
}

/** After a league result: the table leader becomes champion once every match is played. */
async function syncLeagueChampion(ctx: TournamentContext, matches: LolMatchRow[]) {
  if (ctx.tournament.format !== 'round_robin') return;
  const done = matches.length > 0 && matches.every((m) => m.winner_team_id);
  if (!done) return;
  const table = leagueStandings(ctx.teams, matches);
  if (table[0]) await setChampion(ctx.tournament.id, table[0].teamId);
}

export function MatchesPage() {
  const ctx = useTournament();
  const { tournament, teams, matches, teamName } = ctx;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<LolMatchRow | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);

  const anyResult = matches.some((m) => m.winner_team_id && !m.is_bye);

  async function run(action: () => Promise<void>, msg: string) {
    setBusy(true);
    try {
      await action();
      await ctx.refresh();
      toast.success(msg);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (teams.length === 0) {
    return (
      <EmptyState
        icon={<Swords className="size-8" aria-hidden />}
        title="Sorteie os times primeiro"
        description="As partidas são geradas a partir dos times confirmados."
        action={
          <Link to="../teams" className={buttonClasses('primary')}>
            Ir para Times
          </Link>
        }
      />
    );
  }

  if (matches.length === 0) {
    const desc =
      tournament.format === 'round_robin'
        ? `Tabela de pontos corridos (${tournament.round_robin_legs === 2 ? 'turno e returno' : 'turno único'}), com a ordem dos confrontos sorteada.`
        : tournament.format === 'single_elimination'
          ? 'Chaveamento sorteado. Se o número de times não for potência de 2, alguns avançam direto (bye).'
          : `Os times são sorteados em ${tournament.group_count} grupos. O mata-mata é gerado quando a fase de grupos terminar.`;
    return (
      <Card className="space-y-4 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-sky-50 text-sky-600">
          <ListChecks className="size-8" aria-hidden />
        </div>
        <h2 className="text-xl font-extrabold">Gerar partidas</h2>
        <p className="mx-auto max-w-xl text-ink-soft">{desc}</p>
        <div>
          <Button
            size="lg"
            icon={<Swords className="size-5" aria-hidden />}
            loading={busy}
            onClick={() => void run(() => saveMatches(tournament.id, 'all', planSchedule(ctx)), 'Partidas geradas! Boa sorte a todos.')}
          >
            Gerar partidas
          </Button>
        </div>
      </Card>
    );
  }

  const needsKnockout = tournament.format === 'groups_knockout' && groupStageFinished(matches) && !hasKnockout(matches);
  const visible = onlyPending ? matches.filter((m) => isReady(m) && !m.winner_team_id) : matches;
  const sections = matchSections(visible);

  return (
    <div className="space-y-4">
      {needsKnockout && (
        <Alert tone="leaf" icon={<Trophy className="size-5" aria-hidden />} title="Fase de grupos encerrada!">
          <p>
            Os {tournament.advance_per_group} melhores de cada grupo vão para o mata-mata (1º colocados enfrentam 2º
            colocados de outros grupos).
          </p>
          <Button
            className="mt-2"
            size="sm"
            loading={busy}
            onClick={() => {
              const ranked = groupStandings(teams, matches).map((rows) => rows.map((r) => r.teamId));
              const seeds = knockoutSeedsFromGroups(ranked, tournament.advance_per_group);
              void run(
                () =>
                  saveMatches(
                    tournament.id,
                    'knockout',
                    singleEliminationMatches(seeds, { bestOf: tournament.knockout_best_of, finalBestOf: tournament.final_best_of }),
                  ),
                'Mata-mata gerado!',
              );
            }}
          >
            Gerar mata-mata
          </Button>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-sm font-bold text-ink-soft">
          <input type="checkbox" className="size-5 accent-berry-500" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
          Só partidas a jogar
        </label>
        <Button
          variant="ghost"
          size="sm"
          icon={<Trash2 className="size-4" aria-hidden />}
          disabled={anyResult}
          title={anyResult ? 'Apague os resultados antes' : undefined}
          onClick={() => setConfirmClearAll(true)}
        >
          Apagar partidas
        </Button>
      </div>

      {sections.length === 0 && <p className="text-ink-soft">Nenhuma partida pendente.</p>}
      {sections.map((s) => (
        <section key={s.key} className="space-y-2">
          <h2 className="text-sm font-extrabold uppercase tracking-wide text-ink-soft">{s.title}</h2>
          <ul className="grid gap-2 md:grid-cols-2">
            {s.matches.map((m) => {
              const row = matches.find((x) => x.id === m.id)!;
              const ready = isReady(m);
              return (
                <li key={m.id}>
                  <Card className={`space-y-2 p-3 ${m.is_bye ? 'opacity-60' : ''}`}>
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span>
                        {m.stage === 'group' && <Badge tone="muted">{groupName(m.group_index)}</Badge>} MD{m.best_of}
                      </span>
                      {m.scheduled_at && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3.5" aria-hidden /> {formatDateTime(m.scheduled_at)}
                        </span>
                      )}
                    </div>
                    <MatchScoreLine match={m} teamName={teamName} />
                    {!m.is_bye && (
                      <div className="flex justify-end">
                        <Button variant={m.winner_team_id ? 'ghost' : 'secondary'} size="sm" onClick={() => setEditing(row)}>
                          {m.winner_team_id ? 'Editar' : ready ? 'Lançar resultado' : 'Agendar'}
                        </Button>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {editing && (
        <ResultDialog
          ctx={ctx}
          match={editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg, after) => {
            const ok = await run(async () => {
              await after();
            }, msg);
            if (ok) setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={confirmClearAll}
        onClose={() => setConfirmClearAll(false)}
        title="Apagar todas as partidas?"
        confirmLabel="Apagar partidas"
        confirmVariant="danger"
        loading={busy}
        onConfirm={async () => {
          if (await run(() => saveMatches(tournament.id, 'all', []), 'Partidas apagadas. Agora dá para sortear os times de novo.'))
            setConfirmClearAll(false);
        }}
      >
        <p>A tabela e o chaveamento serão desfeitos. Os times continuam como estão.</p>
      </ConfirmDialog>
    </div>
  );
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ResultDialog({
  ctx,
  match,
  onClose,
  onSaved,
}: {
  ctx: TournamentContext;
  match: LolMatchRow;
  onClose: () => void;
  onSaved: (message: string, action: () => Promise<void>) => Promise<void>;
}) {
  const [when, setWhen] = useState(toLocalInput(match.scheduled_at));
  const ready = isReady(match);
  const a = ctx.teamName(match.team_a_id);
  const b = ctx.teamName(match.team_b_id);

  const afterResult = async () => {
    const bundle = await getTournamentBundle(ctx.tournament.id);
    await syncLeagueChampion(ctx, bundle.matches);
  };

  return (
    <Dialog open onClose={onClose} title={ready ? `${a} × ${b}` : 'Agendar partida'}>
      <div className="space-y-5">
        {ready && (
          <section className="space-y-2">
            <h3 className="font-extrabold">Resultado (MD{match.best_of})</h3>
            <div className="grid grid-cols-2 gap-2">
              {seriesScores(match.best_of).map(([sa, sb]) => {
                const current = match.score_a === sa && match.score_b === sb;
                return (
                  <Button
                    key={`${sa}-${sb}`}
                    variant={current ? 'success' : 'secondary'}
                    onClick={() =>
                      void onSaved(`Resultado salvo: ${a} ${sa} × ${sb} ${b}`, async () => {
                        await reportResult(match.id, sa, sb);
                        await afterResult();
                      })
                    }
                  >
                    <span className="truncate">
                      {sa > sb ? a : b} {Math.max(sa, sb)}–{Math.min(sa, sb)}
                    </span>
                  </Button>
                );
              })}
            </div>
            {match.winner_team_id && (
              <Button
                variant="ghost"
                size="sm"
                icon={<Eraser className="size-4" aria-hidden />}
                onClick={() =>
                  void onSaved('Resultado apagado.', async () => {
                    await clearResult(match.id);
                  })
                }
              >
                Apagar resultado
              </Button>
            )}
          </section>
        )}
        <section className="space-y-2">
          <h3 className="font-extrabold">Data e hora (opcional)</h3>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <TextField label="Quando" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
            </div>
            <Button
              variant="secondary"
              onClick={() =>
                void onSaved(when ? 'Partida agendada.' : 'Agendamento removido.', () =>
                  setMatchSchedule(match.id, when ? new Date(when).toISOString() : null),
                )
              }
            >
              Salvar horário
            </Button>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
