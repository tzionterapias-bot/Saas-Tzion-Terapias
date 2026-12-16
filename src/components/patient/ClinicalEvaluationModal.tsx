import React, { useState, useEffect } from 'react';
import { 
  X, Save, FileText, CheckCircle2, Copy, Sparkles, 
  Clock, User, Heart, ClipboardList, Eye, ArrowRight, Loader2, Check 
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/contexts/AuthContext';
import { 
  ClinicalEvaluationData, 
  TIMELINE_AGES, 
  formatClinicalEvaluation, 
  createEmptyEvaluation 
} from '@/src/utils/clinicalEvaluation';
import {
  DEFAULT_ANAMNESIS_FIELDS,
  extractPart1Responses,
  pickPatientAnamnesisTemplate
} from '@/src/utils/anamnesisDefaults';

interface ClinicalEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: string;
  patientName: string;
  onApplyToNotes?: (formattedText: string) => void;
  onSaved?: () => void;
}

export default function ClinicalEvaluationModal({
  isOpen,
  onClose,
  patientId,
  patientName,
  onApplyToNotes,
  onSaved
}: ClinicalEvaluationModalProps) {
  const { user } = useAuth();
  const [data, setData] = useState<ClinicalEvaluationData>(createEmptyEvaluation());
  const [activeTab, setActiveTab] = useState<'timeline' | 'profile' | 'anamnesis' | 'htp' | 'plan' | 'part1'>('timeline');
  const [part1Data, setPart1Data] = useState<{ fields: any[]; responses: Record<string, any>; complaint: string; submittedAt?: string }>({
    fields: DEFAULT_ANAMNESIS_FIELDS,
    responses: {},
    complaint: ''
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [copied, setCopied] = useState(false);
  const [recordId, setRecordId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && patientId) {
      loadPatientEvaluation();
    }
  }, [isOpen, patientId]);

  const loadPatientEvaluation = async () => {
    try {
      setLoading(true);
      const [{ data: ana, error }, { data: tmpls }] = await Promise.all([
        supabase.from('patient_anamnesis').select('*').eq('patient_id', patientId).maybeSingle(),
        supabase.from('clinical_templates').select('*').eq('category', 'anamnesis').eq('active', true).order('created_at', { ascending: false })
      ]);

      const pickedTmpl = pickPatientAnamnesisTemplate(tmpls);
      const part1Fields = pickedTmpl?.fields?.length ? pickedTmpl.fields : DEFAULT_ANAMNESIS_FIELDS;

      if (!error && ana) {
        setRecordId(ana.id);
        setPart1Data({
          fields: part1Fields,
          responses: extractPart1Responses(ana.responses),
          complaint: ana.complaint || '',
          submittedAt: ana.responses?.part1_submitted_at || ana.created_at
        });

        const savedEval = ana.responses?.clinical_evaluation;
        if (savedEval) {
          setData({
            timeline: { ...createEmptyEvaluation().timeline, ...(savedEval.timeline || {}) },
            who_are_you: savedEval.who_are_you || '',
            emotional_barometer: savedEval.emotional_barometer || '',
            anamnesis: savedEval.anamnesis || ana.complaint || '',
            htp: { ...createEmptyEvaluation().htp, ...(savedEval.htp || {}) },
            recommendations: savedEval.recommendations || '',
            defined_demand: savedEval.defined_demand || '',
            therapeutic_program: savedEval.therapeutic_program || '',
          });
        } else if (ana.complaint) {
          setData(prev => ({ ...createEmptyEvaluation(), anamnesis: ana.complaint }));
        } else {
          setData(createEmptyEvaluation());
        }
      } else {
        setRecordId(null);
        setPart1Data({ fields: part1Fields, responses: {}, complaint: '' });
        setData(createEmptyEvaluation());
      }
    } catch (err) {
      console.error('Erro ao carregar avaliação clínica:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveToRecord = async () => {
    try {
      setSaving(true);
      const formatted = formatClinicalEvaluation(data);

      const { data: existing } = await supabase
        .from('patient_anamnesis')
        .select('id, responses, complaint')
        .eq('patient_id', patientId)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const newResponses = {
        ...(existing?.responses || {}),
        clinical_evaluation: data,
        formatted_evaluation: formatted,
        last_updated_at: nowIso,
        part2_completed_at: nowIso,
        part2_therapist_name: user?.name || 'Terapeuta'
      };

      if (existing?.id) {
        const { error } = await supabase
          .from('patient_anamnesis')
          .update({
            responses: newResponses,
            complaint: existing.complaint || data.anamnesis || data.defined_demand || 'Avaliação Clínica',
            updated_at: nowIso
          })
          .eq('id', existing.id);
        if (error) throw error;
        setRecordId(existing.id);
      } else {
        const { data: inserted, error } = await supabase
          .from('patient_anamnesis')
          .insert([{
            patient_id: patientId,
            responses: newResponses,
            complaint: data.anamnesis || data.defined_demand || 'Avaliação Clínica',
            updated_at: nowIso
          }])
          .select()
          .single();
        if (error) throw error;
        if (inserted) setRecordId(inserted.id);
      }

      setSavedSuccess(true);
      onSaved?.();
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error('Erro ao salvar avaliação:', err);
      alert('Erro ao salvar no prontuário. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyToSession = () => {
    const formatted = formatClinicalEvaluation(data);
    if (onApplyToNotes) {
      onApplyToNotes(formatted);
    }
    // Also save in background
    handleSaveToRecord();
    onClose();
  };

  const handleCopy = () => {
    const formatted = formatClinicalEvaluation(data);
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[110] flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-[2.5rem] w-full max-w-4xl shadow-2xl border border-slate-100 flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Header */}
        <div className="p-6 sm:p-8 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-50 via-white to-indigo-50/40">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg shadow-indigo-200">
              <ClipboardList className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">2ª Parte: Entrevista Pessoal & Avaliação</h3>
                <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-700 text-[10px] font-black uppercase rounded-full">Exclusivo Terapeuta</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 font-medium">
                Paciente: <strong className="text-slate-800">{patientName}</strong> • Preenchimento em entrevista pessoal (complemento da 1ª parte)
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="p-2.5 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-all border border-transparent hover:border-slate-200"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-100 bg-slate-50/60 px-6 py-2.5 gap-2 overflow-x-auto custom-scrollbar shrink-0">
          {[
            { id: 'timeline', label: 'Linha do Tempo', icon: Clock },
            { id: 'profile', label: 'Quem é Você / Barômetro', icon: User },
            { id: 'anamnesis', label: 'Anamnese (Entrevista)', icon: FileText },
            { id: 'htp', label: 'Teste HTP', icon: Sparkles },
            { id: 'plan', label: 'Demanda & Programa', icon: CheckCircle2 },
            { id: 'part1', label: 'Ver 1ª Parte (Paciente)', icon: Eye },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer",
                  isActive 
                    ? "bg-white text-indigo-600 shadow-sm border border-slate-200/80" 
                    : "text-slate-500 hover:text-slate-700 hover:bg-white/50"
                )}
              >
                <Icon className={cn("w-3.5 h-3.5", isActive ? "text-indigo-600" : "text-slate-400")} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 overflow-y-auto custom-scrollbar flex-1 space-y-6">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
              <p className="text-xs text-slate-400 font-bold">Carregando prontuário do paciente...</p>
            </div>
          ) : (
            <>
              {/* ABA 1: LINHA DO TEMPO */}
              {activeTab === 'timeline' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="p-4 bg-indigo-50/60 border border-indigo-100 rounded-2xl flex items-start gap-3">
                    <Clock className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-black text-indigo-950 text-sm">Linha do Tempo do Paciente</h4>
                      <p className="text-xs text-indigo-800/80 leading-relaxed">
                        Registre marcos, traumas, mudanças ou eventos significativos vivenciados em cada fase da idade cronológica.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {TIMELINE_AGES.map(age => {
                      const val = data.timeline[age.key as keyof typeof data.timeline] || '';
                      return (
                        <div key={age.key} className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 focus-within:bg-white focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/10 transition-all">
                          <label className="text-[10px] font-black text-indigo-700 uppercase tracking-widest flex items-center gap-1.5 mb-1.5">
                            <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                            {age.label}
                          </label>
                          <input
                            type="text"
                            value={val}
                            onChange={(e) => setData({
                              ...data,
                              timeline: { ...data.timeline, [age.key]: e.target.value }
                            })}
                            placeholder="Acontecimento / relato..."
                            className="w-full bg-transparent border-0 outline-none text-xs font-semibold text-slate-800 placeholder:text-slate-300"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ABA 2: QUEM É VOCÊ? & BARÔMETRO EMOCIONAL */}
              {activeTab === 'profile' && (
                <div className="space-y-6 animate-in fade-in duration-200">
                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                      <User className="w-4 h-4 text-indigo-600" /> *QUEM É VOCÊ?
                    </label>
                    <p className="text-[11px] text-slate-400 font-medium">Autodefinição do paciente, identidade, percepção de si mesmo e valores centrais.</p>
                    <textarea
                      rows={4}
                      value={data.who_are_you}
                      onChange={(e) => setData({ ...data, who_are_you: e.target.value })}
                      placeholder="Descreva como o paciente se define, sua personalidade, papéis e autopercepção..."
                      className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-2 pt-4 border-t border-slate-100">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                      <Heart className="w-4 h-4 text-rose-500" /> *BARÔMETRO EMOCIONAL
                    </label>
                    <p className="text-[11px] text-slate-400 font-medium">Estado emocional predominante, oscilações de humor, nível de tensão e regulação afetiva.</p>
                    <textarea
                      rows={4}
                      value={data.emotional_barometer}
                      onChange={(e) => setData({ ...data, emotional_barometer: e.target.value })}
                      placeholder="Identifique as emoções ativas: medo, raiva, tristeza, serenidade, sobrecarga, etc..."
                      className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              )}

              {/* ABA 3: ANAMNESE */}
              {activeTab === 'anamnesis' && (
                <div className="space-y-4 animate-in fade-in duration-200">
                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-indigo-600" /> *ANAMNESE & HISTÓRICO CLÍNICO
                    </label>
                    <p className="text-[11px] text-slate-400 font-medium">Queixas principais, histórico de sintomas, hábitos, saúde e relatos relevantes.</p>
                    <textarea
                      rows={10}
                      value={data.anamnesis}
                      onChange={(e) => setData({ ...data, anamnesis: e.target.value })}
                      placeholder="- Queixa principal&#10;- Histórico familiar&#10;- Sintomas físicos ou emocionais&#10;- Medicações ou tratamentos anteriores"
                      className="w-full p-5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 leading-relaxed font-mono"
                    />
                  </div>
                </div>
              )}

              {/* ABA 4: TESTE HTP */}
              {activeTab === 'htp' && (
                <div className="space-y-6 animate-in fade-in duration-200">
                  <div className="p-4 bg-amber-50/60 border border-amber-100 rounded-2xl flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-black text-amber-950 text-sm">Teste Projetivo HTP (House-Tree-Person + Sol & Bola)</h4>
                      <p className="text-xs text-amber-900/80 leading-relaxed">
                        Análise simbólica dos elementos gráficos expressos pelo interagente durante a avaliação.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <label className="text-xs font-black text-amber-600 uppercase tracking-wider">☀️ Sol</label>
                      <input
                        type="text"
                        value={data.htp.sun}
                        onChange={(e) => setData({ ...data, htp: { ...data.htp, sun: e.target.value } })}
                        placeholder="Posição, raios, expressão..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <label className="text-xs font-black text-indigo-600 uppercase tracking-wider">🏠 Casa</label>
                      <input
                        type="text"
                        value={data.htp.house}
                        onChange={(e) => setData({ ...data, htp: { ...data.htp, house: e.target.value } })}
                        placeholder="Portas, janelas, teto, acesso..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <label className="text-xs font-black text-emerald-600 uppercase tracking-wider">🌳 Árvore</label>
                      <input
                        type="text"
                        value={data.htp.tree}
                        onChange={(e) => setData({ ...data, htp: { ...data.htp, tree: e.target.value } })}
                        placeholder="Raízes, tronco, copa, frutos..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <label className="text-xs font-black text-blue-600 uppercase tracking-wider">⚽ Bola</label>
                      <input
                        type="text"
                        value={data.htp.ball}
                        onChange={(e) => setData({ ...data, htp: { ...data.htp, ball: e.target.value } })}
                        placeholder="Movimento, posição, interação..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="space-y-1.5 p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
                      <label className="text-xs font-black text-purple-600 uppercase tracking-wider">👤 Pessoa</label>
                      <input
                        type="text"
                        value={data.htp.person}
                        onChange={(e) => setData({ ...data, htp: { ...data.htp, person: e.target.value } })}
                        placeholder="Traços, expressão, postura..."
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider">Avaliação e Detalhes Gerais do HTP</label>
                    <textarea
                      rows={4}
                      value={data.htp.details}
                      onChange={(e) => setData({ ...data, htp: { ...data.htp, details: e.target.value } })}
                      placeholder="Conclusão projetiva, consistência dos traços, proporções e insights interpretativos..."
                      className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              )}

              {/* ABA 5: DEMANDA, RECOMENDAÇÕES E PROGRAMA */}
              {activeTab === 'plan' && (
                <div className="space-y-6 animate-in fade-in duration-200">
                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-2">
                      💡 RECOMENDAÇÕES
                    </label>
                    <textarea
                      rows={3}
                      value={data.recommendations}
                      onChange={(e) => setData({ ...data, recommendations: e.target.value })}
                      placeholder="Orientações de rotina, higiene do sono, encaminhamentos médicos ou complementares..."
                      className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-black text-indigo-700 uppercase tracking-wider flex items-center gap-2">
                      🎯 DEMANDA DEFINIDA
                    </label>
                    <textarea
                      rows={3}
                      value={data.defined_demand}
                      onChange={(e) => setData({ ...data, defined_demand: e.target.value })}
                      placeholder="Foco central de intervenção acordado para o tratamento..."
                      className="w-full p-4 bg-indigo-50/40 border border-indigo-200 rounded-2xl text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-black text-emerald-700 uppercase tracking-wider flex items-center gap-2">
                      🗺️ PROGRAMA TERAPÊUTICO ESTABELECIDO
                    </label>
                    <textarea
                      rows={4}
                      value={data.therapeutic_program}
                      onChange={(e) => setData({ ...data, therapeutic_program: e.target.value })}
                      placeholder="Metodologias aplicadas, quantidade estimada de sessões e etapas do tratamento..."
                      className="w-full p-4 bg-emerald-50/40 border border-emerald-200 rounded-2xl text-sm font-semibold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}

              {/* ABA 6: CONSULTA À 1ª PARTE (PREENCHIDA PELO PACIENTE) */}
              {activeTab === 'part1' && (
                <div className="space-y-5 animate-in fade-in duration-200">
                  <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl flex items-start gap-3">
                    <Eye className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-black text-amber-950 text-sm">1ª Parte — Ficha Inicial do Paciente (Somente Consulta)</h4>
                      <p className="text-xs text-amber-800/90 leading-relaxed">
                        Respostas enviadas pelo paciente antes da consulta. Esta triagem inicial não conta como avaliação clínica completa — utilize como referência na entrevista pessoal.
                      </p>
                    </div>
                  </div>
                  {Object.keys(part1Data.responses).length === 0 && !part1Data.complaint ? (
                    <div className="py-10 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-400 text-sm font-medium">
                      O paciente ainda não preencheu a 1ª parte da anamnese.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {part1Data.fields.map((f: any) => {
                        const ans = part1Data.responses[f.id];
                        if (ans === undefined || ans === null || String(ans).trim() === '') return null;
                        return (
                          <div key={f.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-1">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{f.label}</p>
                            <p className="text-sm font-semibold text-slate-800 whitespace-pre-wrap">{String(ans)}</p>
                          </div>
                        );
                      })}
                      {part1Data.complaint && Object.keys(part1Data.responses).length === 0 && (
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-1 md:col-span-2">
                          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Queixa Principal (1ª Parte)</p>
                          <p className="text-sm font-semibold text-slate-800 whitespace-pre-wrap">{part1Data.complaint}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-6 sm:p-8 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition-all flex items-center gap-1.5 active:scale-95 shadow-sm"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado!' : 'Copiar Texto'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveToRecord}
              disabled={saving}
              className={cn(
                "px-5 py-3 rounded-2xl text-xs font-black transition-all flex items-center gap-2 shadow-sm cursor-pointer active:scale-95",
                savedSuccess 
                  ? "bg-emerald-600 text-white" 
                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
              )}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : savedSuccess ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              <span>{savedSuccess ? 'Salvo no Prontuário!' : 'Salvar no Prontuário'}</span>
            </button>

            {onApplyToNotes && (
              <button
                type="button"
                onClick={handleApplyToSession}
                className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black transition-all flex items-center gap-2 shadow-lg shadow-indigo-200 active:scale-95 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>Inserir no Atendimento da Sessão</span>
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
