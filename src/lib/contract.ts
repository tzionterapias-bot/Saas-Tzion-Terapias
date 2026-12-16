const UNIDADES = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

export function numberToWords(n: number): string {
  if (!n || isNaN(n) || n <= 0) return 'zero';
  const num = Math.floor(n);
  if (num === 100) return 'cem';
  if (num < 20) return UNIDADES[num];
  if (num < 100) {
    const d = Math.floor(num / 10);
    const u = num % 10;
    return u > 0 ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d];
  }
  if (num < 1000) {
    const c = Math.floor(num / 100);
    const rest = num % 100;
    return rest > 0 ? `${CENTENAS[c]} e ${numberToWords(rest)}` : CENTENAS[c];
  }
  if (num < 1000000) {
    const mil = Math.floor(num / 1000);
    const rest = num % 1000;
    const milStr = mil === 1 ? 'mil' : `${numberToWords(mil)} mil`;
    return rest > 0 ? `${milStr}${rest < 100 || rest % 100 === 0 ? ' e ' : ' '}${numberToWords(rest)}` : milStr;
  }
  return String(num);
}

export function moneyToWords(value: number): string {
  if (!value || isNaN(value) || value <= 0) return 'zero reais';
  const integerPart = Math.floor(value);
  const cents = Math.round((value - integerPart) * 100);

  let result = '';
  if (integerPart > 0) {
    const words = numberToWords(integerPart);
    result += `${words} ${integerPart === 1 ? 'real' : 'reais'}`;
  }

  if (cents > 0) {
    const centsWords = numberToWords(cents);
    if (result) result += ' e ';
    result += `${centsWords} ${cents === 1 ? 'centavo' : 'centavos'}`;
  }

  return result || 'zero reais';
}

export const CLINIC_ADDRESS_DEFAULT = 'Av. Marginal Neblina, Neblina Shopping, 2º andar - Araguaína - TO';

export const DEFAULT_CONTRACT_TEMPLATE = `TERMO DE COMPROMISSO DE ATENDIMENTO TERAPÊUTICO

**Interagente:** {{nome_paciente}}
**Responsável(is):** {{responsavel_nome}}

**1. Das partes**
As partes identificadas, de um lado a **TZION TERAPIAS INTEGRATIVAS**, com CNPJ **62.422.179/0001-22**, com atendimento na Av. Marginal Neblina, Neblina Shopping, 2º andar - Araguaína - TO; neste ato representada pelo terapeuta **Marcos Dany Teixeira Magalhães** com registro profissional **CRTH-BR 6793**, inscrito no CPF Nº **011.533.991-48**, e de outro lado o(a) Sr(a) **{{nome_contratante}}**, inscrito(a) no CPF sob o número **{{cpf_contratante}}**, firmam entre si o presente **TERMO DE COMPROMISSO** de Atendimento Terapêutico Integrativo, para o cliente **{{nome_paciente}}**.

**2. Atendimento**
Cada atendimento terapêutico terá a duração de 50 minutos em média, sendo realizado em horário combinado, na **TZION TERAPIAS INTEGRATIVAS**, com CNPJ **62.422.179/0001-22**, com atendimento na Av. Marginal Neblina, Neblina Shopping, 2º andar - Araguaína - TO; neste ato representada pelo terapeuta: **{{nome_terapeuta}}** (Registro: **{{registro_terapeuta}}**) para a realização de terapias: **{{nome_terapia}}**, sendo o mesmo habilitado, capacitado e portador de registro profissional emitido pela ABRATH, Associação Brasileira dos Terapeutas Holísticos; estando o terapeuta à disposição do cliente no período ajustado entre as partes. Não será possível estender o horário para além do previsto, mesmo em caso de atraso do cliente.

**3. Sigilo**
O terapeuta respeitará o sigilo profissional a fim de proteger, por meio da confiabilidade, a intimidade do paciente, grupos ou organizações, a que tenha acesso no exercício profissional.

**4. Duração da Terapia**
A duração do programa terapêutico será de **{{quantidade_sessoes}} sessões**, com foco na demanda estabelecida na consulta de avaliação e anamnese; podendo se estender por mais {{extensao_sessoes}} sessões, sem ônus para o cliente. Concluído o processo, uma nova demanda exigirá uma nova consulta e um novo pacote de atendimento terapêutico.

**5. Dia e Horário**
Os dias e horários dos atendimentos serão acordados entre as partes. As sessões ajustadas em pacote poderão ser agendadas mensalmente; e a cada sessão para as sessões individuais.

**6. Honorários**
O pacote ajustado é de **{{quantidade_sessoes}} ({{quantidade_sessoes_extenso}}) sessões** no valor total de **{{valor_total}} ({{valor_total_extenso}})**. O pagamento será feito em dinheiro, cartão de crédito ou débito, ou transferência bancária; pagos no ato da contratação dos serviços terapêuticos.

**7. Desmarcações ou mudanças de horário**
As desmarcações deverão ser feitas com antecedência de, no mínimo, 3 horas. O terapeuta deverá ser avisado no caso de imprevistos que impeçam o comparecimento do cliente. Mudanças de horário só serão possíveis quando houver disponibilidade em agenda. As sessões não comparecidas e não justificadas em tempo hábil serão consideradas realizadas.

**8. Faltas**
Sessões em que o cliente não comparecer serão cobradas normalmente. A partir de três (03) faltas consecutivas, sem aviso, durante o tratamento, o atendimento será considerado interrompido e o cliente poderá perder sua vaga preferencial de horário.

**9. Das Sessões On-Line**
As Sessões online acontecem pelas plataformas de videoconferência (ex: MEET). A secretaria fará o teste antecipado para conexão e acesso. Será respeitado o horário estabelecido para o atendimento. O equipamento deverá estar carregado e com condições de suportar a videoconferência durante toda a sessão. O cliente deverá estar em um ambiente que lhe proporcione absoluta privacidade, tranquilidade e silêncio.

**10. Transferência de Titularidade no Atendimento Terapêutico**
O atendimento terapêutico programado é pessoal e intransferível. Em hipótese alguma será permitida a transferência de um pacote pago a outra pessoa; excetua-se o caso de Terapia de Casais.

**11. O controle de Atendimento Terapêutico**
Para o atendimento presencial, o Controle de Atendimento Terapêutico, devidamente assinado, é parte integrante deste termo de compromisso. Nos atendimentos online, uma mensagem de confirmação servirá como comprovação da realização da sessão.

**12. Terapia com menores**
As terapias com menores somente serão realizadas com o devido acompanhamento dos pais ou de uma pessoa responsável, que após o atendimento receberão a devolutiva do acompanhamento ou terapia aplicados.

**13. Quanto a acompanhamento psiquiátrico e medicação**
O acompanhamento terapêutico não substitui acompanhamento psiquiátrico e nem a administração medicamentosa administrada sob orientação médica. A suspensão ou uso irregular ou indevido da medicação por deliberação espontânea do paciente não configura responsabilidade do terapeuta sob nenhuma hipótese.

**14. Do resultado Proposto**
Nem o Contratante pode exigir e nem o Contratado pode garantir que o tratamento tenha 100% (cem por cento) de eficácia. Esta possibilidade poderá acontecer, todavia ela é imprevisível, pois depende das ferramentas aplicadas pelo terapeuta e do comportamento e atitudes de mudança da pessoa terapeutizada; portanto o resultado transcende a responsabilidade exclusiva do terapeuta, uma vez que ele é apenas a parte orientadora do processo.

**15. Das devoluções de valores**
Em casos de insatisfação quanto às consultas e sessões e possíveis devoluções de valores, fica estabelecido que será necessária manifestação das partes até a **SEGUNDA SESSÃO TERAPÊUTICA**, descontados os respectivos custos operacionais referentes a despesas operacionais, taxa da máquina de cartão de crédito e/ou débito, locação de salas e demais despesas adicionais.

**16. De demandas e desacordos**
As partes aqui qualificadas, de comum acordo, decidem desde agora que toda e qualquer controvérsia que venha a existir em relação à execução do presente Termo de Compromisso será decidida pelo Sistema de Arbitragem nos termos da Lei Federal 13.129/15.

E por estarem justas e contratadas as partes, assinam o presente instrumento particular.

**Araguaína - TO, {{data_atual}}**`;

export function parseContractPrice(val: any): number {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  const str = String(val).replace(/[^\d.,]/g, '').trim();
  if (!str) return 0;
  if (str.includes(',')) {
    // Formato brasileiro: 1.500,00 ou 1500,00
    return parseFloat(str.replace(/\./g, '').replace(',', '.')) || 0;
  }
  // Formato com pontos de milhar sem vírgula (ex: 1.500 ou 7.200)
  if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
    return parseFloat(str.replace(/\./g, '')) || 0;
  }
  return parseFloat(str) || 0;
}

export function fillContractTemplate(template: string, data: {
  patient?: any;
  package?: any;
  therapist?: any;
}) {
  const patient = data.patient || {};
  const pkg = data.package || {};
  const therapist = data.therapist || {};

  const today = new Date();
  const dateFormatted = today.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

  const totalSessions = Number(pkg?.total_sessions || pkg?.sessions || 1);
  const extraSessions = Number(pkg?.extension_sessions || pkg?.bonus_sessions || 0);

  const rawPrice = pkg?.price ?? pkg?.total_price ?? pkg?.value ?? pkg?.amount ?? pkg?.services?.price ?? 0;
  const priceVal = parseContractPrice(rawPrice);
  const priceFormatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(priceVal);

  const contractingName = patient.guardian_name?.trim() || patient.name?.trim() || '____________________';
  const contractingCpf = (patient.guardian_name?.trim() ? (patient.guardian_cpf || patient.cpf) : patient.cpf)?.trim() || '____________________';

  const fullAddress = [
    patient.address,
    patient.address_number ? `nº ${patient.address_number}` : '',
    patient.neighborhood,
    patient.city,
    patient.state
  ].filter(Boolean).join(', ') || '____________________';

  const replacements: Record<string, string> = {
    nome_paciente: patient.name || '____________________',
    interagente: patient.name || '____________________',
    nome: patient.name || '____________________',
    cpf_paciente: patient.cpf || '____________________',
    cpf: patient.cpf || '____________________',
    cpf_contratante: contractingCpf,
    nome_contratante: contractingName,
    responsavel_nome: contractingName,
    nome_responsavel: contractingName,
    responsavel_cpf: patient.guardian_cpf || patient.cpf || '____________________',
    cpf_responsavel: patient.guardian_cpf || patient.cpf || '____________________',

    profissao: patient.profession || '____________________',
    estado_civil: patient.marital_status || '____________________',
    endereco_completo: fullAddress,
    endereco_clinica: CLINIC_ADDRESS_DEFAULT,
    telefone_paciente: patient.phone || '____________________',
    telefone: patient.phone || '____________________',

    nome_terapeuta: therapist.name || pkg.therapist_name || 'Marcos Dany Teixeira Magalhães',
    registro_terapeuta: therapist.professional_registration || 'CRTH-BR 6793',
    nome_terapia: pkg.service_name || pkg.services?.name || pkg.title || 'Terapias Integrativas',

    quantidade_sessoes: String(totalSessions),
    quantidade_sessoes_extenso: numberToWords(totalSessions),
    extensao_sessoes: String(extraSessions),
    valor_total: priceFormatted,
    valor_total_extenso: moneyToWords(priceVal),

    data_atual: dateFormatted,
    data: dateFormatted,
  };

  let result = template || DEFAULT_CONTRACT_TEMPLATE;

  // 1. Atualizar endereço antigo se persistido em templates do banco
  result = result
    .replace(/com\s+atendimento\s+[àa]\s+Rua\s+Princesa\s+Isabel[^\n;.]*/gi, `com atendimento na ${CLINIC_ADDRESS_DEFAULT}`)
    .replace(/Rua\s+Princesa\s+Isabel[,\s]+Qd\s+V\s+Lt-01[,\s]+segundo\s+andar\s*-\s*Setor\s+Santa\s+Helena[,\s]+em\s+Aragua[íi]na\s+TO/gi, CLINIC_ADDRESS_DEFAULT);

  // 2. Corrigir possível discrepância onde Cláusula 1 apontava {{cpf_paciente}} para o contratante
  result = result.replace(
    /(Sr\(a\)\s*\*{0,2}\{\{nome_contratante\}\}\*{0,2}[^,]*,\s*(?:inscrito\(a\)\s+no\s+)?CPF\s*(?:(?:N[º°]|sob\s+o\s+n[úu]mero)?\s*)\*{0,2})\{\{cpf_paciente\}\}/gi,
    '$1{{cpf_contratante}}'
  );

  // 3. Remover qualquer resquício antigo de tags de RG se o template customizado do banco ainda contiver
  result = result
    .replace(/com\s+Identidade\s+n[º°]\s*\{\{rg_paciente\}\}\s*expedido\s+por\s*\{\{orgao_emissor_rg\}\}\s*na\s+data\s*\{\{data_emissao_rg\}\}\s*e\s+CPF/gi, 'inscrito(a) no CPF')
    .replace(/com\s+Identidade\s+n[º°]\s*\{\{rg\}\}\s*expedido\s+por\s*\{\{orgao_emissor_rg\}\}\s*na\s+data\s*\{\{data_emissao_rg\}\}\s*e\s+CPF/gi, 'inscrito(a) no CPF');

  // 4. Substituição inteligente insensível a maiúsculas/minúsculas e tolerante a espaços extras
  for (const [key, val] of Object.entries(replacements)) {
    const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
    result = result.replace(pattern, val);
  }

  return result;
}
