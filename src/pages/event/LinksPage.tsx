import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Copy,
  Eye,
  KeyRound,
  Link2,
  MessageSquareText,
  RefreshCw,
  Share2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useEventContext } from './EventLayout';
import { useBundleQuery } from '../../hooks/queries';
import { generateAccessLinks, regenerateAccessLink, updateEvent } from '../../lib/api';
import { displayName, normalizeSearch, participantViews, type ParticipantView } from '../../lib/derive';
import { formatDateTime } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { linkStore, type StoredLinks } from '../../lib/linkStore';
import {
  buildRevealUrl,
  buildWhatsAppUrl,
  copyToClipboard,
  DEFAULT_SHARE_TEMPLATE,
  joinNames,
  renderTemplate,
  shareText,
} from '../../lib/share';
import { PARTICIPANT_STATUS_LABELS, PARTICIPANT_STATUS_TONES, type ParticipantStatus } from '../../lib/statuses';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { InlineSelect, SearchInput, TextAreaField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader, ProgressBar } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { CategoryIcon } from '../../components/icons/CategoryIcon';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../hooks/queries';

type LinkFilter = 'all' | 'with_link' | 'without_link' | 'not_on_device';

export function LinksPage() {
  const { event, bundle, readOnly, refetchBundle } = useEventContext();
  const live = useBundleQuery(event.id, true);
  const toast = useToast();
  const client = useQueryClient();
  const [links, setLinks] = useState<StoredLinks>(() => linkStore.getLinks(event.id));
  const [shared, setShared] = useState<Record<string, string>>(() => linkStore.getShared(event.id));
  const [generating, setGenerating] = useState(false);
  const [regenerating, setRegenerating] = useState<ParticipantView | null>(null);
  const [regenBusy, setRegenBusy] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ParticipantStatus>('all');
  const [linkFilter, setLinkFilter] = useState<LinkFilter>('all');

  // Keep local tokens aligned with the active links on the server.
  useEffect(() => {
    setLinks(linkStore.reconcile(event.id, bundle.links));
  }, [event.id, bundle.links]);

  const views = useMemo(() => participantViews(bundle), [bundle]);
  const eligible = views.filter((v) => v.status !== 'pending_approval' && v.status !== 'awaiting_draw');
  const missingLinks = eligible.filter((v) => !v.linkCreatedAt);
  const revealed = eligible.filter((v) => v.status === 'revealed').length;

  const filtered = useMemo(() => {
    const q = normalizeSearch(search);
    return views.filter((v) => {
      if (q && !normalizeSearch(`${v.participant.full_name} ${v.participant.nickname ?? ''}`).includes(q)) return false;
      if (categoryFilter !== 'all' && !v.categories.some((c) => c.id === categoryFilter)) return false;
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (linkFilter === 'with_link' && !v.linkCreatedAt) return false;
      if (linkFilter === 'without_link' && v.linkCreatedAt) return false;
      if (linkFilter === 'not_on_device' && (!v.linkCreatedAt || links[v.participant.id])) return false;
      return true;
    });
  }, [views, search, categoryFilter, statusFilter, linkFilter, links]);

  const messageFor = (v: ParticipantView, token: string) =>
    renderTemplate(event.share_message_template, {
      nome: displayName(v.participant),
      evento: event.name,
      categorias: joinNames(v.categories.filter((c) => c.drawn_at).map((c) => c.name)),
      link: buildRevealUrl(token),
    });

  const markShared = (participantId: string) => {
    linkStore.markShared(event.id, participantId);
    setShared(linkStore.getShared(event.id));
  };

  async function generateAll() {
    setGenerating(true);
    try {
      const created = await generateAccessLinks(event.id);
      linkStore.saveTokens(event.id, Object.fromEntries(created.map((l) => [l.participant_id, l.token])));
      setLinks(linkStore.getLinks(event.id));
      await refetchBundle();
      toast.success(created.length === 0 ? 'Todos já tinham link.' : `${created.length} link(s) gerado(s)! Agora é só enviar.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  }

  async function confirmRegenerate() {
    if (!regenerating) return;
    setRegenBusy(true);
    try {
      const token = await regenerateAccessLink(regenerating.participant.id);
      linkStore.saveTokens(event.id, { [regenerating.participant.id]: token });
      setLinks(linkStore.getLinks(event.id));
      await refetchBundle();
      toast.success(`Novo link criado para ${displayName(regenerating.participant)}. O anterior não funciona mais.`);
      setRegenerating(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRegenBusy(false);
    }
  }

  async function onWhatsApp(v: ParticipantView, token: string) {
    const message = messageFor(v, token);
    if (v.participant.whatsapp_phone) {
      window.open(buildWhatsAppUrl(message, v.participant.whatsapp_phone), '_blank', 'noopener,noreferrer');
      markShared(v.participant.id);
      return;
    }
    const outcome = await shareText(message, event.name);
    if (outcome === 'shared') markShared(v.participant.id);
    if (outcome === 'copied') {
      markShared(v.participant.id);
      toast.info('Sem WhatsApp cadastrado: a mensagem foi copiada. Cole na conversa da pessoa.');
    }
    if (outcome === 'failed') toast.error('Não foi possível compartilhar. Use “Copiar mensagem”.');
  }

  async function onCopy(text: string, what: string) {
    if (await copyToClipboard(text)) toast.success(`${what} copiado!`);
    else toast.error('Não foi possível copiar automaticamente.');
  }

  const hasDraw = bundle.categories.some((c) => c.drawn_at);

  if (!hasDraw) {
    return (
      <EmptyState
        icon={<Link2 className="size-8" aria-hidden />}
        title="Os links aparecem depois do sorteio"
        description="Realize o sorteio de pelo menos uma brincadeira para gerar os links exclusivos."
        action={
          <Link to="../draw" className={buttonClasses('primary')}>
            Ir para o sorteio
          </Link>
        }
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Links e revelações"
        description="Cada pessoa recebe um link único que mostra todos os resultados dela neste evento."
        actions={
          <>
            <Button variant="secondary" icon={<MessageSquareText className="size-4" aria-hidden />} onClick={() => setEditingTemplate(true)} disabled={readOnly}>
              Mensagem
            </Button>
            <Button
              variant="secondary"
              icon={<RefreshCw className={`size-4 ${live.isFetching ? 'animate-spin' : ''}`} aria-hidden />}
              onClick={() => void live.refetch()}
            >
              Atualizar
            </Button>
          </>
        }
      />

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 className="font-extrabold">Revelações</h2>
            <span className="text-sm font-bold text-ink-soft">
              {revealed} de {eligible.length}
            </span>
          </div>
          <ProgressBar value={eligible.length ? (revealed / eligible.length) * 100 : 0} label="Percentual de revelações" />
          <p className="mt-2 text-xs text-ink-muted">
            Atualiza sozinho a cada 20 segundos enquanto esta tela está aberta. Abrir o link não conta — só o toque em
            “Revelar meu sorteio”.
          </p>
        </Card>
        <Card className="flex flex-col justify-center gap-2">
          {missingLinks.length > 0 ? (
            <>
              <p className="text-sm text-ink-soft">{missingLinks.length} pessoa(s) ainda sem link.</p>
              <Button variant="success" icon={<Sparkles className="size-5" aria-hidden />} loading={generating} onClick={() => void generateAll()} disabled={readOnly}>
                Gerar {missingLinks.length} link(s)
              </Button>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm font-bold text-leaf-700">
              <Link2 className="size-4" aria-hidden /> Todos os participantes sorteados têm link.
            </p>
          )}
        </Card>
      </div>

      <Alert tone="sky" icon={<Smartphone className="size-5" aria-hidden />}>
        Por segurança, o servidor guarda apenas uma “impressão digital” de cada link. Os links ficam salvos{' '}
        <strong>somente neste aparelho</strong>. Em outro aparelho, use “Gerar novo link” — o resultado da pessoa não
        muda. O app não sabe se a mensagem foi entregue ou lida, apenas que você iniciou o envio.
      </Alert>

      <div className="my-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <SearchInput placeholder="Buscar por nome…" aria-label="Buscar participante" value={search} onChange={(e) => setSearch(e.target.value)} />
        <InlineSelect aria-label="Filtrar por brincadeira" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="all">Todas as brincadeiras</option>
          {bundle.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </InlineSelect>
        <InlineSelect aria-label="Filtrar por revelação" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | ParticipantStatus)}>
          <option value="all">Todas as situações</option>
          {(Object.keys(PARTICIPANT_STATUS_LABELS) as ParticipantStatus[]).map((s) => (
            <option key={s} value={s}>
              {PARTICIPANT_STATUS_LABELS[s]}
            </option>
          ))}
        </InlineSelect>
        <InlineSelect aria-label="Filtrar por link" value={linkFilter} onChange={(e) => setLinkFilter(e.target.value as LinkFilter)}>
          <option value="all">Todos os links</option>
          <option value="with_link">Com link gerado</option>
          <option value="without_link">Sem link</option>
          <option value="not_on_device">Link fora deste aparelho</option>
        </InlineSelect>
      </div>

      <ul className="space-y-2">
        {filtered.map((v) => {
          const stored = links[v.participant.id];
          const token = v.linkCreatedAt && stored ? stored.token : null;
          const sharedAt = shared[v.participant.id];
          return (
            <li key={v.participant.id}>
              <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-extrabold">{v.participant.full_name}</p>
                    <Badge tone={PARTICIPANT_STATUS_TONES[v.status]} icon={v.status === 'revealed' ? <Eye className="size-3" aria-hidden /> : undefined}>
                      {PARTICIPANT_STATUS_LABELS[v.status]}
                    </Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-soft">
                    <span className="inline-flex flex-wrap gap-1">
                      {v.categories.map((c) => (
                        <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-cream-100 px-2 py-0.5">
                          <CategoryIcon icon={c.icon} className="size-3.5" />
                          {c.name}
                        </span>
                      ))}
                    </span>
                    {v.participant.first_revealed_at && (
                      <span>
                        1ª revelação: <strong className="text-ink">{formatDateTime(v.participant.first_revealed_at, event.timezone)}</strong>
                        {v.participant.reveal_count > 1 && ` · ${v.participant.reveal_count} acessos`}
                      </span>
                    )}
                    {sharedAt && <span>Envio iniciado em {formatDateTime(sharedAt, event.timezone)}</span>}
                    {v.linkCreatedAt && !token && (
                      <span className="inline-flex items-center gap-1 font-bold text-gold-800">
                        <KeyRound className="size-3.5" aria-hidden /> Link gerado, mas não está salvo neste aparelho
                      </span>
                    )}
                  </div>
                </div>
                {!readOnly && v.status !== 'pending_approval' && v.status !== 'awaiting_draw' && (
                  <div className="flex flex-wrap gap-2">
                    {token ? (
                      <>
                        <Button variant="whatsapp" size="sm" icon={<Share2 className="size-4" aria-hidden />} onClick={() => void onWhatsApp(v, token)}>
                          Compartilhar pelo WhatsApp
                        </Button>
                        <Button variant="secondary" size="sm" icon={<Copy className="size-4" aria-hidden />} onClick={() => void onCopy(buildRevealUrl(token), 'Link')}>
                          Copiar link
                        </Button>
                        <Button variant="secondary" size="sm" icon={<MessageSquareText className="size-4" aria-hidden />} onClick={() => void onCopy(messageFor(v, token), 'Mensagem')}>
                          Copiar mensagem
                        </Button>
                      </>
                    ) : !v.linkCreatedAt ? (
                      <Button variant="success" size="sm" icon={<Sparkles className="size-4" aria-hidden />} loading={generating} onClick={() => void generateAll()}>
                        Gerar link
                      </Button>
                    ) : null}
                    {v.linkCreatedAt && (
                      <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" aria-hidden />} onClick={() => setRegenerating(v)}>
                        Gerar novo link
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            </li>
          );
        })}
        {filtered.length === 0 && <p className="py-8 text-center text-ink-soft">Ninguém corresponde aos filtros.</p>}
      </ul>

      <ConfirmDialog
        open={Boolean(regenerating)}
        onClose={() => setRegenerating(null)}
        onConfirm={() => void confirmRegenerate()}
        title="Gerar um novo link?"
        confirmLabel="Gerar novo link"
        loading={regenBusy}
      >
        <p>
          O link atual de <strong className="text-ink">{regenerating ? displayName(regenerating.participant) : ''}</strong>{' '}
          vai <strong className="text-ink">parar de funcionar imediatamente</strong>. Se você já enviou o link antigo,
          precisará enviar o novo.
        </p>
        <p>O resultado do sorteio e o histórico de revelação continuam os mesmos.</p>
      </ConfirmDialog>

      {editingTemplate && (
        <TemplateDialog
          initial={event.share_message_template ?? DEFAULT_SHARE_TEMPLATE}
          onClose={() => setEditingTemplate(false)}
          onSave={async (template) => {
            const saved = await updateEvent(event.id, {
              share_message_template: template.trim() === DEFAULT_SHARE_TEMPLATE ? null : template.trim() || null,
            });
            client.setQueryData(queryKeys.event(event.id), saved);
            toast.success('Mensagem salva!');
            setEditingTemplate(false);
          }}
        />
      )}
    </>
  );
}

function TemplateDialog({
  initial,
  onClose,
  onSave,
}: {
  initial: string;
  onClose: () => void;
  onSave: (template: string) => Promise<void>;
}) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = renderTemplate(text, {
    nome: 'Maria',
    evento: 'Natal da Família',
    categorias: 'Amigo Doce e Amigo Havaiana',
    link: 'https://…/#/reveal/xxxxxxxx',
  });

  return (
    <Dialog
      open
      onClose={onClose}
      busy={saving}
      size="lg"
      title="Mensagem do WhatsApp"
      description="Use {nome}, {evento}, {categorias} e {link}. Nunca inclua o resultado do sorteio."
      footer={
        <>
          <Button variant="ghost" onClick={() => setText(DEFAULT_SHARE_TEMPLATE)} disabled={saving}>
            Restaurar padrão
          </Button>
          <Button
            loading={saving}
            onClick={async () => {
              setSaving(true);
              setError(null);
              try {
                await onSave(text);
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setSaving(false);
              }
            }}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="berry">{error}</Alert>}
        <TextAreaField label="Modelo" rows={8} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
        <div>
          <p className="mb-1 text-sm font-bold">Prévia</p>
          <div className="whitespace-pre-wrap rounded-2xl bg-[#e7f7dc] p-4 text-sm text-ink shadow-soft">{preview}</div>
        </div>
      </div>
    </Dialog>
  );
}
