/**
 * Maps stable backend error codes to friendly PT-BR messages.
 * Raw database messages are never shown to the user.
 */
const MESSAGES: Record<string, string> = {
  NOT_AUTHENTICATED: 'Sua sessão expirou. Entre novamente.',
  NOT_FOUND: 'Não encontramos o que você procurava ou você não tem acesso a ele.',
  FORBIDDEN: 'Esta alteração não é permitida.',
  EVENT_ARCHIVED: 'Este evento está arquivado e não pode ser alterado. Desarquive-o para fazer mudanças.',
  INVALID_STATUS_TRANSITION: 'Não é possível mudar o evento para essa situação agora.',
  INVALID_TIMEZONE: 'Fuso horário inválido.',
  CATEGORY_DRAWN:
    'O sorteio desta categoria já foi realizado. Para mudar participantes ou restrições, refaça o sorteio.',
  PARTICIPANT_IN_DRAWN_CATEGORY:
    'Esta pessoa já participou de um sorteio realizado. Refaça o sorteio da categoria antes de removê-la.',
  PARTICIPANT_NOT_IN_CATEGORY: 'A pessoa não participa desta categoria.',
  PARTICIPANT_NOT_DRAWN: 'Esta pessoa ainda não participou de nenhum sorteio realizado.',
  INVALID_FIELD: 'Campo inválido.',
  INVALID_FIELD_VALUE: 'Um dos valores informados é inválido.',
  INVALID_FIELD_OPTIONS: 'As opções do campo não podem ficar vazias nem passar de 80 caracteres.',
  DRAW_ALREADY_EXISTS: 'O sorteio desta categoria já foi realizado. Nada foi alterado.',
  DRAW_IMPOSSIBLE:
    'Não existe sorteio possível com as restrições atuais. Remova alguma restrição ou adicione participantes.',
  NOT_ENOUGH_PARTICIPANTS: 'São necessárias pelo menos 2 pessoas aprovadas na categoria.',
  TOO_MANY_PARTICIPANTS: 'Categoria com participantes demais para um único sorteio (máximo 500).',
  NO_CATEGORIES_SELECTED: 'Selecione pelo menos uma categoria.',
  CONFIRMATION_REQUIRED: 'A confirmação digitada não confere.',
  NO_DRAW: 'Esta categoria ainda não foi sorteada.',
  INVALID_NAME: 'Informe um nome com pelo menos 2 letras.',
  INVALID_NICKNAME: 'O apelido pode ter no máximo 60 caracteres.',
  INVALID_PHONE: 'Número de WhatsApp inválido. Use DDD + número, por exemplo (85) 99999-1234.',
  INVALID_CATEGORY: 'Uma das categorias escolhidas não está mais disponível.',
  INVALID_PAYLOAD: 'Não foi possível ler os dados enviados.',
  MISSING_REQUIRED: 'Preencha todos os campos obrigatórios.',
  EVENT_FULL: 'Este evento atingiu o limite de participantes.',
  INSERT_IMPOSSIBLE:
    'Não foi possível incluir sem refazer: todos que poderiam ceder a vez já revelaram ou há restrições demais. Use “Refazer sorteio”.',
  ALREADY_IN_CATEGORY: 'Esta pessoa já participa desta brincadeira.',
  PARTICIPANT_NOT_APPROVED: 'Aprove a inscrição desta pessoa antes de incluí-la.',
  RATE_LIMITED: 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente novamente.',
  // Campeonatos (LoL)
  NOT_ALLOWED: 'Sua conta não tem acesso a esta área.',
  SCHEDULE_EXISTS: 'As partidas já foram geradas. Para sortear os times de novo, apague as partidas antes.',
  TEAM_COUNT_MISMATCH: 'A quantidade de times não confere com a configuração do campeonato.',
  TEAM_TOO_LARGE: 'Um time pode ter no máximo 5 jogadores.',
  TEAM_FULL: 'Este time já tem 5 jogadores. Troque com alguém ou mova um jogador para a reserva antes.',
  DUPLICATE_PLAYER: 'Um jogador apareceu em dois times.',
  PLAYER_NOT_IN_TOURNAMENT: 'Este jogador não está inscrito neste campeonato.',
  NO_TEAMS: 'Sorteie os times antes de gerar as partidas.',
  RESULTS_EXIST: 'Já existem resultados lançados. Apague os resultados antes de gerar as partidas de novo.',
  INVALID_INPUT: 'Não foi possível ler os dados enviados.',
  MATCH_NOT_READY: 'Esta partida ainda não tem os dois times definidos.',
  INVALID_SCORE: 'Placar inválido para esta série. Ex.: em MD3 o vencedor precisa de 2 vitórias.',
  NEXT_MATCH_PLAYED: 'A partida seguinte já tem resultado. Apague o resultado dela antes de mudar este.',
  CAPTAIN_NOT_IN_TEAM: 'O capitão precisa ser um jogador do time.',
};

const DETAIL_AWARE: Record<string, (detail: string) => string> = {
  DRAW_IMPOSSIBLE: (d) =>
    `Não existe sorteio possível para “${d}” com as restrições atuais. Remova alguma restrição ou adicione participantes.`,
  NOT_ENOUGH_PARTICIPANTS: (d) => `“${d}” precisa de pelo menos 2 pessoas aprovadas.`,
  DRAW_ALREADY_EXISTS: (d) => `O sorteio de “${d}” já foi realizado. Nada foi alterado.`,
  INVALID_FIELD_VALUE: (d) => `O valor informado em “${d}” é inválido.`,
  MISSING_REQUIRED: (d) => `Preencha o campo obrigatório “${d}”.`,
};

export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function messageForCode(code: string, detail?: string | null): string {
  const withDetail = detail ? DETAIL_AWARE[code] : undefined;
  if (withDetail && detail) return withDetail(detail);
  return MESSAGES[code] ?? 'Algo deu errado. Tente novamente em instantes.';
}

interface PostgrestLikeError {
  message?: string;
  details?: string | null;
  code?: string;
}

/** Converts any thrown value into an AppError with a PT-BR message. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const e = (error ?? {}) as PostgrestLikeError;
  const raw = e.message ?? '';
  if (/^[A-Z_]+$/.test(raw)) return new AppError(raw, messageForCode(raw, e.details));
  if (e.code === '23505')
    return new AppError('DUPLICATE', 'Já existe um registro com esses dados (por exemplo, um nome repetido).');
  if (e.code === '23514') return new AppError('INVALID', 'Algum valor informado está fora do formato permitido.');
  if (e.code === '42501') return new AppError('FORBIDDEN', messageForCode('FORBIDDEN'));
  if (/Invalid login credentials/i.test(raw)) return new AppError('LOGIN', 'E-mail ou senha incorretos.');
  if (/Email not confirmed/i.test(raw)) return new AppError('LOGIN', 'Confirme seu e-mail antes de entrar.');
  if (/rate limit/i.test(raw)) return new AppError('RATE_LIMITED', messageForCode('RATE_LIMITED'));
  if (/Failed to fetch|NetworkError|Load failed/i.test(raw))
    return new AppError('NETWORK', 'Sem conexão com o servidor. Verifique sua internet e tente novamente.');
  return new AppError('UNKNOWN', 'Algo deu errado. Tente novamente em instantes.');
}

export function errorMessage(error: unknown): string {
  return toAppError(error).message;
}
