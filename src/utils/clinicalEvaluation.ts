export interface ClinicalEvaluationData {
  timeline: {
    age_02?: string;
    age_04?: string;
    age_06?: string;
    age_08?: string;
    age_10?: string;
    age_12?: string;
    age_14?: string;
    age_15?: string;
    age_16?: string;
    age_17?: string;
    age_18?: string;
    age_19?: string;
    age_20?: string;
    age_21?: string;
  };
  who_are_you: string;
  emotional_barometer: string;
  anamnesis: string;
  htp: {
    sun: string;
    house: string;
    tree: string;
    ball: string;
    person: string;
    details: string;
  };
  recommendations: string;
  defined_demand: string;
  therapeutic_program: string;
}

export const DEFAULT_CLINICAL_EVALUATION_TEMPLATE = `*LINHA DO TEMPO 
02 anos:   
04 anos:  
06 anos:  
08 anos:  
10 anos:  
12 anos:  
14 anos:  
15 anos: 
16 anos:  
17 anos:  
18 anos: 
19 anos:
20 anos: 
21 anos: 

_____________________________
*QUEM É VOCÊ?
-

_____________________________
*BARÔMETRO EMOCIONAL


_____________________________
*ANAMNESE
- 
- 
- 

_____________________________
*HTP
Sol: 
Casa: 
Árvore:  
Bola: 
Pessoa:  

Avaliação e detalhes: 


_____________________________
RECOMENDAÇÕES



_____________________________
DEMANDA DEFINIDA


_____________________________
PROGRAMA TERAPÊUTICO ESTABELECIDO`;

export const TIMELINE_AGES = [
  { key: 'age_02', label: '02 anos' },
  { key: 'age_04', label: '04 anos' },
  { key: 'age_06', label: '06 anos' },
  { key: 'age_08', label: '08 anos' },
  { key: 'age_10', label: '10 anos' },
  { key: 'age_12', label: '12 anos' },
  { key: 'age_14', label: '14 anos' },
  { key: 'age_15', label: '15 anos' },
  { key: 'age_16', label: '16 anos' },
  { key: 'age_17', label: '17 anos' },
  { key: 'age_18', label: '18 anos' },
  { key: 'age_19', label: '19 anos' },
  { key: 'age_20', label: '20 anos' },
  { key: 'age_21', label: '21 anos' },
] as const;

export function formatClinicalEvaluation(data: ClinicalEvaluationData): string {
  const t: Partial<ClinicalEvaluationData['timeline']> = data.timeline || {};
  const h: Partial<ClinicalEvaluationData['htp']> = data.htp || {};

  return `*LINHA DO TEMPO 
02 anos: ${t.age_02 || ''}
04 anos: ${t.age_04 || ''}
06 anos: ${t.age_06 || ''}
08 anos: ${t.age_08 || ''}
10 anos: ${t.age_10 || ''}
12 anos: ${t.age_12 || ''}
14 anos: ${t.age_14 || ''}
15 anos: ${t.age_15 || ''}
16 anos: ${t.age_16 || ''}
17 anos: ${t.age_17 || ''}
18 anos: ${t.age_18 || ''}
19 anos: ${t.age_19 || ''}
20 anos: ${t.age_20 || ''}
21 anos: ${t.age_21 || ''}

_____________________________
*QUEM É VOCÊ?
${data.who_are_you || '-'}

_____________________________
*BARÔMETRO EMOCIONAL
${data.emotional_barometer || ''}

_____________________________
*ANAMNESE
${data.anamnesis || '-'}

_____________________________
*HTP
Sol: ${h.sun || ''}
Casa: ${h.house || ''}
Árvore: ${h.tree || ''}
Bola: ${h.ball || ''}
Pessoa: ${h.person || ''}

Avaliação e detalhes: 
${h.details || ''}

_____________________________
RECOMENDAÇÕES
${data.recommendations || ''}

_____________________________
DEMANDA DEFINIDA
${data.defined_demand || ''}

_____________________________
PROGRAMA TERAPÊUTICO ESTABELECIDO
${data.therapeutic_program || ''}`;
}

export function createEmptyEvaluation(): ClinicalEvaluationData {
  return {
    timeline: {
      age_02: '',
      age_04: '',
      age_06: '',
      age_08: '',
      age_10: '',
      age_12: '',
      age_14: '',
      age_15: '',
      age_16: '',
      age_17: '',
      age_18: '',
      age_19: '',
      age_20: '',
      age_21: '',
    },
    who_are_you: '',
    emotional_barometer: '',
    anamnesis: '',
    htp: {
      sun: '',
      house: '',
      tree: '',
      ball: '',
      person: '',
      details: '',
    },
    recommendations: '',
    defined_demand: '',
    therapeutic_program: '',
  };
}
