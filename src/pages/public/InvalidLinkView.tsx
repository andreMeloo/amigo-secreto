import { Clock, KeyRound, LinkIcon } from 'lucide-react';
import { PublicShell } from '../../components/layout/layouts';
import { Card } from '../../components/ui/primitives';

const COPY = {
  invalid: {
    icon: LinkIcon,
    title: 'Link inválido',
    text: 'Não encontramos nada neste link. Confira se ele foi copiado inteiro ou peça ao organizador para enviar de novo.',
  },
  revoked: {
    icon: KeyRound,
    title: 'Este link foi substituído',
    text: 'O organizador gerou um link novo para você. Procure a mensagem mais recente ou peça o link atualizado.',
  },
  rate_limited: {
    icon: Clock,
    title: 'Calma, muitas tentativas',
    text: 'Recebemos muitos acessos em pouco tempo. Aguarde um minutinho e tente novamente.',
  },
  closed: {
    icon: KeyRound,
    title: 'Inscrições encerradas',
    text: 'As inscrições deste evento não estão abertas no momento. Fale com o organizador.',
  },
} as const;

export function InvalidLinkView({ status, eventName }: { status: keyof typeof COPY; eventName?: string }) {
  const { icon: Icon, title, text } = COPY[status];
  return (
    <PublicShell>
      <div className="my-auto">
        <Card className="flex flex-col items-center gap-4 p-8 text-center">
          <div className="grid size-20 place-items-center rounded-full bg-gold-100 text-gold-800">
            <Icon className="size-10" aria-hidden />
          </div>
          {eventName && <p className="text-sm font-bold text-berry-700">{eventName}</p>}
          <h1 className="text-2xl font-extrabold">{title}</h1>
          <p className="text-ink-soft">{text}</p>
        </Card>
      </div>
    </PublicShell>
  );
}
