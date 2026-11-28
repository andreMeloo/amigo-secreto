import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { CalendarDays, CircleCheck, MapPin, PartyPopper } from 'lucide-react';
import { getRegistrationForm, submitRegistration, type RegistrationForm } from '../../lib/api';
import { formatEventDate } from '../../lib/datetime';
import { formatValueRange } from '../../lib/money';
import { normalizeWhatsAppPhone } from '../../lib/phone';
import { errorMessage, messageForCode } from '../../lib/errors';
import { PublicShell } from '../../components/layout/layouts';
import { Button } from '../../components/ui/Button';
import { Checkbox, TextField } from '../../components/ui/form';
import { Alert, Card, Spinner } from '../../components/ui/primitives';
import { CategoryBadgeIcon } from '../../components/icons/CategoryIcon';
import { DynamicField } from '../event/ParticipantsPage';
import { InvalidLinkView } from './InvalidLinkView';

type OkForm = Extract<RegistrationForm, { status: 'ok' }>;

export function RegisterPage() {
  const { token = '' } = useParams();
  const [form, setForm] = useState<RegistrationForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    getRegistrationForm(token)
      .then((data) => active && setForm(data))
      .catch((err) => active && setLoadError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [token]);

  if (loadError) {
    return (
      <PublicShell>
        <div className="my-auto">
          <Alert tone="berry">{loadError}</Alert>
        </div>
      </PublicShell>
    );
  }
  if (!form) {
    return (
      <PublicShell>
        <div className="my-auto">
          <Spinner />
        </div>
      </PublicShell>
    );
  }
  if (form.status === 'closed') return <InvalidLinkView status="closed" eventName={form.event.name} />;
  if (form.status !== 'ok') return <InvalidLinkView status={form.status} />;

  if (done) {
    return (
      <PublicShell>
        <div className="my-auto">
          <Card className="flex flex-col items-center gap-4 p-8 text-center animate-pop-in">
            <div className="grid size-20 place-items-center rounded-full bg-leaf-50 text-leaf-600">
              <CircleCheck className="size-10" aria-hidden />
            </div>
            <h1 className="text-2xl font-extrabold">Inscrição enviada!</h1>
            <p className="text-ink-soft">
              O organizador vai confirmar sua participação. Depois do sorteio, você receberá pelo WhatsApp um link
              exclusivo para descobrir quem tirou.
            </p>
          </Card>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <RegistrationFormView token={token} form={form} onDone={() => setDone(true)} />
    </PublicShell>
  );
}

function RegistrationFormView({ token, form, onDone }: { token: string; form: OkForm; onDone: () => void }) {
  const [fullName, setFullName] = useState('');
  const [nickname, setNickname] = useState('');
  const [phone, setPhone] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>(form.categories.length === 1 ? [form.categories[0]!.id] : []);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const next: Record<string, string> = {};
    if (fullName.trim().length < 2) next.fullName = 'Informe seu nome completo.';
    const phoneResult = normalizeWhatsAppPhone(phone);
    if (!phoneResult.ok) next.phone = 'Número inválido. Use DDD + número, ex.: (85) 99999-1234.';
    if (categoryIds.length === 0) next.categories = 'Escolha pelo menos uma brincadeira.';
    for (const c of form.categories.filter((x) => categoryIds.includes(x.id))) {
      for (const f of c.fields) {
        if (f.is_required && !(values[f.id] ?? '').trim()) next[f.id] = 'Campo obrigatório.';
      }
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || !phoneResult.ok) {
      setFormError('Confira os campos destacados.');
      return;
    }

    const selectedFieldIds = new Set(form.categories.filter((c) => categoryIds.includes(c.id)).flatMap((c) => c.fields.map((f) => f.id)));
    setSubmitting(true);
    try {
      const res = await submitRegistration(token, {
        full_name: fullName.trim(),
        nickname: nickname.trim() || null,
        whatsapp_phone: phoneResult.value,
        category_ids: categoryIds,
        values: Object.fromEntries(Object.entries(values).filter(([id, v]) => selectedFieldIds.has(id) && v.trim())),
      });
      if (res.status === 'ok') onDone();
      else if (res.status === 'error') setFormError(messageForCode(res.code, res.field));
      else if (res.status === 'rate_limited') setFormError(messageForCode('RATE_LIMITED'));
      else setFormError('As inscrições foram encerradas ou o link não é mais válido.');
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="text-center">
        <PartyPopper className="mx-auto size-10 text-berry-500" aria-hidden />
        <h1 className="mt-2 text-3xl font-black">{form.event.name}</h1>
        {form.event.description && <p className="mt-1 text-ink-soft">{form.event.description}</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-x-4 text-sm text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4" aria-hidden /> {formatEventDate(form.event.event_date, form.event.event_time, true)}
          </span>
          {form.event.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden /> {form.event.location}
            </span>
          )}
        </div>
      </div>

      <Card className="space-y-4">
        <h2 className="text-lg font-extrabold">Seus dados</h2>
        <TextField label="Nome completo" value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={120} error={errors.fullName} autoComplete="name" />
        <TextField label="Como gosta de ser chamado(a)? (opcional)" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={60} autoComplete="nickname" />
        <TextField
          label="WhatsApp (opcional)"
          type="tel"
          inputMode="tel"
          placeholder="(85) 99999-1234"
          hint="Usado só pelo organizador para enviar seu link."
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
          autoComplete="tel"
        />
      </Card>

      <Card className="space-y-3">
        <h2 className="text-lg font-extrabold">De quais brincadeiras você quer participar?</h2>
        {errors.categories && <p className="text-sm font-bold text-berry-700">{errors.categories}</p>}
        {form.categories.map((c, i) => {
          const range = formatValueRange(c.min_value, c.max_value);
          return (
            <Checkbox
              key={c.id}
              checked={categoryIds.includes(c.id)}
              onChange={(on) => setCategoryIds((list) => (on ? [...list, c.id] : list.filter((x) => x !== c.id)))}
              label={
                <span className="flex items-center gap-2">
                  <CategoryBadgeIcon icon={c.icon} index={i} /> {c.name}
                </span>
              }
              description={[c.description, range ? `Valor: ${range}` : null].filter(Boolean).join(' · ') || undefined}
            />
          );
        })}
      </Card>

      {form.categories
        .filter((c) => categoryIds.includes(c.id) && c.fields.length > 0)
        .map((c) => (
          <Card key={c.id} className="space-y-4">
            <h2 className="text-lg font-extrabold">Suas preferências — {c.name}</h2>
            <p className="text-sm text-ink-soft">Só quem tirar você nesta brincadeira verá essas respostas.</p>
            {c.fields.map((f) => (
              <DynamicField key={f.id} field={f} value={values[f.id] ?? ''} error={errors[f.id]} onChange={(v) => setValues((s) => ({ ...s, [f.id]: v }))} />
            ))}
          </Card>
        ))}

      {formError && <Alert tone="berry">{formError}</Alert>}
      <Button type="submit" size="lg" className="w-full" loading={submitting}>
        Enviar inscrição
      </Button>
      <p className="text-center text-xs text-ink-muted">
        Coletamos apenas o necessário para a brincadeira. Não pedimos e-mail nem senha.
      </p>
    </form>
  );
}
