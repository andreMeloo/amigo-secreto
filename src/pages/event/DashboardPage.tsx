import { Link } from 'react-router';
import {
  CircleCheck,
  Circle,
  Eye,
  Hourglass,
  Layers,
  Link2,
  RefreshCw,
  Shuffle,
  UserCheck,
  Users,
} from 'lucide-react';
import { useBundleQuery } from '../../hooks/queries';
import { useEventContext } from './EventLayout';
import { categoryState, eventMetrics, membersOf } from '../../lib/derive';
import { CATEGORY_STATE_LABELS } from '../../lib/statuses';
import { formatValueRange } from '../../lib/money';
import { Button, buttonClasses } from '../../components/ui/Button';
import { Alert, Badge, Card, ProgressBar, StatCard } from '../../components/ui/primitives';
import { CategoryBadgeIcon } from '../../components/icons/CategoryIcon';

export function DashboardPage() {
  const { event, bundle } = useEventContext();
  const live = useBundleQuery(event.id, bundle.categories.some((c) => c.drawn_at));
  const m = eventMetrics(bundle);

  const steps = [
    { done: m.categories > 0, label: 'Criar as brincadeiras (ex.: Amigo Doce, Amigo Havaiana)', to: 'categories' },
    { done: m.approved >= 2, label: 'Cadastrar os participantes e suas preferências', to: 'participants' },
    { done: bundle.restrictions.length > 0, label: 'Configurar restrições, se precisar (opcional)', to: 'restrictions', optional: true },
    { done: m.categories > 0 && m.drawnCategories === m.categories, label: 'Realizar o sorteio', to: 'draw' },
    { done: m.withResults > 0 && m.linksGenerated >= m.withResults, label: 'Gerar e enviar os links pelo WhatsApp', to: 'links' },
    { done: m.withResults > 0 && m.revealed === m.withResults, label: 'Acompanhar quem já revelou', to: 'links' },
  ];

  return (
    <div className="space-y-6">
      {m.pending > 0 && (
        <Alert tone="gold" icon={<UserCheck className="size-5" aria-hidden />} title="Inscrições aguardando aprovação">
          {m.pending === 1 ? '1 pessoa se inscreveu' : `${m.pending} pessoas se inscreveram`} pelo link do evento.{' '}
          <Link to="participants?status=pending" className="font-extrabold underline">
            Revisar inscrições
          </Link>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Participantes" value={m.participants} hint={m.pending ? `${m.pending} pendente(s)` : undefined} icon={<Users className="size-5" aria-hidden />} tone="berry" />
        <StatCard label="Brincadeiras" value={m.categories} hint={`${m.drawnCategories} sorteada(s)`} icon={<Layers className="size-5" aria-hidden />} tone="gold" />
        <StatCard label="Links gerados" value={m.linksGenerated} hint={`de ${m.withResults} com resultado`} icon={<Link2 className="size-5" aria-hidden />} tone="sky" />
        <StatCard label="Já revelaram" value={m.revealed} hint={`${m.pendingReveal} aguardando`} icon={<Eye className="size-5" aria-hidden />} tone="leaf" />
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">Progresso das revelações</h2>
            <p className="text-sm text-ink-soft">
              {m.withResults === 0
                ? 'Disponível depois do sorteio.'
                : `${m.revealed} de ${m.withResults} participantes revelaram (${Math.round(m.revealPercent)}%).`}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className={`size-4 ${live.isFetching ? 'animate-spin' : ''}`} aria-hidden />}
            onClick={() => void live.refetch()}
          >
            Atualizar
          </Button>
        </div>
        <ProgressBar value={m.revealPercent} label="Percentual de participantes que revelaram" />
        <p className="mt-2 text-xs text-ink-muted">
          “Revelado” significa que o link exclusivo daquela pessoa foi usado para abrir o resultado — não é possível
          saber quem estava com o celular.
        </p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <h2 className="mb-3 text-lg font-extrabold">Brincadeiras</h2>
          {bundle.categories.length === 0 ? (
            <p className="text-ink-soft">
              Nenhuma brincadeira ainda.{' '}
              <Link to="categories" className="font-bold text-berry-600 underline">
                Criar a primeira
              </Link>
            </p>
          ) : (
            <ul className="divide-y divide-cream-200">
              {bundle.categories.map((c, i) => {
                const state = categoryState(bundle, c);
                const members = membersOf(bundle, c.id);
                const range = formatValueRange(c.min_value, c.max_value);
                return (
                  <li key={c.id} className="flex items-center gap-3 py-3">
                    <CategoryBadgeIcon icon={c.icon} index={i} />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{c.name}</p>
                      <p className="text-sm text-ink-soft">
                        {members.length} participante(s){range ? ` · ${range}` : ''}
                      </p>
                    </div>
                    <Badge tone={state === 'drawn' ? 'leaf' : state === 'ready' ? 'sky' : 'gold'}>
                      {CATEGORY_STATE_LABELS[state]}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-extrabold">Próximos passos</h2>
          <ol className="space-y-2">
            {steps.map((s) => (
              <li key={s.label}>
                <Link to={s.to} className="flex items-start gap-2 rounded-xl p-1.5 hover:bg-cream-100">
                  {s.done ? (
                    <CircleCheck className="mt-0.5 size-5 shrink-0 text-leaf-600" aria-label="Concluído" />
                  ) : (
                    <Circle className="mt-0.5 size-5 shrink-0 text-ink-muted" aria-label="Pendente" />
                  )}
                  <span className={s.done ? 'text-ink-soft line-through decoration-cream-300' : 'font-semibold'}>
                    {s.label}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          {m.drawnCategories < m.categories && m.categories > 0 && (
            <Link to="draw" className={buttonClasses('primary', 'md', 'mt-4 w-full')}>
              <Shuffle className="size-5" aria-hidden /> Ir para o sorteio
            </Link>
          )}
          {m.drawnCategories > 0 && m.pendingReveal > 0 && (
            <Link to="links" className={buttonClasses('success', 'md', 'mt-4 w-full')}>
              <Hourglass className="size-5" aria-hidden /> Ver quem falta revelar
            </Link>
          )}
        </Card>
      </div>
    </div>
  );
}
