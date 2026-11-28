import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { CircleAlert, ListPlus, Lock, Pencil, Phone, Trash2, UserCheck, UserPlus, Users } from 'lucide-react';
import { useEventContext } from './EventLayout';
import {
  bulkCreateParticipants,
  createParticipant,
  deleteParticipant,
  setParticipantStatus,
  updateParticipant,
  type ParticipantInput,
} from '../../lib/api';
import type { CategoryRow, CustomFieldRow, ParticipantRow } from '../../lib/database.types';
import { categoryIdsOf, isDrawn, missingRequiredFields, normalizeSearch } from '../../lib/derive';
import { formatPhone, normalizeWhatsAppPhone } from '../../lib/phone';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Checkbox, InlineSelect, SearchInput, SelectField, TextAreaField, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { CategoryIcon } from '../../components/icons/CategoryIcon';

type StatusFilter = 'all' | 'approved' | 'pending' | 'missing';

export function ParticipantsPage() {
  const { event, bundle, readOnly, refetchBundle } = useEventContext();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const statusFilter = (params.get('status') as StatusFilter | null) ?? 'all';
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [editing, setEditing] = useState<ParticipantRow | null>(null);
  const [deleting, setDeleting] = useState<ParticipantRow | null>(null);
  const [busy, setBusy] = useState(false);

  const drawnCategoryIds = useMemo(() => new Set(bundle.categories.filter(isDrawn).map((c) => c.id)), [bundle]);

  const rows = useMemo(() => {
    const q = normalizeSearch(search);
    return bundle.participants
      .map((p) => ({
        p,
        categoryIds: categoryIdsOf(bundle, p.id),
        missing: missingRequiredFields(bundle, p.id),
      }))
      .filter(({ p, categoryIds, missing }) => {
        if (q && !normalizeSearch(`${p.full_name} ${p.nickname ?? ''}`).includes(q)) return false;
        if (categoryFilter === 'none' && categoryIds.length > 0) return false;
        if (categoryFilter !== 'all' && categoryFilter !== 'none' && !categoryIds.includes(categoryFilter)) return false;
        if (statusFilter === 'approved' && p.registration_status !== 'approved') return false;
        if (statusFilter === 'pending' && p.registration_status !== 'pending') return false;
        if (statusFilter === 'missing' && missing.length === 0) return false;
        return true;
      });
  }, [bundle, search, categoryFilter, statusFilter]);

  const pendingCount = bundle.participants.filter((p) => p.registration_status === 'pending').length;

  async function approve(p: ParticipantRow) {
    try {
      await setParticipantStatus(p.id, 'approved');
      await refetchBundle();
      toast.success(`${p.full_name} foi aprovado(a).`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteParticipant(deleting.id);
      await refetchBundle();
      toast.success('Participante removido.');
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const setStatusFilter = (value: StatusFilter) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('status');
    else next.set('status', value);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Participantes"
        description="Não pedimos e-mail. O WhatsApp é opcional e serve apenas para facilitar o envio do link."
        actions={
          !readOnly && (
            <>
              <Button variant="secondary" icon={<ListPlus className="size-5" aria-hidden />} onClick={() => setBulk(true)}>
                Adicionar vários
              </Button>
              <Button icon={<UserPlus className="size-5" aria-hidden />} onClick={() => setAdding(true)}>
                Adicionar pessoa
              </Button>
            </>
          )
        }
      />

      {pendingCount > 0 && statusFilter !== 'pending' && (
        <div className="mb-4">
          <Alert tone="gold" icon={<UserCheck className="size-5" aria-hidden />}>
            {pendingCount} inscrição(ões) aguardando aprovação. Pessoas pendentes não entram no sorteio.{' '}
            <button type="button" className="font-extrabold underline" onClick={() => setStatusFilter('pending')}>
              Ver pendentes
            </button>
          </Alert>
        </div>
      )}

      {bundle.participants.length === 0 ? (
        <EmptyState
          icon={<Users className="size-8" aria-hidden />}
          title="Ninguém por aqui ainda"
          description="Adicione as pessoas da família uma a uma, cole uma lista de nomes ou abra a autoinscrição em Configurações."
          action={
            !readOnly && (
              <Button icon={<UserPlus className="size-5" aria-hidden />} onClick={() => setAdding(true)}>
                Adicionar pessoa
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_200px_200px]">
            <SearchInput
              placeholder="Buscar por nome…"
              aria-label="Buscar participante por nome"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <InlineSelect aria-label="Filtrar por brincadeira" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="all">Todas as brincadeiras</option>
              {bundle.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="none">Sem brincadeira</option>
            </InlineSelect>
            <InlineSelect aria-label="Filtrar por situação" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
              <option value="all">Todas as situações</option>
              <option value="approved">Aprovados</option>
              <option value="pending">Inscrições pendentes</option>
              <option value="missing">Com informação faltando</option>
            </InlineSelect>
          </div>

          <p className="mb-2 text-sm text-ink-soft" aria-live="polite">
            {rows.length} de {bundle.participants.length} participante(s)
          </p>

          <ul className="space-y-2">
            {rows.map(({ p, categoryIds, missing }) => {
              const locked = categoryIds.some((id) => drawnCategoryIds.has(id));
              return (
                <li key={p.id}>
                  <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-extrabold">{p.full_name}</p>
                        {p.nickname && <span className="text-sm text-ink-soft">({p.nickname})</span>}
                        {p.registration_status === 'pending' && <Badge tone="berry">Inscrição pendente</Badge>}
                        {p.registration_source === 'self' && p.registration_status === 'approved' && <Badge tone="muted">Autoinscrição</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
                        {categoryIds.length === 0 ? (
                          <span className="text-berry-700">Sem brincadeira</span>
                        ) : (
                          bundle.categories
                            .filter((c) => categoryIds.includes(c.id))
                            .map((c) => (
                              <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-cream-100 px-2 py-0.5">
                                <CategoryIcon icon={c.icon} className="size-3.5" /> {c.name}
                              </span>
                            ))
                        )}
                        {p.whatsapp_phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="size-3.5" aria-hidden /> {formatPhone(p.whatsapp_phone)}
                          </span>
                        )}
                      </div>
                      {missing.length > 0 && (
                        <p className="mt-1 inline-flex items-center gap-1 text-sm font-bold text-gold-800">
                          <CircleAlert className="size-4" aria-hidden />
                          Falta: {missing.map((f) => f.label).join(', ')}
                        </p>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="flex flex-wrap gap-2">
                        {p.registration_status === 'pending' && (
                          <Button variant="success" size="sm" icon={<UserCheck className="size-4" aria-hidden />} onClick={() => void approve(p)}>
                            Aprovar
                          </Button>
                        )}
                        <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(p)}>
                          Editar
                        </Button>
                        {locked ? (
                          <span className="inline-flex items-center gap-1 self-center text-xs text-ink-soft" title="Participa de um sorteio já realizado">
                            <Lock className="size-3.5" aria-hidden /> Sorteado
                          </span>
                        ) : (
                          <Button variant="danger" size="sm" onClick={() => setDeleting(p)} aria-label={`Remover ${p.full_name}`}>
                            <Trash2 className="size-4" aria-hidden />
                          </Button>
                        )}
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {adding && (
        <ParticipantEditor
          title="Adicionar pessoa"
          categories={bundle.categories}
          fields={bundle.fields}
          drawnCategoryIds={drawnCategoryIds}
          onClose={() => setAdding(false)}
          onSave={async (input) => {
            await createParticipant(event.id, input, bundle.fields);
            await refetchBundle();
            toast.success(`${input.full_name} foi adicionado(a)!`);
            setAdding(false);
          }}
        />
      )}

      {editing && (
        <ParticipantEditor
          title={`Editar ${editing.full_name}`}
          participant={editing}
          initialCategoryIds={categoryIdsOf(bundle, editing.id)}
          initialValues={Object.fromEntries(
            bundle.values.filter((v) => v.participant_id === editing.id).map((v) => [v.field_id, v.value]),
          )}
          categories={bundle.categories}
          fields={bundle.fields}
          drawnCategoryIds={drawnCategoryIds}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            await updateParticipant(editing, input, bundle);
            await refetchBundle();
            toast.success('Dados atualizados!');
            setEditing(null);
          }}
        />
      )}

      {bulk && (
        <BulkAddDialog
          categories={bundle.categories.filter((c) => !isDrawn(c))}
          onClose={() => setBulk(false)}
          onSave={async (names, categoryIds) => {
            const count = await bulkCreateParticipants(event.id, names, categoryIds);
            await refetchBundle();
            toast.success(`${count} pessoa(s) adicionada(s)!`);
            setBulk(false);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title="Remover participante?"
        confirmLabel="Remover"
        confirmVariant="danger"
        loading={busy}
      >
        <p>
          <strong className="text-ink">{deleting?.full_name}</strong> e todas as preferências cadastradas serão
          removidas deste evento.
        </p>
      </ConfirmDialog>
    </>
  );
}

// ---------------------------------------------------------------------------

interface EditorProps {
  title: string;
  participant?: ParticipantRow;
  initialCategoryIds?: string[];
  initialValues?: Record<string, string>;
  categories: CategoryRow[];
  fields: CustomFieldRow[];
  drawnCategoryIds: Set<string>;
  onClose: () => void;
  onSave: (input: ParticipantInput) => Promise<void>;
}

function ParticipantEditor({
  title,
  participant,
  initialCategoryIds = [],
  initialValues = {},
  categories,
  fields,
  drawnCategoryIds,
  onClose,
  onSave,
}: EditorProps) {
  const [fullName, setFullName] = useState(participant?.full_name ?? '');
  const [nickname, setNickname] = useState(participant?.nickname ?? '');
  const [phone, setPhone] = useState(participant?.whatsapp_phone ? formatPhone(participant.whatsapp_phone) : '');
  const [categoryIds, setCategoryIds] = useState<string[]>(
    participant ? initialCategoryIds : categories.filter((c) => !drawnCategoryIds.has(c.id)).map((c) => c.id),
  );
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggleCategory = (id: string, on: boolean) =>
    setCategoryIds((list) => (on ? [...list, id] : list.filter((x) => x !== id)));

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = 'Informe o nome completo.';
    const phoneResult = normalizeWhatsAppPhone(phone);
    if (!phoneResult.ok) nextErrors.phone = 'Número inválido. Use DDD + número, ex.: (85) 99999-1234.';
    for (const f of fields) {
      if (!categoryIds.includes(f.category_id)) continue;
      const v = (values[f.id] ?? '').trim();
      if (f.field_type === 'number' && v && !/^-?\d{1,9}([.,]\d{1,2})?$/.test(v)) nextErrors[f.id] = 'Informe apenas números.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !phoneResult.ok) return;

    setSaving(true);
    try {
      await onSave({
        full_name: fullName.trim().replace(/\s+/g, ' '),
        nickname: nickname.trim() || null,
        whatsapp_phone: phoneResult.value,
        categoryIds,
        values,
      });
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} loading={saving}>
            Salvar
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        {formError && <Alert tone="berry">{formError}</Alert>}
        <TextField label="Nome completo" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} required error={errors.fullName} autoComplete="off" />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Apelido (opcional)" hint="Como a pessoa é chamada na família." value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={60} autoComplete="off" />
          <TextField
            label="WhatsApp (opcional)"
            type="tel"
            inputMode="tel"
            placeholder="(85) 99999-1234"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={errors.phone}
            autoComplete="off"
          />
        </div>

        {categories.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-bold">Participa de</legend>
            {categories.map((c) => {
              const drawn = drawnCategoryIds.has(c.id);
              return (
                <Checkbox
                  key={c.id}
                  label={
                    <span className="inline-flex items-center gap-2">
                      <CategoryIcon icon={c.icon} className="size-4" /> {c.name}
                    </span>
                  }
                  description={
                    drawn
                      ? categoryIds.includes(c.id)
                        ? 'Sorteio já realizado.'
                        : 'Já sorteada — para incluir esta pessoa, use “Incluir pessoa” na aba Sorteio.'
                      : undefined
                  }
                  checked={categoryIds.includes(c.id)}
                  disabled={drawn}
                  onChange={(on) => toggleCategory(c.id, on)}
                />
              );
            })}
          </fieldset>
        )}

        {categories
          .filter((c) => categoryIds.includes(c.id))
          .map((c) => {
            const catFields = fields.filter((f) => f.category_id === c.id);
            if (catFields.length === 0) return null;
            return (
              <fieldset key={c.id} className="space-y-3 rounded-2xl bg-cream-50 p-4 ring-1 ring-cream-300">
                <legend className="flex items-center gap-2 px-1 text-sm font-extrabold">
                  <CategoryIcon icon={c.icon} className="size-4" /> Preferências — {c.name}
                </legend>
                {catFields.map((f) => (
                  <DynamicField key={f.id} field={f} value={values[f.id] ?? ''} error={errors[f.id]} onChange={(v) => setValues((s) => ({ ...s, [f.id]: v }))} />
                ))}
              </fieldset>
            );
          })}
        <p className="text-xs text-ink-muted">Campos marcados com * são obrigatórios para o sorteio, mas podem ser preenchidos depois.</p>
      </form>
    </Dialog>
  );
}

export function DynamicField({
  field,
  value,
  error,
  onChange,
}: {
  field: { id: string; label: string; help_text: string | null; field_type: string; options: string[]; is_required: boolean };
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  const common = { label: field.label, required: field.is_required, hint: field.help_text ?? undefined, error: error ?? null };
  if (field.field_type === 'long_text')
    return <TextAreaField {...common} value={value} onChange={(e) => onChange(e.target.value)} maxLength={1000} rows={3} />;
  if (field.field_type === 'select')
    return (
      <SelectField {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Selecione…</option>
        {field.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </SelectField>
    );
  if (field.field_type === 'number')
    return <TextField {...common} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} maxLength={12} />;
  return <TextField {...common} value={value} onChange={(e) => onChange(e.target.value)} maxLength={200} />;
}

function BulkAddDialog({
  categories,
  onClose,
  onSave,
}: {
  categories: CategoryRow[];
  onClose: () => void;
  onSave: (names: string[], categoryIds: string[]) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>(categories.map((c) => c.id));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const names = Array.from(
    new Set(
      text
        .split(/\r?\n/)
        .map((n) => n.trim().replace(/\s+/g, ' '))
        .filter((n) => n.length >= 2),
    ),
  );

  async function submit() {
    setError(null);
    if (names.length === 0) return setError('Digite pelo menos um nome (um por linha).');
    if (names.length > 200) return setError('Adicione no máximo 200 nomes por vez.');
    setSaving(true);
    try {
      await onSave(names, categoryIds);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Adicionar várias pessoas"
      description="Cole ou digite um nome por linha. Depois você pode completar apelido, WhatsApp e preferências."
      busy={saving}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} loading={saving} disabled={names.length === 0}>
            Adicionar {names.length > 0 ? names.length : ''}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="berry">{error}</Alert>}
        <TextAreaField label="Nomes" rows={8} placeholder={'Ana Souza\nBruno Lima\nCarla Mendes'} value={text} onChange={(e) => setText(e.target.value)} />
        {categories.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-bold">Incluir em</legend>
            {categories.map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                checked={categoryIds.includes(c.id)}
                onChange={(on) => setCategoryIds((l) => (on ? [...l, c.id] : l.filter((x) => x !== c.id)))}
              />
            ))}
          </fieldset>
        )}
      </div>
    </Dialog>
  );
}
