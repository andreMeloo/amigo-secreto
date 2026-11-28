import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleAlert,
  CircleCheck,
  Link2,
  Lock,
  PartyPopper,
  RotateCcw,
  Shuffle,
  TriangleAlert,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useEventContext } from './EventLayout';
import { addParticipantToDrawnCategory, performDraw, previewDraw, resetDraw, type DrawPreviewCategory } from '../../lib/api';
import { membersOf } from '../../lib/derive';
import { formatDateTime } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { queryKeys } from '../../hooks/queries';
import { Button, buttonClasses } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Checkbox, SelectField, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { CategoryBadgeIcon } from '../../components/icons/CategoryIcon';
import { Confetti } from '../../components/icons/Confetti';

const RESET_PHRASE = 'REFAZER SORTEIO';

export function DrawPage() {
  const { event, bundle, readOnly, refetchBundle } = useEventContext();
  const toast = useToast();
  const client = useQueryClient();
  const preview = useQuery({
    queryKey: ['event', event.id, 'preview', bundle],
    queryFn: () => previewDraw(event.id),
  });
  const [selected, setSelected] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [justDrawn, setJustDrawn] = useState<string[]>([]);
  const [resetting, setResetting] = useState<DrawPreviewCategory | null>(null);
  const [including, setIncluding] = useState<DrawPreviewCategory | null>(null);

  if (preview.isLoading) return <Spinner label="Verificando as brincadeiras…" />;
  if (preview.error) return <Alert tone="berry">{errorMessage(preview.error)}</Alert>;
  const categories = preview.data ?? [];

  if (categories.length === 0) {
    return (
      <EmptyState
        icon={<Shuffle className="size-8" aria-hidden />}
        title="Nada para sortear ainda"
        description="Crie pelo menos uma brincadeira e adicione participantes."
        action={
          <Link to="../categories" className={buttonClasses('primary')}>
            Criar brincadeira
          </Link>
        }
      />
    );
  }

  const drawable = categories.filter((c) => !c.drawn_at && c.participant_count >= 2 && c.feasible === true);
  const selectedIds = selected ?? drawable.map((c) => c.category_id);
  const chosen = categories.filter((c) => selectedIds.includes(c.category_id) && !c.drawn_at);

  async function doDraw() {
    setDrawing(true);
    setDrawError(null);
    try {
      await performDraw(event.id, chosen.map((c) => c.category_id));
      await Promise.all([refetchBundle(), client.invalidateQueries({ queryKey: queryKeys.event(event.id) })]);
      setJustDrawn(chosen.map((c) => c.name));
      setConfirming(false);
      setUnderstood(false);
      setSelected(null);
      toast.success('Sorteio realizado com sucesso!');
    } catch (err) {
      setDrawError(errorMessage(err));
    } finally {
      setDrawing(false);
    }
  }

  return (
    <>
      <Confetti fire={justDrawn.length > 0} />
      <PageHeader
        title="Sorteio"
        description="O sorteio acontece no servidor, com aleatoriedade criptográfica. Ninguém — nem você — vê os pares."
      />

      {justDrawn.length > 0 && (
        <div className="mb-6">
          <Card className="flex flex-col items-center gap-3 bg-leaf-50 text-center ring-leaf-100 animate-pop-in">
            <PartyPopper className="size-10 text-leaf-600" aria-hidden />
            <h2 className="text-xl font-extrabold">Sorteio realizado: {justDrawn.join(', ')}!</h2>
            <p className="max-w-lg text-ink-soft">
              Os resultados estão guardados em segredo. Agora gere os links exclusivos e envie para cada pessoa pelo
              WhatsApp.
            </p>
            <Link to="../links" className={buttonClasses('success', 'lg')}>
              <Link2 className="size-5" aria-hidden /> Gerar e enviar links
            </Link>
          </Card>
        </div>
      )}

      <ul className="grid gap-4 md:grid-cols-2">
        {categories.map((c, i) => {
          const isSelected = selectedIds.includes(c.category_id);
          const canDraw = drawable.some((d) => d.category_id === c.category_id);
          return (
            <li key={c.category_id}>
              <Card className={`flex h-full flex-col gap-3 ${isSelected && !c.drawn_at ? 'ring-2 ring-gold-400' : ''}`}>
                <div className="flex items-start gap-3">
                  <CategoryBadgeIcon icon={c.icon} index={i} />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-extrabold">{c.name}</h2>
                    <p className="text-sm text-ink-soft">
                      {c.participant_count} participante(s) aprovado(s) · {c.restriction_count} restrição(ões)
                    </p>
                  </div>
                  {!c.drawn_at && canDraw && !readOnly && (
                    <input
                      type="checkbox"
                      className="mt-1 size-6 accent-berry-500"
                      checked={isSelected}
                      onChange={(e) =>
                        setSelected(e.target.checked ? [...selectedIds, c.category_id] : selectedIds.filter((x) => x !== c.category_id))
                      }
                      aria-label={`Incluir ${c.name} no sorteio`}
                    />
                  )}
                </div>

                {c.drawn_at ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="leaf" icon={<Lock className="size-3" aria-hidden />}>
                      Sorteado em {formatDateTime(c.drawn_at, event.timezone)}
                    </Badge>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm">
                    {c.participant_count < 2 && (
                      <p className="flex items-center gap-1.5 font-bold text-gold-800">
                        <CircleAlert className="size-4" aria-hidden /> Precisa de pelo menos 2 pessoas aprovadas.
                      </p>
                    )}
                    {c.feasible === false && (
                      <p className="flex items-center gap-1.5 font-bold text-berry-700">
                        <TriangleAlert className="size-4" aria-hidden /> Impossível sortear com as restrições atuais.
                      </p>
                    )}
                    {c.feasible === true && (
                      <p className="flex items-center gap-1.5 font-bold text-leaf-700">
                        <CircleCheck className="size-4" aria-hidden /> Pronta para sortear.
                      </p>
                    )}
                    {c.pending_count > 0 && (
                      <p className="flex items-center gap-1.5 text-ink-soft">
                        <UserCheck className="size-4" aria-hidden /> {c.pending_count} inscrição(ões) pendente(s) não
                        entrarão.
                      </p>
                    )}
                    {c.missing_required.length > 0 && (
                      <details className="rounded-xl bg-gold-100 p-2 text-gold-800">
                        <summary className="cursor-pointer font-bold">
                          {c.missing_required.length} pessoa(s) com informação faltando
                        </summary>
                        <ul className="mt-1 list-inside list-disc">
                          {c.missing_required.map((m) => (
                            <li key={m.participant}>
                              {m.participant}: {m.fields.join(', ')}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}

                {c.drawn_at && !readOnly && (
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Button variant="secondary" size="sm" icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setIncluding(c)}>
                      Incluir pessoa
                    </Button>
                    <Button variant="danger" size="sm" icon={<RotateCcw className="size-4" aria-hidden />} onClick={() => setResetting(c)}>
                      Refazer sorteio
                    </Button>
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>

      {!readOnly && drawable.length > 0 && (
        <div className="sticky bottom-4 z-20 mt-6 flex justify-center">
          <Button size="lg" icon={<Shuffle className="size-5" aria-hidden />} disabled={chosen.length === 0} onClick={() => setConfirming(true)} className="shadow-lifted">
            Sortear {chosen.length === 1 ? chosen[0]!.name : `${chosen.length} brincadeiras`}
          </Button>
        </div>
      )}

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Confirmar sorteio"
        busy={drawing}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={drawing}>
              Voltar
            </Button>
            <Button onClick={() => void doDraw()} loading={drawing} disabled={!understood} icon={<Shuffle className="size-5" aria-hidden />}>
              Realizar sorteio
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {drawError && <Alert tone="berry">{drawError}</Alert>}
          <ul className="space-y-3">
            {chosen.map((c) => {
              const restrictions = bundle.restrictions.filter((r) => r.category_id === null || r.category_id === c.category_id);
              return (
                <li key={c.category_id} className="rounded-2xl bg-cream-50 p-3 ring-1 ring-cream-300">
                  <p className="font-extrabold">{c.name}</p>
                  <p className="text-sm text-ink-soft">
                    {c.participant_count} participantes:{' '}
                    {membersOf(bundle, c.category_id)
                      .filter((p) => p.registration_status === 'approved')
                      .map((p) => p.full_name)
                      .join(', ')}
                  </p>
                  <p className="text-sm text-ink-soft">
                    {restrictions.length === 0 ? 'Sem restrições.' : `${c.restriction_count} restrição(ões) ativa(s).`}
                  </p>
                  {c.missing_required.length > 0 && (
                    <p className="text-sm font-bold text-gold-800">
                      Atenção: {c.missing_required.length} pessoa(s) sem todas as informações obrigatórias (
                      {c.missing_required.map((m) => m.participant).join(', ')}). Dá para completar depois do sorteio.
                    </p>
                  )}
                  {c.pending_count > 0 && (
                    <p className="text-sm text-ink-soft">{c.pending_count} inscrição(ões) pendente(s) ficarão de fora.</p>
                  )}
                </li>
              );
            })}
          </ul>
          <Alert tone="gold" icon={<Lock className="size-5" aria-hidden />} title="Depois do sorteio">
            Os participantes destas brincadeiras ficam travados: não será possível incluir, remover pessoas ou mudar
            restrições sem refazer o sorteio. A inscrição pelo link também é encerrada para elas.
          </Alert>
          <Checkbox label="Entendi e quero sortear agora" checked={understood} onChange={setUnderstood} />
        </div>
      </Dialog>

      {including && (
        <IncludeDialog
          category={including}
          candidates={bundle.participants.filter(
            (p) =>
              p.registration_status === 'approved' &&
              !bundle.memberships.some((m) => m.category_id === including.category_id && m.participant_id === p.id),
          )}
          onClose={() => setIncluding(null)}
          onReset={() => {
            setResetting(including);
            setIncluding(null);
          }}
          onDone={async (name) => {
            await Promise.all([refetchBundle(), client.invalidateQueries({ queryKey: ['event', event.id, 'preview'] })]);
            setIncluding(null);
            toast.success(`${name} entrou em ${including.name}! Gere o link dela(e) na aba Links e revelações.`);
          }}
        />
      )}

      {resetting && (
        <ResetDialog
          category={resetting}
          revealedCount={membersOf(bundle, resetting.category_id).filter((p) => p.first_revealed_at).length}
          memberCount={membersOf(bundle, resetting.category_id).length}
          onClose={() => setResetting(null)}
          onDone={async (message) => {
            await Promise.all([refetchBundle(), client.invalidateQueries({ queryKey: queryKeys.event(event.id) })]);
            setResetting(null);
            setJustDrawn([]);
            toast.success(message);
          }}
        />
      )}
    </>
  );
}

function ResetDialog({
  category,
  revealedCount,
  memberCount,
  onClose,
  onDone,
}: {
  category: DrawPreviewCategory;
  revealedCount: number;
  memberCount: number;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = phrase.trim().toUpperCase() === RESET_PHRASE;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await resetDraw(category.category_id, phrase);
      await onDone(
        `Sorteio de ${category.name} desfeito. ${res.revoked_links} link(s) foram invalidados — gere novos após sortear de novo.`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={`Refazer o sorteio de ${category.name}?`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void confirm()} loading={busy} disabled={!matches} icon={<RotateCcw className="size-4" aria-hidden />}>
            Desfazer sorteio
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="berry">{error}</Alert>}
        <Alert tone="berry" icon={<TriangleAlert className="size-5" aria-hidden />} title="Esta ação não pode ser desfeita">
          <ul className="mt-1 list-inside list-disc space-y-1">
            <li>Os pares atuais de {category.name} serão apagados.</li>
            <li>
              Os links das {memberCount} pessoa(s) desta brincadeira serão invalidados (inclusive para as outras
              brincadeiras que elas participam). Será preciso gerar e enviar links novos.
            </li>
            <li>O histórico de revelação dessas pessoas será zerado.</li>
          </ul>
        </Alert>
        {revealedCount > 0 && (
          <Alert tone="gold" icon={<CircleAlert className="size-5" aria-hidden />} title={`${revealedCount} pessoa(s) já viram o resultado`}>
            Quem já revelou continuará sabendo quem tirou — não há como tornar um resultado secreto de novo. Considere
            se vale a pena refazer.
          </Alert>
        )}
        <TextField
          label={`Para confirmar, digite ${RESET_PHRASE}`}
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
        />
      </div>
    </Dialog>
  );
}

function IncludeDialog({
  category,
  candidates,
  onClose,
  onReset,
  onDone,
}: {
  category: DrawPreviewCategory;
  candidates: Array<{ id: string; full_name: string }>;
  onClose: () => void;
  onReset: () => void;
  onDone: (name: string) => Promise<void>;
}) {
  const [participantId, setParticipantId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [impossible, setImpossible] = useState(false);

  async function confirm() {
    const person = candidates.find((p) => p.id === participantId);
    if (!person) return setError('Escolha quem vai entrar.');
    setBusy(true);
    setError(null);
    setImpossible(false);
    try {
      await addParticipantToDrawnCategory(category.category_id, person.id);
      await onDone(person.full_name);
    } catch (err) {
      setError(errorMessage(err));
      setImpossible((err as { code?: string }).code === 'INSERT_IMPOSSIBLE');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={`Incluir pessoa em ${category.name}`}
      description="Para quem chegou depois do sorteio, sem precisar refazer tudo."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void confirm()} loading={busy} disabled={!participantId} icon={<UserPlus className="size-4" aria-hidden />}>
            Incluir
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert tone="sky" title="Como funciona">
          <ul className="mt-1 list-inside list-disc space-y-1">
            <li>A pessoa nova entra no lugar de um par já sorteado (quem tirava X passa a tirar a pessoa nova, e ela tira X).</li>
            <li>Só muda o resultado de <strong>uma</strong> pessoa que ainda não revelou — escolhida em segredo, por sorteio.</li>
            <li>Ninguém precisa receber link novo. Só a pessoa incluída recebe o link dela.</li>
            <li>As restrições continuam valendo.</li>
          </ul>
        </Alert>
        {error && <Alert tone="berry">{error}</Alert>}
        {impossible && (
          <Button variant="danger" size="sm" icon={<RotateCcw className="size-4" aria-hidden />} onClick={onReset}>
            Refazer o sorteio de {category.name}
          </Button>
        )}
        {candidates.length === 0 ? (
          <p className="text-sm text-ink-soft">
            Todas as pessoas aprovadas já participam. Cadastre a pessoa nova na aba <strong>Participantes</strong> (sem marcar
            esta brincadeira) e volte aqui.
          </p>
        ) : (
          <SelectField label="Quem vai entrar" value={participantId} onChange={(e) => setParticipantId(e.target.value)}>
            <option value="">Selecione…</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </SelectField>
        )}
        <p className="text-xs text-ink-muted">
          Não está na lista? Cadastre primeiro na aba Participantes. Se preferir sortear tudo de novo, use “Refazer
          sorteio”.
        </p>
      </div>
    </Dialog>
  );
}
