import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEventContext } from './EventLayout';
import { createCategory, deleteCategory, updateCategory } from '../../lib/api';
import type { CategoryRow, FieldType } from '../../lib/database.types';
import { CATEGORY_PRESETS, FIELD_TYPE_LABELS, ICON_CHOICES, type CategoryPresetDefinition, type FieldDraft } from '../../lib/presets';
import { categoryState, membersOf } from '../../lib/derive';
import { CATEGORY_STATE_LABELS } from '../../lib/statuses';
import { formatValueRange, parseMoney } from '../../lib/money';
import { errorMessage } from '../../lib/errors';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '../../components/ui/form';
import { Alert, Badge, Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/Toast';
import { CategoryBadgeIcon, CategoryIcon } from '../../components/icons/CategoryIcon';

export function CategoriesPage() {
  const { event, bundle, readOnly, refetchBundle } = useEventContext();
  const toast = useToast();
  const [creating, setCreating] = useState<CategoryPresetDefinition | null>(null);
  const [choosingPreset, setChoosingPreset] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteCategory(deleting.id);
      await refetchBundle();
      toast.success('Brincadeira removida.');
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Brincadeiras"
        description="Cada brincadeira tem seu próprio sorteio. Uma pessoa pode participar de uma, de várias ou de todas."
        actions={
          !readOnly && (
            <Button icon={<Plus className="size-5" aria-hidden />} onClick={() => setChoosingPreset(true)}>
              Nova brincadeira
            </Button>
          )
        }
      />

      {bundle.categories.length === 0 ? (
        <EmptyState
          icon={<CategoryIcon icon="party" className="size-8" />}
          title="Nenhuma brincadeira ainda"
          description="Comece por um modelo pronto como Amigo Doce ou Amigo Havaiana, ou crie uma do seu jeito."
          action={
            !readOnly && (
              <Button icon={<Plus className="size-5" aria-hidden />} onClick={() => setChoosingPreset(true)}>
                Nova brincadeira
              </Button>
            )
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {bundle.categories.map((c, i) => {
            const state = categoryState(bundle, c);
            const fields = bundle.fields.filter((f) => f.category_id === c.id);
            const range = formatValueRange(c.min_value, c.max_value);
            return (
              <li key={c.id}>
                <Card className="flex h-full flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <CategoryBadgeIcon icon={c.icon} index={i} large />
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-extrabold">{c.name}</h2>
                      {c.description && <p className="text-sm text-ink-soft">{c.description}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={state === 'drawn' ? 'leaf' : state === 'ready' ? 'sky' : 'gold'}>
                      {CATEGORY_STATE_LABELS[state]}
                    </Badge>
                    <Badge>{membersOf(bundle, c.id).length} participante(s)</Badge>
                    {range && <Badge tone="gold">{range}</Badge>}
                  </div>
                  {fields.length > 0 && (
                    <p className="text-sm text-ink-soft">
                      <span className="font-bold text-ink">Informações pedidas:</span>{' '}
                      {fields.map((f) => `${f.label}${f.is_required ? '*' : ''}`).join(', ')}
                    </p>
                  )}
                  {!readOnly && (
                    <div className="mt-auto flex flex-wrap gap-2 pt-2">
                      <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(c)}>
                        Editar
                      </Button>
                      {c.drawn_at ? (
                        <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
                          <Lock className="size-3.5" aria-hidden /> Sorteada — para excluir, refaça o sorteio
                        </span>
                      ) : (
                        <Button variant="danger" size="sm" icon={<Trash2 className="size-4" aria-hidden />} onClick={() => setDeleting(c)}>
                          Excluir
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={choosingPreset}
        onClose={() => setChoosingPreset(false)}
        title="Escolha um modelo"
        description="Os modelos já vêm com as perguntas certas. Você pode ajustar tudo depois."
        size="lg"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {CATEGORY_PRESETS.map((preset, i) => (
            <button
              key={preset.preset}
              type="button"
              onClick={() => {
                setChoosingPreset(false);
                setCreating(preset);
              }}
              className="flex items-start gap-3 rounded-2xl bg-cream-50 p-4 text-left ring-1 ring-cream-300 transition hover:bg-gold-100 hover:ring-gold-400"
            >
              <CategoryBadgeIcon icon={preset.icon} index={i} />
              <span>
                <span className="block font-extrabold">{preset.name || 'Personalizada'}</span>
                <span className="block text-sm text-ink-soft">
                  {preset.description || 'Crie uma brincadeira do zero, com as perguntas que quiser.'}
                </span>
              </span>
            </button>
          ))}
        </div>
      </Dialog>

      {creating && (
        <CategoryEditor
          key={`new-${creating.preset}`}
          title={`Nova brincadeira${creating.name ? `: ${creating.name}` : ''}`}
          initial={{
            name: creating.name,
            icon: creating.icon,
            description: creating.description,
            instructions: creating.instructions,
            min: '',
            max: '',
            fields: creating.fields.map((f) => ({ ...f, options: [...f.options] })),
          }}
          onClose={() => setCreating(null)}
          onSave={async (values) => {
            await createCategory(
              event.id,
              { ...values.category, preset: creating.preset, position: bundle.categories.length },
              values.fields,
            );
            await refetchBundle();
            toast.success('Brincadeira criada!');
            setCreating(null);
          }}
        />
      )}

      {editing && (
        <CategoryEditor
          key={editing.id}
          title={`Editar ${editing.name}`}
          drawn={Boolean(editing.drawn_at)}
          initial={{
            name: editing.name,
            icon: editing.icon,
            description: editing.description ?? '',
            instructions: editing.instructions ?? '',
            min: editing.min_value != null ? String(editing.min_value).replace('.', ',') : '',
            max: editing.max_value != null ? String(editing.max_value).replace('.', ',') : '',
            fields: bundle.fields
              .filter((f) => f.category_id === editing.id)
              .map((f) => ({
                id: f.id,
                label: f.label,
                help_text: f.help_text ?? '',
                field_type: f.field_type,
                options: f.options,
                is_required: f.is_required,
              })),
          }}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            await updateCategory(
              editing,
              values.category,
              values.fields,
              bundle.fields.filter((f) => f.category_id === editing.id),
            );
            await refetchBundle();
            toast.success('Brincadeira atualizada!');
            setEditing(null);
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title="Excluir brincadeira?"
        confirmLabel="Excluir"
        confirmVariant="danger"
        loading={busy}
      >
        <p>
          A brincadeira <strong className="text-ink">{deleting?.name}</strong> e as respostas dos participantes para ela
          serão removidas. Os participantes continuam no evento.
        </p>
      </ConfirmDialog>
    </>
  );
}

interface EditorInitial {
  name: string;
  icon: string;
  description: string;
  instructions: string;
  min: string;
  max: string;
  fields: FieldDraft[];
}

interface EditorProps {
  title: string;
  initial: EditorInitial;
  drawn?: boolean;
  onClose: () => void;
  onSave: (values: {
    category: {
      name: string;
      icon: string;
      description: string | null;
      instructions: string | null;
      min_value: number | null;
      max_value: number | null;
    };
    fields: FieldDraft[];
  }) => Promise<void>;
}

function CategoryEditor({ title, initial, drawn = false, onClose, onSave }: EditorProps) {
  const [name, setName] = useState(initial.name);
  const [icon, setIcon] = useState(initial.icon);
  const [description, setDescription] = useState(initial.description);
  const [instructions, setInstructions] = useState(initial.instructions);
  const [min, setMin] = useState(initial.min);
  const [max, setMax] = useState(initial.max);
  const [fields, setFields] = useState<FieldDraft[]>(initial.fields);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    const minValue = parseMoney(min);
    const maxValue = parseMoney(max);
    if (name.trim().length < 2) return setError('Dê um nome à brincadeira.');
    if (Number.isNaN(minValue) || Number.isNaN(maxValue)) return setError('Valores devem ser números, por exemplo 30 ou 49,90.');
    if (minValue != null && maxValue != null && minValue > maxValue)
      return setError('O valor mínimo não pode ser maior que o máximo.');
    const invalidSelect = fields.find(
      (f) => f.label.trim() && f.field_type === 'select' && f.options.filter((o) => o.trim()).length === 0,
    );
    if (invalidSelect) return setError(`Informe as opções da lista “${invalidSelect.label}”.`);

    setSaving(true);
    try {
      await onSave({
        category: {
          name: name.trim(),
          icon,
          description: description.trim() || null,
          instructions: instructions.trim() || null,
          min_value: minValue,
          max_value: maxValue,
        },
        fields,
      });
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
        {error && <Alert tone="berry">{error}</Alert>}
        {drawn && (
          <Alert tone="sky" icon={<Lock className="size-5" aria-hidden />}>
            O sorteio já foi realizado. Você pode ajustar textos, valores e perguntas; os pares sorteados não mudam.
          </Alert>
        )}
        <TextField label="Nome" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        <fieldset>
          <legend className="mb-1.5 text-sm font-bold">Ícone</legend>
          <div className="flex flex-wrap gap-2">
            {ICON_CHOICES.map((choice) => (
              <button
                key={choice.value}
                type="button"
                onClick={() => setIcon(choice.value)}
                aria-pressed={icon === choice.value}
                title={choice.label}
                className={`grid size-11 place-items-center rounded-xl ring-1 transition ${
                  icon === choice.value ? 'bg-berry-500 text-white ring-berry-500' : 'bg-cream-50 ring-cream-300 hover:ring-gold-400'
                }`}
              >
                <CategoryIcon icon={choice.value} />
                <span className="sr-only">{choice.label}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <TextAreaField label="Descrição" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={1000} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Valor mínimo (R$)" inputMode="decimal" placeholder="Opcional" value={min} onChange={(e) => setMin(e.target.value)} />
          <TextField label="Valor máximo (R$)" inputMode="decimal" placeholder="Opcional" value={max} onChange={(e) => setMax(e.target.value)} />
        </div>
        <TextAreaField
          label="Instruções da brincadeira"
          hint="Aparecem para quem tirar alguém nesta brincadeira."
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          rows={2}
          maxLength={2000}
        />
        <FieldsEditor fields={fields} onChange={setFields} />
      </form>
    </Dialog>
  );
}

function FieldsEditor({ fields, onChange }: { fields: FieldDraft[]; onChange: (f: FieldDraft[]) => void }) {
  const update = (index: number, patch: Partial<FieldDraft>) =>
    onChange(fields.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  const move = (index: number, delta: number) => {
    const next = [...fields];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-bold">Informações dos participantes</legend>
      <p className="text-sm text-ink-soft">
        Perguntas que cada participante responde. As respostas aparecem somente para quem tirar aquela pessoa nesta
        brincadeira.
      </p>
      {fields.map((f, index) => (
        <div key={f.id ?? `new-${index}`} className="space-y-3 rounded-2xl bg-cream-50 p-3 ring-1 ring-cream-300">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <TextField label={`Pergunta ${index + 1}`} value={f.label} onChange={(e) => update(index, { label: e.target.value })} maxLength={80} />
            <SelectField label="Tipo" value={f.field_type} onChange={(e) => update(index, { field_type: e.target.value as FieldType })}>
              {Object.entries(FIELD_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>
          {f.field_type === 'select' && (
            <TextAreaField
              label="Opções (uma por linha)"
              rows={3}
              value={f.options.join('\n')}
              onChange={(e) => update(index, { options: e.target.value.split('\n') })}
            />
          )}
          <TextField label="Dica (opcional)" value={f.help_text} onChange={(e) => update(index, { help_text: e.target.value })} maxLength={200} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-sm font-bold">
              <input
                type="checkbox"
                className="size-5 accent-berry-500"
                checked={f.is_required}
                onChange={(e) => update(index, { is_required: e.target.checked })}
              />
              Obrigatória
            </label>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Mover para cima">
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => move(index, 1)} disabled={index === fields.length - 1} aria-label="Mover para baixo">
                <ArrowDown className="size-4" aria-hidden />
              </Button>
              <Button variant="danger" size="sm" onClick={() => onChange(fields.filter((_, i) => i !== index))} aria-label={`Remover pergunta ${index + 1}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() => onChange([...fields, { label: '', help_text: '', field_type: 'text', options: [], is_required: false }])}
      >
        Adicionar pergunta
      </Button>
      {fields.some((f) => f.id) && (
        <p className="text-xs text-ink-muted">Ao remover uma pergunta, as respostas já dadas a ela também são apagadas.</p>
      )}
    </fieldset>
  );
}
