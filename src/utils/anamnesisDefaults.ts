/**
 * Definições e utilitários compartilhados para Anamnese em 2 Partes:
 * - Parte 1: Ficha Inicial preenchida pelo paciente via link (não substitui a avaliação clínica).
 * - Parte 2: Entrevista Pessoal & Roteiro de Avaliação Clínica preenchida exclusivamente pelo terapeuta.
 */

export interface AnamnesisFieldDef {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'date' | 'select' | 'yesno' | 'scale' | 'checkbox';
  required?: boolean;
  options?: string[];
}

export const DEFAULT_ANAMNESIS_FIELDS: AnamnesisFieldDef[] = [
  { id: 'f1',  label: 'Nome Completo',                       type: 'text',     required: true  },
  { id: 'f2',  label: 'Data de Nascimento',                  type: 'date',     required: true  },
  { id: 'f3',  label: 'Estado Civil',                        type: 'select',   required: false, options: ['Solteiro(a)', 'Casado(a)', 'Divórcio/Separação', 'Viúvo(a)', 'União Estável'] },
  { id: 'f4',  label: 'Profissão / Ocupação',               type: 'text',     required: false },
  { id: 'f5',  label: 'Queixa Principal (Motivo da Consulta)', type: 'textarea', required: true  },
  { id: 'f6',  label: 'Há quanto tempo apresenta este sintoma?', type: 'text',   required: false },
  { id: 'f7',  label: 'Já fez acompanhamento psicoterápico antes?', type: 'yesno', required: true },
  { id: 'f8',  label: 'Faz uso de algum medicamento atualmente?',   type: 'yesno', required: true },
  { id: 'f9',  label: 'Se sim, qual medicamento e dosagem?',   type: 'textarea', required: false },
  { id: 'f10', label: 'Histórico de doenças mentais na família', type: 'yesno',   required: false },
  { id: 'f11', label: 'Como você classifica sua qualidade de sono?', type: 'scale', required: false },
  { id: 'f12', label: 'Nível de estresse atual (0 = baixo, 10 = muito alto)', type: 'scale', required: false },
  { id: 'f13', label: 'O que espera alcançar com a terapia?',    type: 'textarea', required: true  },
];

export const INTERNAL_EVALUATION_RESPONSE_KEYS = new Set([
  'clinical_evaluation',
  'formatted_evaluation',
  'last_updated_at',
  'part2_completed_at',
  'part2_therapist_name',
  'part1_submitted_at',
]);

/**
 * Remove metadados internos da Parte 2 ao exibir ou salvar respostas da Parte 1 (Paciente).
 */
export function extractPart1Responses(responses: Record<string, any> | null | undefined): Record<string, any> {
  if (!responses || typeof responses !== 'object') return {};
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(responses)) {
    if (!INTERNAL_EVALUATION_RESPONSE_KEYS.has(k)) {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Retorna true se a Parte 1 (ficha enviada ao paciente) possui ao menos uma resposta preenchida.
 */
export function hasPart1Filled(ana: any): boolean {
  if (!ana) return false;
  const part1 = extractPart1Responses(ana.responses);
  if (Object.values(part1).some(v => v !== undefined && v !== null && String(v).trim() !== '')) {
    return true;
  }
  if (ana.responses?.part1_submitted_at) return true;
  return Boolean(
    (ana.family_history && String(ana.family_history).trim() !== '') ||
    (ana.lifestyle && String(ana.lifestyle).trim() !== '') ||
    (ana.complaint && String(ana.complaint).trim() !== '' && !ana.responses?.clinical_evaluation)
  );
}

/**
 * Retorna true se a Parte 2 (entrevista pessoal do terapeuta) possui dados preenchidos.
 */
export function hasPart2Filled(ana: any): boolean {
  const ev = ana?.responses?.clinical_evaluation;
  if (!ev || typeof ev !== 'object') return false;
  const hasTimeline = ev.timeline && Object.values(ev.timeline).some((v: any) => v && String(v).trim() !== '');
  const hasHtp = ev.htp && Object.values(ev.htp).some((v: any) => v && String(v).trim() !== '');
  return Boolean(
    hasTimeline ||
    hasHtp ||
    (ev.who_are_you && String(ev.who_are_you).trim() !== '') ||
    (ev.emotional_barometer && String(ev.emotional_barometer).trim() !== '') ||
    (ev.anamnesis && String(ev.anamnesis).trim() !== '') ||
    (ev.recommendations && String(ev.recommendations).trim() !== '') ||
    (ev.defined_demand && String(ev.defined_demand).trim() !== '') ||
    (ev.therapeutic_program && String(ev.therapeutic_program).trim() !== '')
  );
}

/**
 * Seleciona o template da Parte 1 (Paciente) dentre os templates da categoria 'anamnesis',
 * garantindo que templates de avaliação/entrevista clínica nunca substituam a ficha do paciente.
 */
export function pickPatientAnamnesisTemplate(templates: any[] | null | undefined): any | null {
  if (!templates || templates.length === 0) return null;
  const isEvaluationTemplate = (t: any) => {
    const title = String(t?.title || '').toLowerCase();
    return title.includes('avaliação clínica') || title.includes('avaliacao clinica') || title.includes('entrevista') || title.includes('parte 2');
  };
  const patientTemplates = templates.filter(t => !isEvaluationTemplate(t));
  const pool = patientTemplates.length > 0 ? patientTemplates : templates;
  const preferred = pool.find(t => String(t?.title || '').toLowerCase().includes('anamnese inicial'));
  return preferred || pool[0];
}
