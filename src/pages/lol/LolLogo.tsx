import { Trophy } from 'lucide-react';

export function LolLogo() {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="grid size-9 place-items-center rounded-2xl bg-sky-600 text-white shadow-soft">
        <Trophy className="size-5" aria-hidden />
      </span>
      <span className="text-lg font-extrabold leading-none tracking-tight">
        Campeonatos <span className="text-sky-600">de LoL</span>
      </span>
    </span>
  );
}
