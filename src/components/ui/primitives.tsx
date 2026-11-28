import type { HTMLAttributes, ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

export function Card({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`rounded-[var(--radius-card)] bg-white p-5 shadow-soft ring-1 ring-cream-200 ${className}`} {...rest}>
      {children}
    </div>
  );
}

export type Tone = 'neutral' | 'gold' | 'sky' | 'leaf' | 'berry' | 'muted';

const TONES: Record<Tone, string> = {
  neutral: 'bg-cream-200 text-ink',
  gold: 'bg-gold-100 text-gold-800',
  sky: 'bg-sky-50 text-sky-600',
  leaf: 'bg-leaf-50 text-leaf-700',
  berry: 'bg-berry-50 text-berry-700',
  muted: 'bg-cream-200 text-ink-soft',
};

export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${TONES[tone]}`}>
      {icon}
      {children}
    </span>
  );
}

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-16 text-ink-soft">
      <LoaderCircle className="size-8 animate-spin text-berry-500" aria-hidden />
      <span className="text-sm font-semibold">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[var(--radius-card)] border-2 border-dashed border-cream-300 bg-cream-50 px-6 py-12 text-center">
      <div className="grid size-16 place-items-center rounded-full bg-gold-100 text-gold-800">{icon}</div>
      <h3 className="text-lg font-extrabold">{title}</h3>
      {description && <p className="max-w-md text-ink-soft">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div
        className="h-3 overflow-hidden rounded-full bg-cream-200"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-gold-400 to-leaf-500 transition-[width] duration-700"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {description && <p className="mt-1 text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Alert({
  tone = 'gold',
  icon,
  title,
  children,
}: {
  tone?: 'gold' | 'berry' | 'leaf' | 'sky';
  icon?: ReactNode;
  title?: string;
  children?: ReactNode;
}) {
  const tones = {
    gold: 'bg-gold-100 text-gold-800 ring-gold-200',
    berry: 'bg-berry-50 text-berry-700 ring-berry-100',
    leaf: 'bg-leaf-50 text-leaf-700 ring-leaf-100',
    sky: 'bg-sky-50 text-sky-600 ring-sky-50',
  } as const;
  return (
    <div role={tone === 'berry' ? 'alert' : undefined} className={`flex gap-3 rounded-2xl p-4 ring-1 ${tones[tone]}`}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="text-sm leading-relaxed">
        {title && <p className="font-extrabold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: ReactNode;
  tone?: Tone;
}) {
  return (
    <Card className="flex items-start gap-3 p-4">
      <div className={`grid size-11 shrink-0 place-items-center rounded-2xl ${TONES[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink-soft">{label}</p>
        <p className="text-2xl font-extrabold leading-tight">{value}</p>
        {hint && <p className="text-xs text-ink-muted">{hint}</p>}
      </div>
    </Card>
  );
}
