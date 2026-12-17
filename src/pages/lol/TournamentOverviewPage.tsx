import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CheckCircle2, Circle, Copy, ExternalLink, Link2, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';
import { useTournament } from './TournamentLayout';
import { deleteTournament, regeneratePublicLink } from '../../lib/lol/api';
import { upcomingMatches, recentResults } from '../../lib/lol/view';
import { appBaseUrl, buildWhatsAppUrl, copyToClipboard } from '../../lib/share';
import { formatDateTime } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { TextField } from '../../components/ui/form';
import { Card } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { ChampionBanner, MatchScoreLine } from '../../components/lol/LolUi';

export function publicTournamentUrl(slug: string): string {
  return `${appBaseUrl()}#/t/${slug}`;
}

export function TournamentOverviewPage() {
  const ctx = useTournament();
  const { tournament, teams, roster, matches, teamName, playerById } = ctx;
  const toast = useToast();
  const navigate = useNavigate();
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [busy, setBusy] = useState(false);

  const url = publicTournamentUrl(tournament.public_slug);
  const capacity = tournament.team_count * 5;
  const next = upcomingMatches(matches).slice(0, 5);
  const recent = recentResults(matches, 5);
  const champion = tournament.champion_team_id ? teams.find((t) => t.id === tournament.champion_team_id) : null;
  const championPlayers = champion
    ? roster.filter((r) => r.team_id === champion.id).map((r) => playerById.get(r.player_id)?.name ?? '')
    : [];

  const steps = [
    { done: roster.length >= tournament.team_count * 2, label: `Inscrever jogadores (${roster.length} inscritos, ${capacity} vagas)`, to: 'roster' },
    { done: teams.length > 0, label: 'Sortear e ajustar os times', to: 'teams' },
    { done: matches.length > 0, label: 'Gerar as partidas', to: 'matches' },
    { done: tournament.status === 'finished', label: 'Lançar os resultados até o campeão', to: 'matches' },
  ];

  const message = `🏆 ${tournament.name}\nAcompanhe times, tabela e próximas partidas:\n${url}`;

  return (
    <div className="space-y-6">
      {champion && <ChampionBanner name={champion.name} players={championPlayers} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-extrabold">Passo a passo</h2>
          <ol className="space-y-2">
            {steps.map((s) => (
              <li key={s.label}>
                <Link to={s.to} className="flex items-center gap-3 rounded-xl p-2 hover:bg-cream-100">
                  {s.done ? (
                    <CheckCircle2 className="size-5 text-leaf-600" aria-label="Concluído" />
                  ) : (
                    <Circle className="size-5 text-ink-muted" aria-label="Pendente" />
                  )}
                  <span className={s.done ? 'text-ink-soft' : 'font-bold'}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center gap-2">
            <Link2 className="size-5 text-sky-600" aria-hidden />
            <h2 className="text-lg font-extrabold">Página pública</h2>
          </div>
          <p className="text-sm text-ink-soft">
            Qualquer pessoa com o link vê os times, a tabela, a chave e as próximas partidas — sem login. Elo e Riot ID
            aparecem; suas observações sobre os jogadores, não.
          </p>
          <p className="break-all rounded-xl bg-cream-100 p-3 font-mono text-xs">{url}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<Copy className="size-4" aria-hidden />}
              onClick={async () => {
                if (await copyToClipboard(url)) toast.success('Link copiado!');
                else toast.error('Não foi possível copiar. Selecione o link e copie manualmente.');
              }}
            >
              Copiar
            </Button>
            <a href={buildWhatsAppUrl(message)} target="_blank" rel="noreferrer" className={buttonClasses('whatsapp', 'sm')}>
              <MessageCircle className="size-4" aria-hidden /> WhatsApp
            </a>
            <a href={url} target="_blank" rel="noreferrer" className={buttonClasses('ghost', 'sm')}>
              <ExternalLink className="size-4" aria-hidden /> Abrir
            </a>
            <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => setConfirmRegen(true)}>
              Gerar novo link
            </Button>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-extrabold">Próximas partidas</h2>
          {next.length === 0 && <p className="text-sm text-ink-soft">Nenhuma partida pendente com os dois times definidos.</p>}
          <ul className="space-y-2">
            {next.map((m) => (
              <li key={m.id} className="rounded-xl bg-cream-50 p-2 ring-1 ring-cream-200">
                <MatchScoreLine match={m} teamName={teamName} />
                {m.scheduled_at && <p className="mt-1 text-center text-xs text-ink-muted">{formatDateTime(m.scheduled_at)}</p>}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-extrabold">Últimos resultados</h2>
          {recent.length === 0 && <p className="text-sm text-ink-soft">Nenhum resultado lançado ainda.</p>}
          <ul className="space-y-2">
            {recent.map((m) => (
              <li key={m.id} className="rounded-xl bg-cream-50 p-2 ring-1 ring-cream-200">
                <MatchScoreLine match={m} teamName={teamName} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="flex flex-col gap-3 ring-berry-100 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-extrabold">Excluir campeonato</h2>
          <p className="text-sm text-ink-soft">Apaga times, partidas e resultados. Os jogadores continuam cadastrados.</p>
        </div>
        <Button variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmDelete(true)}>
          Excluir
        </Button>
      </Card>

      <ConfirmDialog
        open={confirmRegen}
        onClose={() => setConfirmRegen(false)}
        title="Gerar novo link público?"
        confirmLabel="Gerar novo link"
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await regeneratePublicLink(tournament.id);
            await ctx.refresh();
            toast.success('Novo link gerado. O anterior parou de funcionar.');
            setConfirmRegen(false);
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>O link atual deixará de funcionar. Use se ele foi parar em um grupo que não deveria.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir campeonato?"
        confirmLabel="Excluir para sempre"
        confirmVariant="danger"
        loading={busy}
        confirmDisabled={deleteText.trim() !== tournament.name}
        onConfirm={async () => {
          setBusy(true);
          try {
            await deleteTournament(tournament.id);
            await ctx.refresh();
            toast.success('Campeonato excluído.');
            navigate('/lol');
          } catch (err) {
            toast.error(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <p>
          Isso não pode ser desfeito e o campeonato sai do histórico. Digite <strong>{tournament.name}</strong> para
          confirmar.
        </p>
        <TextField label="Nome do campeonato" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
      </ConfirmDialog>
    </div>
  );
}
