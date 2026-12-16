export interface ReminderTemplateData {
  nome?: string;
  data?: string;
  horario?: string;
  modalidade?: string;
  terapeuta?: string;
  local?: string;
  sala?: string;
  link?: string;
}

/**
 * Monta o texto completo de localização para alertas e lembretes,
 * combinando endereço da clínica, sala específica (quando informada) ou link online.
 */
export function buildAppointmentLocationText(
  modality: string | null | undefined,
  clinicAddress: string,
  roomName?: string | null,
  meetLink?: string | null
): string {
  const isOnline = String(modality || '').toLowerCase().includes('online');
  if (isOnline) {
    return meetLink ? `Online (Google Meet: ${meetLink})` : 'Online (Videochamada)';
  }
  const cleanAddress = clinicAddress?.trim() || 'Av. Marginal Neblina, Neblina Shopping, 2º andar';
  const cleanRoom = roomName?.trim();
  return cleanRoom ? `${cleanAddress} — ${cleanRoom}` : cleanAddress;
}

/**
 * Formata a etiqueta de categoria/número da sessão para exibição na agenda e alertas.
 */
export function formatSessionBadgeLabel(
  category?: string | null,
  sessionNumber?: number | null,
  isRoomRental?: boolean
): string {
  if (isRoomRental) return '🔑 Locação de Sala';
  const numSuffix = sessionNumber && Number(sessionNumber) > 0 ? ` (${sessionNumber}ª Sessão)` : '';
  switch (category) {
    case 'consulta_inicial':
      return `🌟 Consulta${numSuffix}`;
    case 'sessao_pacote':
      return `📦 Sessão de Pacote${numSuffix}`;
    case 'retorno':
      return `🔄 Retorno${numSuffix}`;
    case 'locacao_sala':
      return '🔑 Locação de Sala';
    case 'sessao_avulsa':
    default:
      return sessionNumber && Number(sessionNumber) > 0
        ? `🎯 Sessão ${sessionNumber}`
        : '🎯 Sessão Avulsa';
  }
}

/**
 * Substitui variáveis dinâmicas em modelos de mensagens de lembretes e WhatsApp.
 * Suporta variações de maiúsculas/minúsculas, acentos, espaços extras e dois-pontos internos:
 * Ex: {{nome}}, {{Nome}}, {{data}}, {{Data}}, {{horario}}, {{horário}}, {{Horário}},
 * {{modalidade}}, {{Modalidade:}}, {{terapeuta}}, {{local}}, {{sala}}, {{link}}
 */
export function formatReminderTemplate(template: string, data: ReminderTemplateData): string {
  if (!template) return '';

  let message = template;

  const nome = data.nome?.trim() || 'Paciente';
  const dataFormatada = data.data?.trim() || '';
  const horario = data.horario?.trim() || '';
  const modalidade = data.modalidade?.trim() || 'Presencial';
  const terapeuta = data.terapeuta?.trim() || 'seu terapeuta';
  const sala = data.sala?.trim() || '';
  const baseLocal = data.local?.trim() || 'Av. Marginal Neblina, Neblina Shopping, 2º andar';
  const local = sala && !baseLocal.toLowerCase().includes(sala.toLowerCase()) && !modalidade.toLowerCase().includes('online')
    ? `${baseLocal} — ${sala}`
    : baseLocal;
  const link = data.link?.trim() || '';

  // 1. Paciente / Nome
  message = message.replace(/\{{2,3}\s*(nome|paciente|cliente|nome_paciente)\s*:?\s*\}{2,3}/gi, nome);

  // 2. Data
  message = message.replace(/\{{2,3}\s*(data|dia|date|data_sessao|data_agendamento)\s*:?\s*\}{2,3}/gi, dataFormatada);

  // 3. Horário
  message = message.replace(/\{{2,3}\s*(hor[aá]rio|hora|time)\s*:?\s*\}{2,3}/gi, horario);

  // 4. Modalidade
  message = message.replace(/\{{2,3}\s*(modalidade|tipo|tipo_atendimento)\s*:?\s*\}{2,3}/gi, modalidade);

  // 5. Terapeuta
  message = message.replace(/\{{2,3}\s*(terapeuta|profissional|nome_terapeuta)\s*:?\s*\}{2,3}/gi, terapeuta);

  // 6. Sala
  message = message.replace(/\{{2,3}\s*(sala|room|nome_sala)\s*:?\s*\}{2,3}/gi, sala || 'Clínica Tzion');

  // 7. Local / Endereço
  message = message.replace(/\{{2,3}\s*(local|endere[cç]o|local_presencial|localizacao|localização)\s*:?\s*\}{2,3}/gi, local);

  // 8. Link / Meet
  message = message.replace(/\{{2,3}\s*(link|meet_link|meet)\s*:?\s*\}{2,3}/gi, link);

  return message;
}
