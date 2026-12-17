import { useState } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ArrowLeftRight, Check, Crown, Scale, Shuffle, Users } from 'lucide-react';
import { useTournament, type TournamentContext } from './TournamentLayout';
import { movePlayer, saveTeams, swapPlayers, updateTeam } from '../../lib/lol/api';
import { balanceTeams, type BalanceResult } from '../../lib/lol/balance';
import { averageTierLabel, playerStrength } from '../../lib/lol/labels';
import { ROLES, ROLE_LABELS, type Role } from '../../lib/lol/tiers';
import type { LolTeamRow } from '../../lib/lol/types';
import { errorMessage } from '../../lib/errors';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { InlineSelect } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { RoleChip, sortByRole, TierBadge } from '../../components/lol/LolUi';

function runBalance(ctx: TournamentContext): BalanceResult {
  const enrolled = new Set(ctx.roster.map((r) => r.player_id));
  const players = ctx.roster
    .map((r) => ctx.playerById.get(r.player_id))
    .filter((p) => p !== undefined)
    .map((p) => ({ id: p.id, strength: playerStrength(p), primary: p.primary_role, secondary: p.secondary_role }));
  const restrictions = ctx.restrictions
    .filter((r) => enrolled.has(r.player_a_id) && enrolled.has(r.player_b_id))
    .map((r) => [r.player_a_id, r.player_b_id] as const);
  return balanceTeams({ players, teamCount: ctx.tournament.team_count, restrictions });
}

export function TeamsPage() {
  const ctx = useTournament();
  const { tournament, teams, roster, matches } = ctx;
  const toast = useToast();
  const [preview, setPreview] = useState<BalanceResult | null>(null);
  const [computing, setComputing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRedraw, setConfirmRedraw] = useState(false);

  const minPlayers = tournament.team_count * 2;
  const locked = matches.length > 0;

  function draw() {
    setComputing(true);
    setConfirmRedraw(false);
    // let the spinner paint before the (synchronous) search runs
    window.setTimeout(() => {
      try {
        setPreview(runBalance(ctx));
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setComputing(false);
      }
    }, 40);
  }

  async function confirm() {
    if (!preview) return;
    setSaving(true);
    try {
      await saveTeams(
        tournament.id,
        preview.teams.map((t, i) => ({
          name: teams[i]?.name ?? `Time ${i + 1}`,
          players: t.players.map((p) => ({ player_id: p.id, role: p.role })),
        })),
      );
      await ctx.refresh();
      setPreview(null);
      toast.success('Times salvos! Dê nomes aos times e escolha os capitães.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (roster.length < minPlayers && teams.length === 0) {
    return (
      <EmptyState
        icon={<Users className="size-8" aria-hidden />}
        title="Inscreva mais jogadores"
        description={`Para ${tournament.team_count} times são necessários pelo menos ${minPlayers} jogadores inscritos (hoje: ${roster.length}).`}
        action={
          <Link to="../roster" className={buttonClasses('primary')}>
            Inscrever jogadores
          </Link>
        }
      />
    );
  }

  if (preview) return <PreviewView ctx={ctx} preview={preview} computing={computing} saving={saving} onRedraw={draw} onConfirm={confirm} onCancel={() => setPreview(null)} />;

  if (teams.length === 0) {
    return (
      <Card className="space-y-4 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-sky-50 text-sky-600">
          <Scale className="size-8" aria-hidden />
        </div>
        <h2 className="text-xl font-extrabold">Sortear times equilibrados</h2>
        <p className="mx-auto max-w-xl text-ink-soft">
          O sorteio procura a combinação em que os times ficam com força parecida (pelo elo), cada um com as 5 rotas e o
          máximo de gente na rota que prefere — respeitando as restrições. Você vê o resultado antes de confirmar.
        </p>
        <div>
          <Button size="lg" icon={<Shuffle className="size-5" aria-hidden />} loading={computing} onClick={draw}>
            Sortear times
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <StrengthSummary ctx={ctx} />
        {!locked ? (
          <Button variant="secondary" icon={<Shuffle className="size-4" aria-hidden />} loading={computing} onClick={() => setConfirmRedraw(true)}>
            Sortear de novo
          </Button>
        ) : (
          <p className="text-sm text-ink-soft">Partidas geradas: trocas continuam liberadas, novo sorteio não.</p>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {teams.map((t) => (
          <TeamEditor key={t.id} ctx={ctx} team={t} />
        ))}
        <ReserveCard ctx={ctx} />
      </div>
      <ConfirmDialog
        open={confirmRedraw}
        onClose={() => setConfirmRedraw(false)}
        title="Sortear os times de novo?"
        confirmLabel="Sortear"
        onConfirm={draw}
      >
        <p>Você verá a nova divisão antes de salvar. Se confirmar, nomes e capitães atuais serão substituídos (os nomes são mantidos na mesma ordem).</p>
      </ConfirmDialog>
    </div>
  );
}

function teamStats(ctx: TournamentContext) {
  return ctx.teams.map((t) => {
    const members = ctx.roster.filter((r) => r.team_id === t.id).map((r) => ctx.playerById.get(r.player_id)!).filter(Boolean);
    const total = members.reduce((s, p) => s + playerStrength(p), 0);
    return { team: t, count: members.length, avg: members.length ? total / members.length : 0 };
  });
}

function StrengthSummary({ ctx }: { ctx: TournamentContext }) {
  const stats = teamStats(ctx).filter((s) => s.count > 0);
  if (stats.length < 2) return null;
  const avgs = stats.map((s) => s.avg);
  const spread = Math.max(...avgs) - Math.min(...avgs);
  return (
    <p className="text-sm text-ink-soft">
      Diferença de média entre o time mais forte e o mais fraco:{' '}
      <strong className={spread <= 1.5 ? 'text-leaf-700' : spread <= 3 ? 'text-gold-800' : 'text-berry-700'}>
        {spread.toFixed(1)} divisão(ões)
      </strong>
    </p>
  );
}

function PreviewView({
  ctx,
  preview,
  computing,
  saving,
  onRedraw,
  onConfirm,
  onCancel,
}: {
  ctx: TournamentContext;
  preview: BalanceResult;
  computing: boolean;
  saving: boolean;
  onRedraw: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-4">
      <Alert tone="sky" title="Prévia do sorteio — ainda não foi salvo">
        Diferença entre o time mais forte e o mais fraco: <strong>{(preview.spread / 5).toFixed(1)} divisão(ões) de média</strong>.
        Não gostou? Sorteie outra combinação. Depois de salvar, ainda dá para trocar jogadores à mão.
      </Alert>
      {preview.violations > 0 && (
        <Alert tone="berry" icon={<AlertTriangle className="size-5" aria-hidden />}>
          Não foi possível separar {preview.violations} par(es) com restrição. Revise as restrições ou a quantidade de times.
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {preview.teams.map((t, i) => (
          <Card key={i} className="space-y-2 p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold">{ctx.teams[i]?.name ?? `Time ${i + 1}`}</h3>
              <Badge tone="sky">média {averageTierLabel(t.strength / Math.max(1, t.players.length))}</Badge>
            </div>
            <ul className="divide-y divide-cream-200">
              {sortByRole(t.players).map((tp) => {
                const p = ctx.playerById.get(tp.id)!;
                const off = tp.role && p.primary_role !== 'fill' && p.primary_role !== tp.role && p.secondary_role !== tp.role;
                return (
                  <li key={tp.id} className="flex items-center gap-2 py-1.5">
                    <RoleChip role={tp.role} />
                    <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
                    {off && <Badge tone="gold">fora da rota</Badge>}
                    <TierBadge tier={p.tier} division={p.division} />
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
        {preview.reserves.length > 0 && (
          <Card className="space-y-2 p-4">
            <h3 className="font-extrabold">Reservas (sorteados)</h3>
            <ul className="text-sm">
              {preview.reserves.map((id) => (
                <li key={id}>{ctx.playerById.get(id)?.name}</li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="secondary" icon={<Shuffle className="size-4" aria-hidden />} loading={computing} disabled={saving} onClick={onRedraw}>
          Outra combinação
        </Button>
        <Button variant="success" icon={<Check className="size-4" aria-hidden />} loading={saving} onClick={onConfirm}>
          Confirmar times
        </Button>
      </div>
    </div>
  );
}

function TeamEditor({ ctx, team }: { ctx: TournamentContext; team: LolTeamRow }) {
  const toast = useToast();
  const [name, setName] = useState(team.name);
  const [busy, setBusy] = useState(false);
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const members = ctx.roster.filter((r) => r.team_id === team.id);
  const stat = teamStats(ctx).find((s) => s.team.id === team.id)!;

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    try {
      await action();
      await ctx.refresh();
      if (success) toast.success(success);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveName() {
    const clean = name.trim();
    if (!clean || clean === team.name) return setName(team.name);
    await run(() => updateTeam(team.id, { name: clean.slice(0, 40) }), 'Nome salvo.');
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <input
          aria-label="Nome do time"
          className="min-w-0 flex-1 rounded-xl bg-transparent px-2 py-1 text-lg font-extrabold ring-1 ring-transparent hover:ring-cream-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-400"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void saveName()}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <Badge tone="sky">{stat.count ? averageTierLabel(stat.avg) : '—'}</Badge>
      </div>
      <ul className="space-y-1">
        {sortByRole(members.map((m) => ({ ...m, role: m.assigned_role }))).map((m) => {
          const p = ctx.playerById.get(m.player_id);
          if (!p) return null;
          return (
            <li key={m.player_id} className="flex flex-wrap items-center gap-2 rounded-xl p-1.5 hover:bg-cream-50">
              <InlineSelect
                aria-label={`Rota de ${p.name}`}
                className="!h-9 !w-28 !px-2"
                value={m.assigned_role ?? ''}
                disabled={busy}
                onChange={(e) => void run(() => movePlayer(ctx.tournament.id, p.id, team.id, (e.target.value || null) as Role | null))}
              >
                <option value="">Sem rota</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </InlineSelect>
              <span className="flex min-w-0 flex-1 items-center gap-1 font-bold">
                <span className="truncate">{p.name}</span>
                {team.captain_player_id === p.id && <Crown className="size-4 shrink-0 text-gold-600" aria-label="Capitão" />}
              </span>
              <TierBadge tier={p.tier} division={p.division} />
              <Button variant="ghost" size="sm" aria-label={`Trocar ou mover ${p.name}`} onClick={() => setSwapFor(p.id)} disabled={busy}>
                <ArrowLeftRight className="size-4" aria-hidden />
              </Button>
            </li>
          );
        })}
        {members.length === 0 && <li className="p-2 text-sm text-ink-soft">Time vazio.</li>}
      </ul>
      <label className="flex items-center gap-2 text-sm">
        <Crown className="size-4 text-gold-600" aria-hidden />
        <span className="font-bold">Capitão</span>
        <InlineSelect
          aria-label={`Capitão de ${team.name}`}
          className="!h-9 flex-1 !px-2"
          value={team.captain_player_id ?? ''}
          disabled={busy}
          onChange={(e) => void run(() => updateTeam(team.id, { captain_player_id: e.target.value || null }), 'Capitão definido.')}
        >
          <option value="">Nenhum</option>
          {members.map((m) => (
            <option key={m.player_id} value={m.player_id}>
              {ctx.playerById.get(m.player_id)?.name}
            </option>
          ))}
        </InlineSelect>
      </label>
      {swapFor && <MoveDialog ctx={ctx} playerId={swapFor} onClose={() => setSwapFor(null)} />}
    </Card>
  );
}

function ReserveCard({ ctx }: { ctx: TournamentContext }) {
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const reserves = ctx.roster.filter((r) => !r.team_id);
  return (
    <Card className="space-y-2 bg-cream-50 p-4">
      <h3 className="text-lg font-extrabold">Reservas ({reserves.length})</h3>
      {reserves.length === 0 && <p className="text-sm text-ink-soft">Sem reservas. Quem for inscrito depois do sorteio entra aqui.</p>}
      <ul className="space-y-1">
        {reserves.map((r) => {
          const p = ctx.playerById.get(r.player_id);
          if (!p) return null;
          return (
            <li key={p.id} className="flex items-center gap-2 rounded-xl p-1.5">
              <RoleChip role={p.primary_role} muted />
              <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
              <TierBadge tier={p.tier} division={p.division} />
              <Button variant="ghost" size="sm" aria-label={`Colocar ${p.name} em um time`} onClick={() => setSwapFor(p.id)}>
                <ArrowLeftRight className="size-4" aria-hidden />
              </Button>
            </li>
          );
        })}
      </ul>
      {swapFor && <MoveDialog ctx={ctx} playerId={swapFor} onClose={() => setSwapFor(null)} />}
    </Card>
  );
}

function MoveDialog({ ctx, playerId, onClose }: { ctx: TournamentContext; playerId: string; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const player = ctx.playerById.get(playerId)!;
  const entry = ctx.roster.find((r) => r.player_id === playerId)!;
  const others = ctx.roster
    .filter((r) => r.player_id !== playerId && r.team_id !== entry.team_id)
    .map((r) => ({ r, p: ctx.playerById.get(r.player_id)! }))
    .filter((x) => x.p);

  async function run(action: () => Promise<void>, msg: string) {
    setBusy(true);
    try {
      await action();
      await ctx.refresh();
      toast.success(msg);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const freeRole = (teamId: string): Role | null => {
    const used = new Set(ctx.roster.filter((r) => r.team_id === teamId).map((r) => r.assigned_role));
    const prefs = [player.primary_role, player.secondary_role].filter((r): r is Role => !!r && r !== 'fill');
    return prefs.find((r) => !used.has(r)) ?? ROLES.find((r) => !used.has(r)) ?? null;
  };

  return (
    <Dialog open onClose={onClose} title={`Mover ou trocar ${player.name}`} busy={busy}>
      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className="font-extrabold">Mover para</h3>
          <div className="flex flex-wrap gap-2">
            {ctx.teams
              .filter((t) => t.id !== entry.team_id)
              .map((t) => {
                const count = ctx.roster.filter((r) => r.team_id === t.id).length;
                return (
                  <Button
                    key={t.id}
                    variant="secondary"
                    size="sm"
                    disabled={busy || count >= 5}
                    title={count >= 5 ? 'Time completo: use a troca' : undefined}
                    onClick={() => void run(() => movePlayer(ctx.tournament.id, playerId, t.id, freeRole(t.id)), `${player.name} foi para ${t.name}.`)}
                  >
                    {t.name} ({count}/5)
                  </Button>
                );
              })}
            {entry.team_id && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => movePlayer(ctx.tournament.id, playerId, null, null), `${player.name} foi para a reserva.`)}>
                Reserva
              </Button>
            )}
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="font-extrabold">Trocar de lugar com</h3>
          <p className="text-sm text-ink-soft">Os dois trocam de time e de rota.</p>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {others.map(({ r, p }) => (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={busy}
                  className="flex w-full items-center gap-2 rounded-xl p-2 text-left hover:bg-cream-100 disabled:opacity-60"
                  onClick={() => void run(() => swapPlayers(ctx.tournament.id, playerId, p.id), `${player.name} ⇄ ${p.name}`)}
                >
                  <RoleChip role={r.assigned_role} muted />
                  <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
                  <span className="text-xs text-ink-muted">{r.team_id ? ctx.teamName(r.team_id) : 'Reserva'}</span>
                  <TierBadge tier={p.tier} division={p.division} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
