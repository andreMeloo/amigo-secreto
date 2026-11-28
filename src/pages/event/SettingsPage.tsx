import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Copy, Link2, Pencil, Share2, Trash2, UserPlus, XCircle } from 'lucide-react';
import { useEventContext } from './EventLayout';
import {
  archiveEvent,
  createRegistrationLink,
  deleteEvent,
  getRegistrationLinkStatus,
  revokeRegistrationLink,
  unarchiveEvent,
  updateEvent,
} from '../../lib/api';
import { formatDateTime } from '../../lib/datetime';
import { errorMessage } from '../../lib/errors';
import { linkStore } from '../../lib/linkStore';
import { buildRegistrationUrl, copyToClipboard, DEFAULT_REGISTRATION_TEMPLATE, shareText } from '../../lib/share';
import { queryKeys } from '../../hooks/queries';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { TextField } from '../../components/ui/form';
import { Alert, Card, PageHeader } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';

export function SettingsPage() {
  const { event, readOnly } = useEventContext();
  const toast = useToast();
  const client = useQueryClient();
  const navigate = useNavigate();
  const registration = useQuery({
    queryKey: queryKeys.registration(event.id),
    queryFn: () => getRegistrationLinkStatus(event.id),
  });
  const [regToken, setRegToken] = useState<string | null>(() => linkStore.getRegistrationToken(event.id));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [deleteName, setDeleteName] = useState('');

  const refreshEvent = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.event(event.id) }),
      client.invalidateQueries({ queryKey: queryKeys.events }),
    ]);
  };

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const regOpen = event.status === 'registration_open';
  const regExists = registration.data?.exists ?? false;
  const regUrl = regExists && regToken ? buildRegistrationUrl(regToken) : null;

  return (
    <>
      <PageHeader title="Configurações" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="size-5 text-berry-600" aria-hidden />
            <h2 className="text-lg font-extrabold">Autoinscrição</h2>
          </div>
          <p className="text-sm text-ink-soft">
            Gere um link para o grupo da família. Cada pessoa informa o próprio nome, escolhe as brincadeiras e conta
            suas preferências. A página não mostra quem já se inscreveu. Você aprova cada inscrição antes do sorteio.
          </p>

          <div className="rounded-2xl bg-cream-50 p-4 ring-1 ring-cream-300">
            <p className="text-sm font-bold">
              Situação:{' '}
              <span className={regOpen ? 'text-leaf-700' : 'text-ink-soft'}>
                {regOpen ? 'Inscrições abertas' : 'Inscrições fechadas'}
              </span>
            </p>
            {!readOnly && (
              <Button
                className="mt-3"
                size="sm"
                variant={regOpen ? 'secondary' : 'success'}
                loading={busy === 'toggle'}
                disabled={event.status === 'draw_completed'}
                onClick={() =>
                  void run('toggle', async () => {
                    const saved = await updateEvent(event.id, { status: regOpen ? 'registration_closed' : 'registration_open' });
                    client.setQueryData(queryKeys.event(event.id), saved);
                    await client.invalidateQueries({ queryKey: queryKeys.events });
                    toast.success(regOpen ? 'Inscrições fechadas.' : 'Inscrições abertas!');
                  })
                }
              >
                {regOpen ? 'Fechar inscrições' : 'Abrir inscrições'}
              </Button>
            )}
            {event.status === 'draw_completed' && (
              <p className="mt-2 text-xs text-ink-muted">Todas as brincadeiras já foram sorteadas.</p>
            )}
          </div>

          {regExists ? (
            <div className="space-y-2">
              <p className="text-sm text-ink-soft">
                Link criado em {formatDateTime(registration.data?.created_at, event.timezone)}.
              </p>
              {regUrl ? (
                <>
                  <code className="block break-all rounded-xl bg-cream-100 p-3 text-xs">{regUrl}</code>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={<Copy className="size-4" aria-hidden />} onClick={async () => toast[(await copyToClipboard(regUrl)) ? 'success' : 'error']('Link copiado!')}>
                      Copiar link
                    </Button>
                    <Button
                      size="sm"
                      variant="whatsapp"
                      icon={<Share2 className="size-4" aria-hidden />}
                      onClick={async () => {
                        const text = DEFAULT_REGISTRATION_TEMPLATE.replace('{evento}', event.name).replace('{link}', regUrl);
                        const outcome = await shareText(text, event.name);
                        if (outcome === 'copied') toast.info('Mensagem copiada. Cole no grupo da família.');
                      }}
                    >
                      Compartilhar
                    </Button>
                  </div>
                </>
              ) : (
                <Alert tone="gold">O link foi criado em outro aparelho. Gere um novo para copiá-lo aqui.</Alert>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-soft">Nenhum link de inscrição ativo.</p>
          )}

          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                icon={<Link2 className="size-4" aria-hidden />}
                loading={busy === 'reg'}
                onClick={() =>
                  void run('reg', async () => {
                    const token = await createRegistrationLink(event.id);
                    linkStore.saveRegistrationToken(event.id, token);
                    setRegToken(token);
                    await registration.refetch();
                    toast.success(regExists ? 'Novo link criado. O anterior parou de funcionar.' : 'Link de inscrição criado!');
                  })
                }
              >
                {regExists ? 'Gerar novo link' : 'Criar link de inscrição'}
              </Button>
              {regExists && (
                <Button size="sm" variant="danger" icon={<XCircle className="size-4" aria-hidden />} onClick={() => setConfirmRevoke(true)}>
                  Desativar link
                </Button>
              )}
            </div>
          )}
          {!regOpen && regExists && (
            <p className="text-xs text-ink-muted">O link só aceita inscrições enquanto as inscrições estiverem abertas.</p>
          )}
        </Card>

        <div className="space-y-6">
          <Card className="space-y-3">
            <h2 className="text-lg font-extrabold">Dados do evento</h2>
            <p className="text-sm text-ink-soft">Nome, data, local, instruções gerais e fuso horário.</p>
            {readOnly ? (
              <p className="text-sm text-ink-soft">Desarquive o evento para editar.</p>
            ) : (
              <Link to="../edit" className={buttonClasses('secondary', 'sm')}>
                <Pencil className="size-4" aria-hidden /> Editar evento
              </Link>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="text-lg font-extrabold">{readOnly ? 'Evento arquivado' : 'Arquivar evento'}</h2>
            <p className="text-sm text-ink-soft">
              {readOnly
                ? 'O evento está disponível só para consulta. Desarquivar permite fazer alterações novamente.'
                : 'Use depois da confraternização. O evento fica guardado para consulta e protegido contra mudanças acidentais. Os links continuam funcionando.'}
            </p>
            {readOnly ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<ArchiveRestore className="size-4" aria-hidden />}
                loading={busy === 'unarchive'}
                onClick={() =>
                  void run('unarchive', async () => {
                    await unarchiveEvent(event.id);
                    await refreshEvent();
                    toast.success('Evento desarquivado.');
                  })
                }
              >
                Desarquivar
              </Button>
            ) : (
              <Button size="sm" variant="secondary" icon={<Archive className="size-4" aria-hidden />} onClick={() => setConfirmArchive(true)}>
                Arquivar evento
              </Button>
            )}
          </Card>

          <Card className="space-y-3 ring-berry-100">
            <h2 className="text-lg font-extrabold text-berry-700">Excluir evento e dados pessoais</h2>
            <p className="text-sm text-ink-soft">
              Apaga definitivamente o evento, participantes, telefones, preferências, sorteios e links. Não há como
              recuperar.
            </p>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setConfirmDelete(true)}>
              Excluir evento
            </Button>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRevoke}
        onClose={() => setConfirmRevoke(false)}
        title="Desativar link de inscrição?"
        confirmLabel="Desativar"
        confirmVariant="danger"
        loading={busy === 'revoke'}
        onConfirm={() =>
          void run('revoke', async () => {
            await revokeRegistrationLink(event.id);
            linkStore.saveRegistrationToken(event.id, null);
            setRegToken(null);
            await registration.refetch();
            setConfirmRevoke(false);
            toast.success('Link de inscrição desativado.');
          })
        }
      >
        <p>Quem abrir o link verá uma mensagem de link inválido. As inscrições já feitas continuam.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title="Arquivar evento?"
        confirmLabel="Arquivar"
        loading={busy === 'archive'}
        onConfirm={() =>
          void run('archive', async () => {
            await archiveEvent(event.id);
            await refreshEvent();
            setConfirmArchive(false);
            toast.success('Evento arquivado.');
          })
        }
      >
        <p>O evento ficará somente para consulta. O link de autoinscrição será desativado. Você pode desarquivar depois.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => {
          setConfirmDelete(false);
          setDeleteName('');
        }}
        title="Excluir definitivamente?"
        confirmLabel="Excluir para sempre"
        confirmVariant="danger"
        loading={busy === 'delete'}
        confirmDisabled={deleteName.trim().toLowerCase() !== event.name.trim().toLowerCase()}
        onConfirm={() =>
          void run('delete', async () => {
            await deleteEvent(event.id, deleteName);
            linkStore.forgetEvent(event.id);
            client.removeQueries({ queryKey: queryKeys.event(event.id) });
            await client.invalidateQueries({ queryKey: queryKeys.events });
            toast.success('Evento e dados pessoais excluídos.');
            navigate('/events', { replace: true });
          })
        }
      >
        <p>
          Todos os dados de <strong className="text-ink">{event.name}</strong> serão apagados, inclusive os links já
          enviados.
        </p>
        <TextField label="Digite o nome do evento para confirmar" value={deleteName} onChange={(e) => setDeleteName(e.target.value)} autoComplete="off" />
      </ConfirmDialog>
    </>
  );
}
