import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock } from 'lucide-react';
import { lolKeys, useSeasonsQuery, useTournamentBundleQuery } from '../../hooks/lolQueries';
import { createTournament, updateTournament } from '../../lib/lol/api';
import type { BestOf, LolTournamentRow, TournamentFormat } from '../../lib/lol/types';
import { FORMAT_DESCRIPTIONS, FORMAT_LABELS } from '../../lib/lol/labels';
import { validateGroupsConfig } from '../../lib/lol/schedule';
import { errorMessage } from '../../lib/errors';
import { Button, buttonClasses } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/form';
import { Alert, Card, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';

export function TournamentFormPage() {
  const { tournamentId } = useParams();
  const bundle = useTournamentBundleQuery(tournamentId ?? '');
  if (tournamentId && bundle.isLoading) return <Spinner />;
  return (
    <TournamentForm
      key={bundle.data?.tournament.id ?? 'new'}
      tournament={tournamentId ? bundle.data?.tournament : undefined}
      locked={Boolean(tournamentId && bundle.data && bundle.data.teams.length > 0)}
      scheduleLocked={Boolean(tournamentId && bundle.data && bundle.data.matches.length > 0)}
    />
  );
}

const FORMATS: TournamentFormat[] = ['round_robin', 'single_elimination', 'groups_knockout'];
const BEST_OF: BestOf[] = [1, 3, 5];

function TournamentForm({
  tournament,
  locked,
  scheduleLocked,
}: {
  tournament?: LolTournamentRow;
  locked: boolean;
  scheduleLocked: boolean;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const seasons = useSeasonsQuery();
  const isEdit = Boolean(tournament);

  const [name, setName] = useState(tournament?.name ?? '');
  const [description, setDescription] = useState(tournament?.description ?? '');
  const [startsOn, setStartsOn] = useState(tournament?.starts_on ?? '');
  const [seasonId, setSeasonId] = useState(tournament?.season_id ?? '');
  const [format, setFormat] = useState<TournamentFormat>(tournament?.format ?? 'round_robin');
  const [teamCount, setTeamCount] = useState(String(tournament?.team_count ?? 4));
  const [legs, setLegs] = useState<1 | 2>(tournament?.round_robin_legs ?? 1);
  const [groupCount, setGroupCount] = useState(String(tournament?.group_count ?? 2));
  const [advance, setAdvance] = useState(String(tournament?.advance_per_group ?? 2));
  const [groupBo, setGroupBo] = useState<BestOf>(tournament?.group_best_of ?? 1);
  const [koBo, setKoBo] = useState<BestOf>(tournament?.knockout_best_of ?? 1);
  const [finalBo, setFinalBo] = useState<BestOf>(tournament?.final_best_of ?? 3);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const teams = Number(teamCount);
  const groupsError =
    format === 'groups_knockout' ? validateGroupsConfig(teams, Number(groupCount), Number(advance)) : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Dê um nome ao campeonato (pelo menos 2 letras).');
    if (!Number.isInteger(teams) || teams < 2 || teams > 32) return setError('Use de 2 a 32 times.');
    if (groupsError) return setError(groupsError);
    setSaving(true);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      starts_on: startsOn || null,
      season_id: seasonId || null,
      ...(locked ? {} : { format, team_count: teams }),
      ...(scheduleLocked
        ? {}
        : {
            round_robin_legs: legs,
            group_count: Number(groupCount),
            advance_per_group: Number(advance),
            group_best_of: groupBo,
            knockout_best_of: koBo,
            final_best_of: finalBo,
          }),
    };
    try {
      const saved = tournament ? await updateTournament(tournament.id, payload) : await createTournament(payload);
      await client.invalidateQueries({ queryKey: lolKeys.tournaments });
      await client.invalidateQueries({ queryKey: lolKeys.tournament(saved.id) });
      toast.success(isEdit ? 'Campeonato atualizado!' : 'Campeonato criado! Agora escolha quem vai jogar.');
      navigate(isEdit ? `/lol/tournaments/${saved.id}` : `/lol/tournaments/${saved.id}/roster`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const showLeague = format !== 'single_elimination';
  const showKnockout = format !== 'round_robin';

  return (
    <div className="mx-auto max-w-2xl">
      <Link to={tournament ? `/lol/tournaments/${tournament.id}` : '/lol'} className={buttonClasses('ghost', 'sm', 'mb-3 -ml-2')}>
        <ArrowLeft className="size-4" aria-hidden /> Voltar
      </Link>
      <PageHeader title={isEdit ? 'Editar campeonato' : 'Novo campeonato'} />
      <Card className="p-6">
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          {error && <Alert tone="berry">{error}</Alert>}
          <fieldset disabled={saving} className="space-y-5">
            <TextField label="Nome do campeonato" required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex.: Copa de Fim de Ano" />
            <TextAreaField label="Descrição (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} placeholder="Regras, premiação simbólica, horário…" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Data de início (opcional)" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
              <SelectField
                label="Temporada (opcional)"
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value)}
                hint={<>Agrupa campeonatos no histórico. Crie temporadas em <Link className="underline" to="/lol/history">Histórico</Link>.</>}
              >
                <option value="">Sem temporada</option>
                {seasons.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
            </div>

            <fieldset disabled={locked} className="space-y-3">
              <legend className="mb-1 text-sm font-bold">Formato</legend>
              {locked && (
                <Alert tone="sky" icon={<Lock className="size-5" aria-hidden />}>
                  Os times já foram sorteados, por isso o formato e a quantidade de times não podem mudar.
                </Alert>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                {FORMATS.map((f) => (
                  <label
                    key={f}
                    className={`cursor-pointer rounded-2xl p-3 ring-1 transition ${
                      format === f ? 'bg-sky-50 ring-2 ring-sky-600' : 'bg-cream-50 ring-cream-300 hover:ring-gold-400'
                    } ${locked ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    <input type="radio" name="format" value={f} checked={format === f} onChange={() => setFormat(f)} className="sr-only" />
                    <span className="block font-extrabold">{FORMAT_LABELS[f]}</span>
                    <span className="block text-xs text-ink-soft">{FORMAT_DESCRIPTIONS[f]}</span>
                  </label>
                ))}
              </div>
              <TextField
                label="Quantidade de times"
                type="number"
                inputMode="numeric"
                min={2}
                max={32}
                value={teamCount}
                onChange={(e) => setTeamCount(e.target.value)}
                hint={`Times de 5 jogadores: ${Number.isFinite(teams) ? teams * 5 : '—'} jogadores. Quem sobrar fica na reserva.`}
              />
            </fieldset>

            <fieldset disabled={scheduleLocked} className="space-y-4">
              <legend className="mb-1 text-sm font-bold">Partidas</legend>
              {scheduleLocked && (
                <Alert tone="sky" icon={<Lock className="size-5" aria-hidden />}>
                  As partidas já foram geradas. Para mudar estas opções, apague as partidas na aba Partidas.
                </Alert>
              )}
              {format === 'groups_knockout' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Quantidade de grupos" type="number" min={2} max={8} value={groupCount} onChange={(e) => setGroupCount(e.target.value)} />
                  <TextField label="Classificados por grupo" type="number" min={1} max={8} value={advance} onChange={(e) => setAdvance(e.target.value)} error={groupsError} />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-3">
                {showLeague && (
                  <>
                    <SelectField label="Turnos" value={legs} onChange={(e) => setLegs(Number(e.target.value) as 1 | 2)}>
                      <option value={1}>Turno único</option>
                      <option value={2}>Turno e returno</option>
                    </SelectField>
                    <SelectField
                      label={format === 'groups_knockout' ? 'Séries nos grupos' : 'Séries'}
                      value={groupBo}
                      onChange={(e) => setGroupBo(Number(e.target.value) as BestOf)}
                    >
                      {BEST_OF.map((b) => (
                        <option key={b} value={b}>
                          Melhor de {b} (MD{b})
                        </option>
                      ))}
                    </SelectField>
                  </>
                )}
                {showKnockout && (
                  <>
                    <SelectField label="Séries do mata-mata" value={koBo} onChange={(e) => setKoBo(Number(e.target.value) as BestOf)}>
                      {BEST_OF.map((b) => (
                        <option key={b} value={b}>
                          Melhor de {b} (MD{b})
                        </option>
                      ))}
                    </SelectField>
                    <SelectField label="Final" value={finalBo} onChange={(e) => setFinalBo(Number(e.target.value) as BestOf)}>
                      {BEST_OF.map((b) => (
                        <option key={b} value={b}>
                          Melhor de {b} (MD{b})
                        </option>
                      ))}
                    </SelectField>
                  </>
                )}
              </div>
            </fieldset>
          </fieldset>
          <div className="flex justify-end gap-2 border-t border-cream-200 pt-4">
            <Link to={tournament ? `/lol/tournaments/${tournament.id}` : '/lol'} className={buttonClasses('ghost')}>
              Cancelar
            </Link>
            <Button type="submit" loading={saving}>
              {isEdit ? 'Salvar alterações' : 'Criar campeonato'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
