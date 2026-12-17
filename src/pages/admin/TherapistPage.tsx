import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Calendar, Users, DollarSign, User, ClipboardList, 
  Clock, CheckCircle2, ChevronRight, Plus, Search,
  TrendingUp, Star, Award, Settings, Bell, MessageSquare, X, Save, FileText as FileIcon,
  Image as ImageIcon, MapPin, Video, MonitorSmartphone, Filter, History, Trash2, AlertCircle,
  Receipt, Percent, Loader2, Camera, PlayCircle, Lock, MoreHorizontal, CalendarOff, BanIcon, Sparkles
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { supabase } from '@/src/lib/supabase';
import PatientProfileModal from '@/src/components/patient/PatientProfileModal';
import ClinicalEvaluationModal from '@/src/components/patient/ClinicalEvaluationModal';
import SessionLogger from '@/src/components/dashboard/SessionLogger';
import { useAuth } from '@/src/contexts/AuthContext';
import { useActiveSession } from '@/src/contexts/ActiveSessionContext';
import { sendWhatsAppMessage } from '@/src/lib/whatsapp';
import { getSystemBaseUrl } from '@/src/utils/systemUrl';
import { playCheckinChime } from '@/src/lib/soundAlerts';
import { buildAppointmentLocationText, formatSessionBadgeLabel } from '@/src/utils/templateReplacer';
import { syncPackageUsage, syncPackageOnSessionCompletion } from '@/src/lib/packages';
import {
  DEFAULT_ANAMNESIS_FIELDS,
  extractPart1Responses,
  hasPart1Filled,
  hasPart2Filled,
  pickPatientAnamnesisTemplate
} from '@/src/utils/anamnesisDefaults';

export default function TherapistPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeSession, startActiveSession } = useActiveSession();
  const [activeTab, setActiveTab] = useState('agenda');
  const [loading, setLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  // Data States
  const [appointments, setAppointments] = useState<any[]>([]);
  const [appointmentsHistory, setAppointmentsHistory] = useState<any[]>([]);
  const [assignedPatients, setAssignedPatients] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [therapistPayments, setTherapistPayments] = useState<any[]>([]);
  const [currentTherapist, setCurrentTherapist] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [defaultTherapistId, setDefaultTherapistId] = useState<string>('');
  const [allTherapists, setAllTherapists] = useState<any[]>([]);
  const [patientAnamnesis, setPatientAnamnesis] = useState<any>(null);
  const [editAnamnesis, setEditAnamnesis] = useState({ complaint: '', family_history: '', lifestyle: '' });
  const [editResponses, setEditResponses] = useState<Record<string, any>>({});
  const [activeTemplate, setActiveTemplate] = useState<any>(null);
  const [isResponsible, setIsResponsible] = useState<boolean>(false);
  const [showClinicalEvalModal, setShowClinicalEvalModal] = useState<boolean>(false);
  const [showSessionLoggerModal, setShowSessionLoggerModal] = useState<boolean>(false);
  const [currentGoal, setCurrentGoal] = useState<any>(null);
  
  // Filter State
  const [periodFilter, setPeriodFilter] = useState('mes'); // 'mes', 'trimestre', 'ano'
  
  // Pagination & Filter States
  const [historyPage, setHistoryPage] = useState(1);
  const [patientsPage, setPatientsPage] = useState(1);
  const [patientsSearch, setPatientsSearch] = useState('');
  const [commissionsPage, setCommissionsPage] = useState(1);
  const [payoutsPage, setPayoutsPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const itemsPerPage = 10;

  useEffect(() => {
    setHistoryPage(1);
    setCommissionsPage(1);
    setPaymentsPage(1);
  }, [periodFilter]);

  useEffect(() => {
    setPatientsPage(1);
  }, [patientsSearch]);
  
  // Modals
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [patientRecords, setPatientRecords] = useState<any[]>([]);
  const [patientPackages, setPatientPackages] = useState<any[]>([]);
  const [newRecord, setNewRecord] = useState({ type: 'evolution', content: '' });
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [newApp, setNewApp] = useState({ patient_id: '', start_time: '', type: 'Presencial', room_id: '', session_category: 'sessao_avulsa', session_number: 1 });
  const [rooms, setRooms] = useState<any[]>([]);
  const [selectedDateAppointments, setSelectedDateAppointments] = useState<{date: Date, appts: any[]} | null>(null);

  // Schedule Blocks (Agenda Pessoal)
  const [scheduleBlocks, setScheduleBlocks] = useState<any[]>([]);
  const [showBlockCreateModal, setShowBlockCreateModal] = useState(false);
  const [savingBlock, setSavingBlock] = useState(false);
  const [newBlock, setNewBlock] = useState({
    date_start: '',
    time_start: '08:00',
    date_end: '',
    time_end: '18:00',
    reason: 'Indisponível',
    notes: '',
    all_day: false,
  });

  // Reschedule State
  const [reschedulingAppt, setReschedulingAppt] = useState<any | null>(null);
  const [rescheduleData, setRescheduleData] = useState({ date: '', time: '' });
  const [rescheduleSlots, setRescheduleSlots] = useState<string[]>([]);
  const [cancelConfirmationAppt, setCancelConfirmationAppt] = useState<any | null>(null);

  // Profile Modal State
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profilePatient, setProfilePatient] = useState<any>(null);
  const [isActiveTherapist, setIsActiveTherapist] = useState<boolean | null>(null);

  const fetchData = async (loadStatic = false) => {
    setLoading(true);
    try {
      let therapistId = defaultTherapistId;
      let therapistInfo = currentTherapist;

      // 1. Buscar obrigatoriamente se o usuário logado possui cadastro de terapeuta ATIVO
      let myTherapist = null;
      if (user?.id) {
        const { data } = await supabase
          .from('therapists')
          .select('id, name, user_id, active, commission_rate_clinic, commission_rate_self, photo_url, professional_registration, bio, specialties, attendance_modes')
          .eq('user_id', user.id)
          .eq('active', true)
          .maybeSingle();
        myTherapist = data;
      }

      if (!myTherapist) {
        // Usuário não possui perfil ativo de terapeuta -> Bloquear acesso total
        setIsActiveTherapist(false);
        setLoading(false);
        return;
      }

      setIsActiveTherapist(true);
      therapistId = myTherapist.id;
      therapistInfo = myTherapist;
      setDefaultTherapistId(myTherapist.id);
      setCurrentTherapist(myTherapist);

      // Se temos o ID do terapeuta, mas os detalhes dele não estão carregados
      if (therapistId && (!therapistInfo || !therapistInfo.bio)) {
        const { data: tFull } = await supabase
          .from('therapists')
          .select('id, name, user_id, commission_rate_clinic, commission_rate_self, photo_url, professional_registration, bio, specialties, attendance_modes')
          .eq('id', therapistId)
          .maybeSingle();
        if (tFull) {
          therapistInfo = tFull;
          setCurrentTherapist(tFull);
        }
      }

      if (!therapistId) {
        setLoading(false);
        return;
      }

      // Restringir busca de appointments para os últimos 90 dias e próximos 90 dias
      const cutoffStart = new Date();
      cutoffStart.setDate(cutoffStart.getDate() - 90);
      const cutoffEnd = new Date();
      cutoffEnd.setDate(cutoffEnd.getDate() + 90);

      // Fetch schedule blocks
      const { data: blocksData } = await supabase
        .from('therapist_schedule_blocks')
        .select('*')
        .eq('therapist_id', therapistId)
        .gte('end_time', new Date().toISOString())
        .order('start_time');
      setScheduleBlocks(blocksData || []);

      const promises: Promise<any>[] = [
        Promise.resolve(supabase.from('appointments')
          .select('*, patients(name), rooms(id, name, color)')
          .eq('therapist_id', therapistId)
          .gte('start_time', cutoffStart.toISOString())
          .lte('start_time', cutoffEnd.toISOString())
          .order('start_time')),
        Promise.resolve({ data: [] }), // Removed failing supabase.from('commissions') query
        Promise.resolve(supabase.from('commission_payouts')
          .select('*')
          .eq('therapist_id', therapistId)
          .order('year', { ascending: false })
          .order('month', { ascending: false })),
        Promise.resolve(supabase.from('payments')
          .select('*, patients(name)')
          .eq('therapist_id', therapistId)
          .eq('type', 'income')
          .eq('status', 'paid')
          .order('created_at', { ascending: false })),
        Promise.resolve(supabase.from('therapist_goals')
          .select('*')
          .eq('therapist_id', therapistId)
          .eq('month', new Date().getMonth() + 1)
          .eq('year', new Date().getFullYear())
          .maybeSingle())
      ];

      if (loadStatic) {
        const fetchAllPatientsTherapist = async () => {
          let all: any[] = [];
          let from = 0;
          const step = 1000;
          while (true) {
            const { data, error } = await supabase
              .from('patients')
              .select('*')
              .order('name')
              .range(from, from + step - 1);
            if (error || !data || data.length === 0) break;
            all.push(...data);
            if (data.length < step) break;
            from += step;
          }
          return { data: all };
        };
        promises.push(fetchAllPatientsTherapist());
        promises.push(Promise.resolve(supabase.from('therapists').select('*').eq('id', therapistId).maybeSingle()));
        promises.push(Promise.resolve(supabase.from('rooms').select('id, name, color').eq('status', 'active')));
      }

      const results = await Promise.all(promises);
      const appRes = results[0];
      const comRes = results[1];
      const payoutsDataRes = results[2];
      const paymentsDataRes = results[3];
      const goalRes = results[4];

      if (loadStatic) {
        const patRes = results[5];
        const profRes = results[6];
        const roomsRes = results[7];

        const patList = patRes?.data || [];
        const apptPatientIds = new Set((appRes?.data || []).map((a: any) => a.patient_id).filter(Boolean));

        // Auto-heal: se algum paciente tem agendamento e ainda está com status 'lead', promove para 'Ativo'
        const leadsWithAppt = patList.filter((p: any) => apptPatientIds.has(p.id) && (p.status?.toLowerCase() === 'lead' || !p.status));
        if (leadsWithAppt.length > 0) {
          const leadIds = leadsWithAppt.map((p: any) => p.id);
          supabase.from('patients').update({ status: 'Ativo' }).in('id', leadIds).then(
            () => console.log('[PATIENT_SYNC] Pacientes promovidos para Ativo por possuírem agendamento:', leadIds),
            (err) => console.warn('[PATIENT_SYNC] Erro ao atualizar status:', err)
          );
        }

        if (user?.role === 'terapeuta' || therapistId) {
          const filteredPats = patList.filter((p: any) => {
            // Se o paciente possui agendamento com este terapeuta, SEMPRE exibe no quadro de pacientes e prontuário
            if (apptPatientIds.has(p.id)) return true;
            if (p.therapist_id === therapistId || p.responsible_therapist_id === therapistId) {
              return p.status?.toLowerCase() !== 'lead';
            }
            return false;
          });
          setAssignedPatients(filteredPats);
        } else {
          setAssignedPatients(patList.filter((p: any) => p.status?.toLowerCase() !== 'lead' || apptPatientIds.has(p.id)));
        }

        if (roomsRes?.data) setRooms(roomsRes.data);
        
        const pData = profRes?.data || {};
        if (therapistInfo) {
          if (!pData.id) pData.id = therapistId;
          if (!pData.name) pData.name = therapistInfo.name || '';
          if (!pData.photo_url) pData.photo_url = therapistInfo.photo_url || therapistInfo.avatar_url || '';
          if (!pData.registration_number) pData.registration_number = pData.professional_registration || therapistInfo.professional_registration || '';
          if (!pData.bio) pData.bio = pData.bio || therapistInfo.bio || '';
          if (!pData.specialties) pData.specialties = pData.specialties || therapistInfo.specialties || [];
          if (!pData.role) pData.role = (pData.specialties && pData.specialties[0]) || (therapistInfo.specialties && therapistInfo.specialties[0]) || pData.specialty || '';
          if (!pData.modality) pData.modality = (pData.attendance_modes && pData.attendance_modes[0]) || (therapistInfo.attendance_modes && therapistInfo.attendance_modes[0]) || 'ambos';
        }
        let wh = pData.working_hours;
        if (wh && typeof wh === 'object' && !Array.isArray(wh)) {
          if (wh.monday && typeof wh.monday === 'object' && !Array.isArray(wh.monday)) {
            const normalized: Record<string, string[]> = {
              "Segunda": [], "Terça": [], "Quarta": [], "Quinta": [], "Sexta": []
            };
            if (wh.monday?.active) normalized["Segunda"].push(`${wh.monday.start} às ${wh.monday.end}`);
            if (wh.tuesday?.active) normalized["Terça"].push(`${wh.tuesday.start} às ${wh.tuesday.end}`);
            if (wh.wednesday?.active) normalized["Quarta"].push(`${wh.wednesday.start} às ${wh.wednesday.end}`);
            if (wh.thursday?.active) normalized["Quinta"].push(`${wh.thursday.start} às ${wh.thursday.end}`);
            if (wh.friday?.active) normalized["Sexta"].push(`${wh.friday.start} às ${wh.friday.end}`);
            pData.working_hours = normalized;
          }
        }
        
        if (!pData.working_hours || typeof pData.working_hours !== 'object' || Array.isArray(pData.working_hours) || (!pData.working_hours['Segunda'] && !pData.working_hours['monday'])) {
          pData.working_hours = {
            "Segunda": ["08:00 às 12:00", "13:00 às 18:00"],
            "Terça": ["08:00 às 12:00", "13:00 às 18:00"],
            "Quarta": ["08:00 às 12:00", "13:00 às 18:00"],
            "Quinta": ["08:00 às 12:00", "13:00 às 18:00"],
            "Sexta": ["08:00 às 12:00", "13:00 às 18:00"]
          };
        }
        if (!pData.modality) pData.modality = 'ambos';
        setProfile(pData);
      }

      const allApps = appRes.data || [];
      const dToday = new Date();
      const localToday = `${dToday.getFullYear()}-${(dToday.getMonth() + 1).toString().padStart(2, '0')}-${dToday.getDate().toString().padStart(2, '0')}`;
      
      const todaysApps = allApps.filter(a => {
         const d = new Date(a.start_time);
         const localDate = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
         return localDate === localToday && a.status !== 'completed' && a.status !== 'cancelled';
      });
      
      const pastApps = allApps.filter(a => {
         const d = new Date(a.start_time);
         const localDate = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
         return localDate < localToday || (localDate === localToday && (a.status === 'completed' || a.status === 'cancelled'));
      });

      setAppointments(todaysApps);
      setAppointmentsHistory(pastApps);
      setCommissions(comRes.data || []);
      setPayouts(payoutsDataRes.data || []);
      setTherapistPayments(paymentsDataRes.data || []);
      setCurrentGoal(goalRes?.data || null);

    } catch (error) {
      console.error('Error fetching therapist data:', error);
    }
    setLoading(false);
  };

  // Carga inicial (estática e dinâmica)
  useEffect(() => {
    fetchData(true);
  }, [user]);

  // Realtime subscription para agendamentos do terapeuta
  useEffect(() => {
    if (!defaultTherapistId) return;

    const channel = supabase
      .channel(`therapist_appointments_${defaultTherapistId}`)
      .on(
        'postgres_changes',
        { 
          event: '*', 
          schema: 'public', 
          table: 'appointments', 
          filter: `therapist_id=eq.${defaultTherapistId}` 
        },
        (payload: any) => {
          if (payload.eventType === 'UPDATE' && payload.new?.status === 'arrived' && payload.old?.status !== 'arrived') {
            playCheckinChime();
            setToastMessage('🔔 Paciente acabou de fazer o check-in na recepção e está te aguardando!');
            setTimeout(() => setToastMessage(null), 5000);
          }
          fetchData(false);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [defaultTherapistId]);

  // Polling de backup a cada 90 segundos
  useEffect(() => {
    const interval = setInterval(() => {
      fetchData(false);
    }, 90000);
    return () => clearInterval(interval);
  }, [defaultTherapistId]);
  useEffect(() => {
    if (selectedPatient) {
      const fetchPatientDetails = async () => {
        const currentTherapistId = defaultTherapistId || profile?.id;
        
        // Terapeutas e administradores da clínica possuem acesso clínico completo ao prontuário
        let isResp = user?.role === 'admin' || user?.role === 'terapeuta';
        if (!isResp && currentTherapistId) {
          const { data: apptExists } = await supabase
            .from('appointments')
            .select('id')
            .eq('patient_id', selectedPatient.id)
            .eq('therapist_id', currentTherapistId)
            .limit(1)
            .maybeSingle();
          if (apptExists) {
            isResp = true;
          }
        }
        setIsResponsible(isResp);

        const [recordsRes, evoRes, pkgsRes, anamnesisRes] = await Promise.all([
          supabase.from('medical_records').select('*').eq('patient_id', selectedPatient.id).order('created_at', { ascending: false }),
          supabase.from('patient_evolutions').select('*').eq('patient_id', selectedPatient.id).order('created_at', { ascending: false }),
          supabase.from('patient_packages').select('*, services(name)').eq('patient_id', selectedPatient.id).eq('status', 'active'),
          supabase.from('patient_anamnesis').select('*').eq('patient_id', selectedPatient.id).maybeSingle()
        ]);
        
        const records = recordsRes.data || [];
        const evolutions = (evoRes.data || []).map((r: any) => ({
          id: `evo-${r.id}`,
          type: 'evolution',
          content: { text: r.notes || '(Sem anotações)' },
          created_at: r.created_at
        }));
        
        const combined = [...records, ...evolutions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setPatientRecords(combined);
        setPatientPackages(pkgsRes.data || []);
        
        const anaData = anamnesisRes?.data;
        setPatientAnamnesis(anaData || null);
        setEditAnamnesis({
          complaint: anaData?.complaint || '',
          family_history: anaData?.family_history || '',
          lifestyle: anaData?.lifestyle || '',
        });
        setEditResponses(extractPart1Responses(anaData?.responses));

        // Load appropriate template (1ª Parte - Paciente)
        let templateToLoad = null;
        if (anaData?.template_id) {
          const { data: tmpl } = await supabase.from('clinical_templates').select('*').eq('id', anaData.template_id).maybeSingle();
          if (tmpl && !String(tmpl.title || '').toLowerCase().includes('avaliação clínica')) {
            templateToLoad = tmpl;
          }
        }
        if (!templateToLoad) {
          const { data: activeTmpls } = await supabase
            .from('clinical_templates')
            .select('*')
            .eq('category', 'anamnesis')
            .eq('active', true)
            .order('created_at', { ascending: false });
          templateToLoad = pickPatientAnamnesisTemplate(activeTmpls);
        }
        setActiveTemplate(templateToLoad);
      };
      fetchPatientDetails();
    }
  }, [selectedPatient, defaultTherapistId, profile, user]);

  const handleSaveAnamnesis = async () => {
    if (!selectedPatient) return;
    setLoading(true);
    
    let comp = editAnamnesis.complaint;
    let fam = editAnamnesis.family_history;
    let life = editAnamnesis.lifestyle;

    if (activeTemplate && activeTemplate.fields) {
      activeTemplate.fields.forEach((f: any) => {
        const val = editResponses[f.id];
        if (val === undefined || val === null) return;
        
        const labelLower = f.label.toLowerCase();
        if (labelLower.includes('queixa') || labelLower.includes('motivo') || labelLower.includes('busca')) {
          comp = String(val);
        } else if (labelLower.includes('familiar') || labelLower.includes('família') || labelLower.includes('genograma')) {
          fam = String(val);
        } else if (labelLower.includes('estilo') || labelLower.includes('hábito') || labelLower.includes('rotina') || labelLower.includes('lifestyle')) {
          life = String(val);
        }
      });
    }

    const { data: existing } = await supabase
      .from('patient_anamnesis')
      .select('id, responses')
      .eq('patient_id', selectedPatient.id)
      .maybeSingle();
      
    const mergedResponses = {
      ...(existing?.responses && typeof existing.responses === 'object' ? existing.responses : {}),
      ...extractPart1Responses(editResponses),
    };

    let error;
    const payload = {
      patient_id: selectedPatient.id,
      template_id: activeTemplate?.id || null,
      responses: mergedResponses,
      complaint: comp,
      family_history: fam,
      lifestyle: life,
      updated_at: new Date().toISOString()
    };

    if (existing?.id) {
      const { error: err } = await supabase
        .from('patient_anamnesis')
        .update(payload)
        .eq('id', existing.id);
      error = err;
    } else {
      const { error: err } = await supabase
        .from('patient_anamnesis')
        .insert([payload]);
      error = err;
    }
    
    setLoading(false);
    if (!error) {
      setToastMessage('Anamnese salva com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
      
      const { data: ana } = await supabase.from('patient_anamnesis').select('*').eq('patient_id', selectedPatient.id).maybeSingle();
      setPatientAnamnesis(ana || null);
    } else {
      setToastMessage('Erro ao salvar anamnese.');
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const handleSendAnamnesisLink = async () => {
    if (!selectedPatient?.phone) {
      setToastMessage('Paciente não possui telefone cadastrado.');
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }
    const baseUrl = await getSystemBaseUrl();
    const link = `${baseUrl}/anamnese/${selectedPatient.anamnesis_token || selectedPatient.id}`;
    const firstName = selectedPatient.name.split(' ')[0] || 'Paciente';
    const msg = `[Ficha de Entrada - Tzion Terapias]\n\nOlá, *${firstName}*! ✨\n\nPor favor, preencha a sua Ficha de Anamnese antes da nossa próxima sessão. É bem rápido e nos ajuda a preparar o seu atendimento:\n\n🔗 ${link}\n\nQualquer dúvida, estamos à disposição! 💙`;
    
    setLoading(true);
    const sent = await sendWhatsAppMessage(selectedPatient.id, selectedPatient.phone, msg, 'anamnesis_invite');
    setLoading(false);
    if (sent) {
      setToastMessage('Link de anamnese enviado com sucesso via WhatsApp!');
    } else {
      setToastMessage('Erro ao enviar link via WhatsApp.');
    }
    setTimeout(() => setToastMessage(null), 3500);
  };
  const handleAddRecord = async () => {
    if (!selectedPatient || !newRecord.content) return;
    const { error } = await supabase.from('medical_records').insert([{
      patient_id: selectedPatient.id,
      therapist_id: profile?.id || '00000000-0000-0000-0000-000000000000',
      type: newRecord.type,
      content: { text: newRecord.content }
    }]);

    if (!error) {
      setNewRecord({ type: 'evolution', content: '' });
      // Refresh details
      const fetchPatientDetails = async () => {
        const [recordsRes, evoRes] = await Promise.all([
          supabase.from('medical_records').select('*').eq('patient_id', selectedPatient.id).order('created_at', { ascending: false }),
          supabase.from('patient_evolutions').select('*').eq('patient_id', selectedPatient.id).order('created_at', { ascending: false })
        ]);
        const records = recordsRes.data || [];
        const evolutions = (evoRes.data || []).map((r: any) => ({
          id: `evo-${r.id}`,
          type: 'evolution',
          content: { text: r.notes || '(Sem anotações)' },
          created_at: r.created_at
        }));
        const combined = [...records, ...evolutions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setPatientRecords(combined);
      };
      fetchPatientDetails();
      fetchData();
    }
  };

  // Calcula horários disponíveis no reagendamento do terapeuta
  useEffect(() => {
    if (rescheduleData.date && reschedulingAppt) {
        const allSlots = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
        const therapistId = defaultTherapistId || profile?.id || reschedulingAppt.therapist_id;
        
        const conflicts = [...appointments, ...appointmentsHistory].filter(a => {
            if (a.therapist_id !== therapistId) return false;
            if (a.status === 'cancelled') return false;
            if (a.id === reschedulingAppt.id) return false; // Ignora o próprio agendamento
            
            const d = new Date(a.start_time);
            const localDate = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
            return localDate === rescheduleData.date;
        });
        
        const freeSlots = allSlots.filter(slot => {
            const slotStart = new Date(`${rescheduleData.date}T${slot}:00`);
            const slotEnd = new Date(slotStart.getTime() + 60 * 60 * 1000);
            
            // Bloqueia horários passados se o dia for hoje
            const nowLocal = new Date();
            const todayLocal = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
            const isToday = rescheduleData.date === todayLocal;
            if (isToday && slotStart < nowLocal) {
                return false;
            }
            
            const hasOverlap = conflicts.some(a => {
                const aStart = new Date(a.start_time);
                const aEnd = a.end_time ? new Date(a.end_time) : new Date(aStart.getTime() + 60 * 60 * 1000);
                return aStart < slotEnd && aEnd > slotStart;
            });
            
            return !hasOverlap;
        });
        
        setRescheduleSlots(freeSlots);
    }
  }, [rescheduleData.date, reschedulingAppt, appointments, appointmentsHistory]);

  const handleCancelAppointment = (event: any) => {
     setCancelConfirmationAppt(event);
  };

  const executeCancelAppointment = async () => {
    if (!cancelConfirmationAppt) return;
    const event = cancelConfirmationAppt;
    const patientName = event.patients?.name || event.patient_name || 'Paciente';
    setCancelConfirmationAppt(null);

    try {
      setLoading(true);
      
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'cancelled' })
        .eq('id', event.id);

      if (error) throw error;

      if (event.package_id && event.status !== 'cancelled') {
        await syncPackageUsage(event.package_id, {
          delta: -1,
          serviceId: event.service_id || null
        });
      }

      // Busca contatos para enviar avisos
      const { data: patientData } = event.patient_id
        ? await supabase.from('patients').select('phone, name').eq('id', event.patient_id).maybeSingle()
        : { data: null };
      const { data: therapistData } = event.therapist_id
        ? await supabase.from('therapists').select('phone, name').eq('id', event.therapist_id).maybeSingle()
        : { data: null };
      const dataFormatada = new Date(event.start_time).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const horaFormatada = new Date(event.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

      // Dispara o Webhook do n8n para cancelar o evento no Google Calendar
      try {
         const { data: settings } = await supabase.from('settings').select('value').eq('key', 'integrations').maybeSingle();
         const webhookUrl = settings?.value?.n8n_webhook_url;
         if (webhookUrl) {
            await fetch('/api/n8n-proxy', {
               method: 'POST',
               headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({
                  webhookUrl,
                  payload: {
                     event: 'appointment_cancelled',
                     appointment_id: event.id,
                     google_event_id: event.google_event_id || null,
                     patient_name: patientName,
                     therapist_name: profile?.name || currentTherapist?.name || 'Terapeuta'
                  }
               })
            });
         }
      } catch (e) {
         console.warn('Erro ao notificar cancelamento ao n8n:', e);
      }

      // Envia notificações via WhatsApp
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      const cancelRoomName = event.rooms?.name || '';
      const cancelLocationText = buildAppointmentLocationText(
        event.type,
        'Av. Marginal Neblina, Neblina Shopping, 2º andar',
        cancelRoomName,
        event.meet_link
      );

      if (patientData && patientData.phone) {
         const firstName = patientData.name.split(' ')[0];

         let msg = `Olá, *${firstName}*! 👋\n\nConfirmamos o cancelamento da sua sessão na *Clínica Tzion Terapias*.\n\n📅 *Data original:* ${dataFormatada}\n⏰ *Horário:* ${horaFormatada}\n📍 *Local:* ${cancelLocationText}\n👤 *Terapeuta:* ${therapistData?.name || 'Terapeuta'}\n\nSe precisar reagendar, entre em contato conosco! 💙`;
         await sendWhatsAppMessage(event.patient_id, patientData.phone, msg, 'appointment_cancelled');
      }

      if (therapistData && therapistData.phone) {
         const firstNameT = therapistData.name.split(' ')[0];

         let msg = `Olá, *${firstNameT}*! ⚠️\n\nA sessão com o(a) paciente *${patientName}* agendada para ${dataFormatada} às ${horaFormatada} (${cancelLocationText}) foi *cancelada/desmarcada*.`;
         await sendWhatsAppMessage(null, therapistData.phone, msg, 'appointment_cancelled_therapist');
      }

      setSelectedDateAppointments(prev => prev ? {
         ...prev,
         appts: prev.appts.filter(x => x.id !== event.id)
      } : null);

      setToastMessage('Sessão desmarcada com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
      fetchData(false);
    } catch (e: any) {
      console.error(e);
      setToastMessage('Erro ao desmarcar sessão: ' + e.message);
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenAppointmentModal = () => {
    setNewApp({ patient_id: '', start_time: '', type: 'Presencial', room_id: '', session_category: 'sessao_avulsa', session_number: 1 });
    setShowAppointmentModal(true);
  };

  const handleCloseAppointmentModal = () => {
    setShowAppointmentModal(false);
    setNewApp({ patient_id: '', start_time: '', type: 'Presencial', room_id: '', session_category: 'sessao_avulsa', session_number: 1 });
  };

  const handleOpenRescheduleModal = (app: any) => {
      setReschedulingAppt(app);
      const initialDate = app.start_time ? app.start_time.split('T')[0] : new Date().toISOString().split('T')[0];
      setRescheduleData({
         date: initialDate,
         time: '',
         type: app.type || 'Presencial',
         room_id: app.room_id || '',
         session_category: app.session_category || 'sessao_avulsa',
         session_number: app.session_number || 1
      } as any);
  };

  const handleRescheduleAppointment = async () => {
    if (!reschedulingAppt || !rescheduleData.date || !rescheduleData.time) return;

    try {
      setLoading(true);

      const tzo = -new Date().getTimezoneOffset();
      const dif = tzo >= 0 ? '+' : '-';
      const pad = (num: number) => (Math.floor(Math.abs(num)) < 10 ? '0' : '') + Math.floor(Math.abs(num));
      const tzOffset = dif + pad(tzo / 60) + ':' + pad(tzo % 60);

      const startTime = `${rescheduleData.date}T${rescheduleData.time}:00${tzOffset}`;
      const endTime = new Date(new Date(startTime).getTime() + 60 * 60 * 1000).toISOString();
      const finalType = (rescheduleData as any).type || reschedulingAppt.type || 'Presencial';
      const finalRoomId = finalType === 'Online'
        ? null
        : ((rescheduleData as any).room_id !== undefined ? ((rescheduleData as any).room_id || null) : (reschedulingAppt.room_id || null));

      if (finalRoomId && finalType !== 'Online') {
        const { data: roomConflicts } = await supabase
          .from('appointments')
          .select('id')
          .eq('room_id', finalRoomId)
          .neq('id', reschedulingAppt.id)
          .lt('start_time', endTime)
          .gt('end_time', startTime)
          .neq('status', 'cancelled')
          .neq('type', 'Online');
        if (roomConflicts && roomConflicts.length > 0) {
          setToastMessage('Conflito de sala! Esta sala já está ocupada neste horário.');
          setTimeout(() => setToastMessage(null), 4000);
          setLoading(false);
          return;
        }
      }

      const { error } = await supabase
        .from('appointments')
        .update({
          start_time: startTime,
          end_time: endTime,
          type: finalType,
          room_id: finalRoomId,
          session_category: (rescheduleData as any).session_category || reschedulingAppt.session_category || 'sessao_avulsa',
          session_number: (rescheduleData as any).session_number || reschedulingAppt.session_number || null
        })
        .eq('id', reschedulingAppt.id);

      if (error) throw error;

      // Buscar endereço no perfil da clínica para agendamento presencial
      let localAddress = 'Nosso consultório está de portas abertas para te receber.';
      try {
          const { data: clinicProfileSett } = await supabase
              .from('settings')
              .select('value')
              .eq('key', 'clinic_profile')
              .maybeSingle();
          if (clinicProfileSett?.value?.address && clinicProfileSett.value.address.trim() !== '') {
              localAddress = clinicProfileSett.value.address.trim();
          }
      } catch (err) {
          console.error("Erro ao buscar endereço da clínica:", err);
      }

      // Busca contatos para enviar avisos
      const { data: patientData } = reschedulingAppt.patient_id
        ? await supabase.from('patients').select('phone, name').eq('id', reschedulingAppt.patient_id).maybeSingle()
        : { data: null };
      const { data: therapistData } = reschedulingAppt.therapist_id
        ? await supabase.from('therapists').select('phone, name').eq('id', reschedulingAppt.therapist_id).maybeSingle()
        : { data: null };
      const dataFormatada = new Date(startTime).toLocaleDateString('pt-BR');
      const newTime = rescheduleData.time;
      const patientName = patientData?.name || reschedulingAppt.patients?.name || reschedulingAppt.patient_name || 'Paciente';

      // Dispara o Webhook do n8n para atualizar o evento no Google Calendar
      try {
         const { data: settings } = await supabase.from('settings').select('value').eq('key', 'integrations').maybeSingle();
         const webhookUrl = settings?.value?.n8n_webhook_url;
         if (webhookUrl) {
            await fetch('/api/n8n-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                   webhookUrl,
                   payload: {
                      event: 'appointment_rescheduled',
                      appointment_id: reschedulingAppt.id,
                      google_event_id: reschedulingAppt.google_event_id || null,
                      meet_link: reschedulingAppt.meet_link || null,
                      patient_name: patientName,
                      therapist_name: profile?.name || currentTherapist?.name || 'Terapeuta',
                      new_date_iso: rescheduleData.date,
                      new_date_br: dataFormatada,
                      new_time: rescheduleData.time,
                      type: finalType
                   }
                })
             });
         }
      } catch (e) {
         console.warn('Erro ao notificar reagendamento ao n8n:', e);
      }

      // Envia notificações via WhatsApp
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      const roomName = rooms.find(r => r.id === finalRoomId)?.name || reschedulingAppt.rooms?.name || '';
      const locationText = buildAppointmentLocationText(
        finalType,
        localAddress,
        roomName,
        reschedulingAppt.meet_link
      );
      const catStr = (rescheduleData as any).session_category || reschedulingAppt.session_category || 'sessao_avulsa';
      const numVal = (rescheduleData as any).session_number || reschedulingAppt.session_number || null;
      const sessionTypeName = formatSessionBadgeLabel(catStr, numVal) || 'Sessão Avulsa';

      if (patientData && patientData.phone) {
         const firstName = patientData.name.split(' ')[0];

         let msg = `Olá, *${firstName}*! ✨\n\nSua sessão na *Clínica Tzion Terapias* foi reagendada com sucesso!\n\n📅 *Nova Data:* ${dataFormatada}\n⏰ *Novo Horário:* ${newTime}\n📍 *Modalidade:* ${finalType}\n📌 *Local:* ${locationText}\n🏷️ *Atendimento:* ${sessionTypeName}\n\n`;
         if (finalType === 'Online' && !reschedulingAppt.meet_link) {
            msg += `💻 *Sessão Online:*\nO link seguro do Google Meet será gerado pelo seu terapeuta e enviado logo antes da sessão. Fique de olho!\n\n`;
         }
         msg += `Um abraço e te esperamos! 💙`;
         await sendWhatsAppMessage(reschedulingAppt.patient_id, patientData.phone, msg, 'appointment_rescheduled');
      }

      if (therapistData && therapistData.phone) {
         const firstNameT = therapistData.name.split(' ')[0];
         let msg = `Olá, *${firstNameT}*! 🔄\n\nA sessão do paciente *${patientName}* foi reagendada.\n\n📅 *Nova Data:* ${dataFormatada}\n⏰ *Novo Horário:* ${newTime}\n📍 *Modalidade:* ${finalType}\n📌 *Local:* ${locationText}\n🏷️ *Atendimento:* ${sessionTypeName}`;
         await sendWhatsAppMessage(null, therapistData.phone, msg, 'appointment_rescheduled_therapist');
      }

      setToastMessage('Sessão reagendada com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
      setReschedulingAppt(null);
      fetchData(false);
    } catch (e: any) {
      console.error(e);
      setToastMessage('Erro ao reagendar sessão: ' + e.message);
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setLoading(false);
    }
  };

  // ── Schedule Block Handlers ──────────────────────────────────────────────
  const handleCreateBlock = async () => {
    if (!newBlock.date_start || !newBlock.date_end) return;
    setSavingBlock(true);
    try {
      const therapistId = defaultTherapistId;
      if (!therapistId) return;

      let startTime: string;
      let endTime: string;

      if (newBlock.all_day) {
        startTime = `${newBlock.date_start}T00:00:00`;
        endTime = `${newBlock.date_end}T23:59:59`;
      } else {
        startTime = `${newBlock.date_start}T${newBlock.time_start}:00`;
        endTime = `${newBlock.date_end}T${newBlock.time_end}:00`;
      }

      const { error } = await supabase.from('therapist_schedule_blocks').insert([{
        therapist_id: therapistId,
        start_time: new Date(startTime).toISOString(),
        end_time: new Date(endTime).toISOString(),
        reason: newBlock.reason,
        notes: newBlock.notes || null,
        all_day: newBlock.all_day,
      }]);

      if (error) throw error;

      setToastMessage('Bloqueio criado com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
      setShowBlockCreateModal(false);
      setNewBlock({ date_start: '', time_start: '08:00', date_end: '', time_end: '18:00', reason: 'Indisponível', notes: '', all_day: false });
      // Refresh blocks
      const { data: blocksData } = await supabase
        .from('therapist_schedule_blocks')
        .select('*')
        .eq('therapist_id', therapistId)
        .gte('end_time', new Date().toISOString())
        .order('start_time');
      setScheduleBlocks(blocksData || []);
    } catch (err: any) {
      setToastMessage('Erro ao criar bloqueio: ' + (err.message || ''));
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setSavingBlock(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!confirm('Deseja remover este bloqueio da agenda pessoal?')) return;
    const { error } = await supabase.from('therapist_schedule_blocks').delete().eq('id', blockId);
    if (!error) {
      setScheduleBlocks(prev => prev.filter(b => b.id !== blockId));
      setToastMessage('Bloqueio removido!');
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  const BLOCK_REASONS = [
    { value: 'Indisponível', label: '⚫ Indisponível', color: 'bg-slate-100 text-slate-600 border-slate-200' },
    { value: 'Férias', label: '🏖️ Férias', color: 'bg-sky-50 text-sky-700 border-sky-200' },
    { value: 'Folga', label: '😴 Folga', color: 'bg-amber-50 text-amber-700 border-amber-200' },
    { value: 'Consulta Médica', label: '🏥 Consulta Médica', color: 'bg-rose-50 text-rose-700 border-rose-200' },
    { value: 'Curso/Formação', label: '📚 Curso/Formação', color: 'bg-violet-50 text-violet-700 border-violet-200' },
    { value: 'Compromisso Pessoal', label: '📌 Compromisso Pessoal', color: 'bg-orange-50 text-orange-700 border-orange-200' },
  ];

  const getBlockStyle = (reason: string) => {
    return BLOCK_REASONS.find(r => r.value === reason)?.color || 'bg-slate-100 text-slate-600 border-slate-200';
  };
  // ────────────────────────────────────────────────────────────────────────

  const handleCreateAppointment = async () => {
    if (!newApp.patient_id || !newApp.start_time) return;

    const startTime = new Date(newApp.start_time);
    const endTime = new Date(startTime.getTime() + 60 * 60 * 1000).toISOString();
    const finalTherapistId = defaultTherapistId || profile?.id || '00000000-0000-0000-0000-000000000000';

    // Validação de conflito de bloqueio pessoal
    const { data: blockConflicts } = await supabase
      .from('therapist_schedule_blocks')
      .select('id, reason')
      .eq('therapist_id', finalTherapistId)
      .lt('start_time', endTime)
      .gt('end_time', startTime.toISOString());

    if (blockConflicts && blockConflicts.length > 0) {
      const reason = blockConflicts[0]?.reason || 'Indisponível';
      alert(`Horário bloqueado na agenda pessoal do terapeuta: ${reason}. Por favor, escolha outro horário.`);
      return;
    }

    // Validação de conflito de terapeuta
    const { data: conflicts } = await supabase
      .from('appointments')
      .select('id')
      .eq('therapist_id', finalTherapistId)
      .lt('start_time', endTime)
      .gt('end_time', startTime.toISOString())
      .neq('status', 'cancelled');

    if (conflicts && conflicts.length > 0) {
      alert('Conflito de horário! Você já possui um agendamento neste horário. Por favor, escolha outro.');
      return;
    }

    // Validação de conflito de sala
    if (newApp.room_id) {
      const { data: roomConflicts } = await supabase
        .from('appointments')
        .select('id')
        .eq('room_id', newApp.room_id)
        .lt('start_time', endTime)
        .gt('end_time', startTime.toISOString())
        .neq('status', 'cancelled');

      if (roomConflicts && roomConflicts.length > 0) {
        alert('Conflito de sala! Esta sala já está ocupada por outro atendimento neste horário. Por favor, selecione outra sala ou altere o horário.');
        return;
      }
    }

    const requestedCat = (newApp as any).session_category || 'sessao_avulsa';
    let resolvedPackageId: string | null = (newApp as any).package_id || null;
    if (!resolvedPackageId && requestedCat === 'sessao_pacote' && newApp.patient_id) {
      const { data: activePkgs } = await supabase
        .from('patient_packages')
        .select('id, used_sessions, total_sessions, created_at')
        .eq('patient_id', newApp.patient_id)
        .eq('status', 'active')
        .order('created_at', { ascending: true });
      const eligible = (activePkgs || []).find((p: any) => (Number(p.used_sessions) || 0) < (Number(p.total_sessions) || 1));
      if (eligible?.id) resolvedPackageId = eligible.id;
    }

    const { data: createdAppt, error } = await supabase.from('appointments').insert([{
      patient_id: newApp.patient_id,
      start_time: startTime.toISOString(),
      end_time: endTime,
      type: newApp.type,
      therapist_id: finalTherapistId,
      room_id: newApp.type === 'Online' ? null : (newApp.room_id || null),
      package_id: resolvedPackageId,
      status: 'scheduled',
      session_category: requestedCat,
      session_number: (newApp as any).session_number || null
    }]).select('id').single();
    
    if (!error && createdAppt) {
      if (resolvedPackageId) {
        await syncPackageUsage(resolvedPackageId, { delta: 1 });
      }
      // Promover paciente para 'Ativo' caso conste como lead
      try {
        await supabase
          .from('patients')
          .update({ status: 'Ativo', therapist_id: finalTherapistId })
          .eq('id', newApp.patient_id)
          .or('status.ilike.lead,status.is.null');
      } catch (_) {}
      // Automação: Envio de WhatsApp para o Paciente
      const { data: patientData } = await supabase.from('patients').select('phone, name').eq('id', newApp.patient_id).single();
      
      // Automação: Envio de WhatsApp para o Terapeuta
      const { data: therapistData } = finalTherapistId ? await supabase.from('therapists').select('phone, name').eq('id', finalTherapistId).single() : { data: null };
      
      const dataFormatada = startTime.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const horaFormatada = startTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
      let meetLink = '';
      let googleEventId = '';

      // 1. Dispara o Webhook (n8n cria o evento)
      try {
         const { data: settings } = await supabase.from('settings').select('value').eq('key', 'integrations').maybeSingle();
         const webhookUrl = settings?.value?.n8n_webhook_url;
         if (webhookUrl) {
            const webhookRes = await fetch('/api/n8n-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                   webhookUrl,
                   payload: {
                      event: 'appointment_created',
                      patient_name: patientData?.name || 'Paciente',
                      patient_phone: patientData?.phone || '',
                      patient_id: newApp.patient_id,
                      appointment_id: createdAppt.id,
                      therapist_name: therapistData?.name || 'Terapeuta',
                      therapist_phone: therapistData?.phone || '',
                      date_br: dataFormatada,
                      date_iso: newApp.start_time.split('T')[0],
                      time: horaFormatada,
                      type: newApp.type
                   }
                })
             });
            
            if (webhookRes.ok) {
                const responseData = await webhookRes.json().catch(() => null);
                // RESPOSTA DO N8N
                
                const findMeetLink = (obj: any): string => {
                    if (!obj) return '';
                    if (typeof obj === 'string' && (obj.startsWith('https://meet.google.com/') || obj.startsWith('https://meet.google.com'))) return obj;
                    if (typeof obj === 'object') {
                        const specificKeys = ['meet_link', 'meetLink', 'hangoutLink', 'meetUrl', 'meet_url'];
                        for (const key of specificKeys) {
                            if (obj[key] && typeof obj[key] === 'string') {
                                return obj[key];
                            }
                        }
                        for (const key in obj) {
                            const res = findMeetLink(obj[key]);
                            if (res) return res;
                        }
                    }
                    return '';
                };

                const findGoogleEventId = (obj: any): string => {
                    if (!obj) return '';
                    if (typeof obj === 'object') {
                        const specificKeys = ['google_event_id', 'eventId', 'event_id'];
                        for (const key of specificKeys) {
                            if (obj[key] && typeof obj[key] === 'string') {
                                return obj[key];
                            }
                        }
                        if (obj['id'] && typeof obj['id'] === 'string') {
                            const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                            if (!uuidRegex.test(obj['id']) && obj['id'].length > 5) {
                                return obj['id'];
                            }
                        }
                        for (const key in obj) {
                            const res = findGoogleEventId(obj[key]);
                            if (res) return res;
                        }
                    }
                    return '';
                };

                meetLink = findMeetLink(responseData);
                googleEventId = findGoogleEventId(responseData);

                if (newApp.type === 'Online' && !meetLink) {
                    setToastMessage('Aviso: Agendamento criado, mas o link do Meet não foi retornado pelo n8n.');
                    setTimeout(() => setToastMessage(null), 5000);
                }
            } else {
                console.warn('Webhook do n8n retornou erro:', webhookRes.status);
                setToastMessage(`Aviso: O agendamento foi salvo, mas a sincronização falhou (status n8n: ${webhookRes.status}).`);
                setTimeout(() => setToastMessage(null), 6000);
            }
         }
      } catch(e: any) {
          console.warn('Erro ao chamar webhook do n8n:', e);
          setToastMessage('Aviso: O agendamento foi salvo, mas a conexão com o n8n falhou.');
          setTimeout(() => setToastMessage(null), 5000);
      }

      // 2. Salva o link do Meet e o Event ID no banco (se devolvidos)
      const updateData: any = {};
      if (meetLink && newApp.type === 'Online') updateData.meet_link = meetLink;
      if (googleEventId) updateData.google_event_id = googleEventId;
      
      if (Object.keys(updateData).length > 0) {
          await supabase.from('appointments').update(updateData).eq('id', createdAppt.id);
      }

      // Buscar endereço no perfil da clínica para agendamento presencial
      let localAddress = 'Nosso consultório está de portas abertas para te receber.';
      try {
          const { data: clinicProfileSett } = await supabase
              .from('settings')
              .select('value')
              .eq('key', 'clinic_profile')
              .maybeSingle();
          if (clinicProfileSett?.value?.address && clinicProfileSett.value.address.trim() !== '') {
              localAddress = clinicProfileSett.value.address.trim();
          }
      } catch (err) {
          console.error("Erro ao buscar endereço da clínica:", err);
      }

      // 3. Envia WhatsApps com Data, Hora e Local
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      const roomNameNew = rooms.find(r => r.id === newApp.room_id)?.name || null;
      const locationTextNew = buildAppointmentLocationText(newApp.type, localAddress, roomNameNew, meetLink);
      const catStrNew = (newApp as any).session_category || 'sessao_avulsa';
      const numValNew = (newApp as any).session_number || null;
      const sessionTypeNameNew = formatSessionBadgeLabel(catStrNew, numValNew);

      if (patientData && patientData.phone) {
         let mensagem = `Olá, *${patientData.name.split(' ')[0]}*! ✨\n\n`;
         mensagem += `Seu agendamento na *Clínica Tzion Terapias* está confirmado!\n\n`;
         mensagem += `📅 *Data:* ${dataFormatada}\n`;
         mensagem += `⏰ *Horário:* ${horaFormatada}\n`;
         mensagem += `📍 *Modalidade:* ${newApp.type}\n🏷️ *Atendimento:* ${sessionTypeNameNew}\n📍 *Local:* ${locationTextNew}\n\n`;

         if (newApp.type === 'Online' && !meetLink) {
             mensagem += `💻 *Sessão Online:*\nO link seguro do Google Meet será gerado pelo seu terapeuta e enviado logo antes da sessão. Fique de olho!\n\n`;
         }
         mensagem += `Um abraço e te esperamos! 💙`;
         await sendWhatsAppMessage(newApp.patient_id, patientData.phone, mensagem, 'appointment_created');
      }

      if (therapistData && therapistData.phone) {
         let msgTerapeuta = `Olá, *${therapistData.name.split(' ')[0]}*! 👋\n\n`;
         msgTerapeuta += `Você tem um novo agendamento marcado.\n\n`;
         msgTerapeuta += `👤 *Paciente:* ${patientData?.name || 'Não informado'}\n`;
         msgTerapeuta += `🏷️ *Atendimento:* ${sessionTypeNameNew}\n`;
         msgTerapeuta += `📅 *Data:* ${dataFormatada}\n`;
         msgTerapeuta += `⏰ *Horário:* ${horaFormatada}\n`;
         msgTerapeuta += `📍 *Local:* ${locationTextNew}\n`;
         await sendWhatsAppMessage(null, therapistData.phone, msgTerapeuta, 'appointment_created_therapist');
      }

      setShowAppointmentModal(false);
      setNewApp({ patient_id: '', start_time: '', type: 'Presencial', room_id: '', session_category: 'sessao_avulsa', session_number: 1 });
      fetchData();
    } else {
      alert('Erro ao realizar agendamento.');
      console.error(error);
    }
  };

  const handleUploadPhoto = async (file: File) => {
    if (!file) return;
    setLoading(true);
    try {
      // 1. Resize to 500x500 square canvas
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Falha ao carregar a imagem.'));
      });

      const canvas = document.createElement('canvas');
      canvas.width = 500;
      canvas.height = 500;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const size = Math.min(img.width, img.height);
        const sx = (img.width - size) / 2;
        const sy = (img.height - size) / 2;
        ctx.drawImage(img, sx, sy, size, size, 0, 0, 500, 500);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9)
      );

      if (!blob) throw new Error("Erro ao processar imagem");

      // 2. Upload to Supabase Storage bucket 'avatars'
      const targetTherapist = currentTherapist || profile;
      const rawName = targetTherapist?.name || 'terapeuta';
      const sanitizedName = rawName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
      const fileName = `${sanitizedName}-${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(fileName, blob, { contentType: 'image/jpeg', upsert: true });

      if (uploadError) throw uploadError;

      // 3. Get Public URL
      const { data: urlData } = supabase.storage
        .from('avatars')
        .getPublicUrl(fileName);

      const publicUrl = urlData.publicUrl;

      // 4. Update local states
      if (profile) setProfile({ ...profile, photo_url: publicUrl });
      if (currentTherapist) setCurrentTherapist({ ...currentTherapist, photo_url: publicUrl });
      setAllTherapists(prev => prev.map(t => t.id === targetTherapist?.id ? { ...t, photo_url: publicUrl } : t));

      // 5. Persist immediately to Supabase database
      const tid = targetTherapist?.id || defaultTherapistId;
      if (tid) {
        await supabase.from('therapists').update({ photo_url: publicUrl }).eq('id', tid);
        if (targetTherapist?.user_id) {
          await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', targetTherapist.user_id);
        }
      }

      setToastMessage('Foto de perfil atualizada com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
    } catch (err: any) {
      console.error(err);
      setToastMessage('Erro ao fazer upload da foto: ' + (err.message || ''));
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!profile) return;
    setLoading(true);
    
    // Convert single values back to arrays for the database
    const payload: any = { 
        bio: profile.bio,
        specialties: profile.role ? [profile.role] : profile.specialties,
        working_hours: profile.working_hours,
        professional_registration: profile.registration_number,
        photo_url: profile.photo_url,
        attendance_modes: profile.modality ? [profile.modality] : ['ambos'],
        name: profile.name
    };
    
    if (profile.id) payload.id = profile.id;

    const { error } = await supabase
      .from('therapists')
      .upsert(payload);
      
    if (!error) {
      setToastMessage('Perfil atualizado com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
    } else {
      setToastMessage('Erro ao salvar o perfil.');
      setTimeout(() => setToastMessage(null), 3500);
    }
    setLoading(false);
  };

  const handleFinishSession = async (app: any) => {
     if (!confirm(`Confirmar o encerramento da sessão com ${app.patients?.name || 'o paciente'}? O NPS será programado.`)) return;
     try {
         const { error } = await supabase.from('appointments').update({
             status: 'completed',
             completed_at: new Date().toISOString(),
             nps_sent: false
         }).eq('id', app.id);
         
         if (error) throw error;

         await syncPackageOnSessionCompletion({
           appointmentId: app.id,
           patientId: app.patient_id,
           packageId: app.package_id,
           serviceId: app.service_id,
           sessionCategory: app.session_category
         });

         setToastMessage('Sessão finalizada! NPS programado.');
         setTimeout(() => setToastMessage(null), 3500);
         fetchData(); 
     } catch(e: any) {
         console.error(e);
         setToastMessage('Erro ao finalizar sessão: ' + e.message);
         setTimeout(() => setToastMessage(null), 3500);
     }
  };

  const handleAddHourBlock = (day: string) => {
    const currentHours = profile.working_hours?.[day] || [];
    setProfile({
      ...profile,
      working_hours: {
        ...profile.working_hours,
        [day]: [...currentHours, '00:00 às 00:00']
      }
    });
  };

  const handleUpdateHourBlock = (day: string, idx: number, val: string) => {
    const currentHours = [...(profile.working_hours?.[day] || [])];
    currentHours[idx] = val;
    setProfile({
      ...profile,
      working_hours: {
        ...profile.working_hours,
        [day]: currentHours
      }
    });
  };

  const handleRemoveHourBlock = (day: string, idx: number) => {
    const currentHours = [...(profile.working_hours?.[day] || [])];
    currentHours.splice(idx, 1);
    setProfile({
      ...profile,
      working_hours: {
        ...profile.working_hours,
        [day]: currentHours
      }
    });
  };

  const MONTHS = Array.from({ length: 12 }, (_, i) =>
    new Date(2000, i, 1).toLocaleString('pt-BR', { month: 'long' })
  );

  const pendingPayouts = payouts.filter(p => p.status === 'pending');
  const paidPayouts = payouts.filter(p => p.status === 'paid');
  const totalPendingNet = pendingPayouts.reduce((s: number, p: any) => s + (p.therapist_net || 0), 0);
  const totalPaidNet = paidPayouts.reduce((s: number, p: any) => s + (p.therapist_net || 0), 0);

  const getPatientsForPayout = (payout: any) => {
    if (!therapistPayments || therapistPayments.length === 0) return '—';
    const monthPayments = therapistPayments.filter((p: any) => {
      const d = new Date(p.created_at);
      return (d.getMonth() + 1) === payout.month && d.getFullYear() === payout.year;
    });
    const names = Array.from(new Set(monthPayments.map((p: any) => p.patients?.name).filter(Boolean)));
    return names.length > 0 ? names.join(', ') : '—';
  };

  const TABS = [
    { id: 'agenda', label: 'Minha Agenda', icon: Calendar },
    { id: 'agenda-pessoal', label: 'Agenda Pessoal', icon: CalendarOff },
    { id: 'history', label: 'Histórico', icon: History },
    { id: 'patients', label: 'Pacientes', icon: Users },
    { id: 'repasses', label: 'Meus Repasses', icon: Receipt },
    { id: 'profile', label: 'Meu Perfil', icon: User },
  ];

  // Days in current month that have schedule blocks — for mini-calendar badge
  const blockDaysThisMonth = useMemo(() => {
    const now = new Date();
    return new Set(
      scheduleBlocks.flatMap(b => {
        const days: number[] = [];
        const s = new Date(b.start_time);
        const e = new Date(b.end_time);
        let cur = new Date(s);
        while (cur <= e) {
          if (cur.getMonth() === now.getMonth() && cur.getFullYear() === now.getFullYear()) {
            days.push(cur.getDate());
          }
          cur.setDate(cur.getDate() + 1);
        }
        return days;
      })
    );
  }, [scheduleBlocks]);

  // Filtering Logic
  const filterByPeriod = (items: any[], dateField: string) => {
    return items.filter(item => {
      const date = new Date(item[dateField]);
      const now = new Date();
      if (periodFilter === 'mes') {
        return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
      }
      if (periodFilter === 'trimestre') {
        const diffTime = Math.abs(now.getTime() - date.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
        return diffDays <= 90;
      }
      if (periodFilter === 'ano') {
        return date.getFullYear() === now.getFullYear();
      }
      return true;
    });
  };

  const filteredHistory = filterByPeriod(appointmentsHistory, 'start_time');
  const filteredCommissions = filterByPeriod(commissions, 'calculated_at');

  const totalCommissions = filteredCommissions.reduce((acc, curr) => acc + curr.amount, 0);

  // Paginated History
  const totalHistoryPages = Math.ceil(filteredHistory.length / itemsPerPage);
  const paginatedHistory = filteredHistory.slice((historyPage - 1) * itemsPerPage, historyPage * itemsPerPage);

  // Active Patients with search filter and pagination
  const filteredAssignedPatients = assignedPatients.filter(p =>
    p.name?.toLowerCase().includes(patientsSearch.toLowerCase()) ||
    p.phone?.toLowerCase().includes(patientsSearch.toLowerCase())
  );
  const totalPatientsPages = Math.ceil(filteredAssignedPatients.length / itemsPerPage);
  const paginatedPatients = filteredAssignedPatients.slice((patientsPage - 1) * itemsPerPage, patientsPage * itemsPerPage);

  // Paginated Commissions
  const totalCommissionsPages = Math.ceil(filteredCommissions.length / itemsPerPage);
  const paginatedCommissions = filteredCommissions.slice((commissionsPage - 1) * itemsPerPage, commissionsPage * itemsPerPage);

  // Paginated Repasses (Complete Payouts)
  const totalPayoutsPages = Math.ceil(payouts.length / itemsPerPage);
  const paginatedPayouts = payouts.slice((payoutsPage - 1) * itemsPerPage, payoutsPage * itemsPerPage);

  // Paginated Payments List
  const totalPaymentsPages = Math.ceil(therapistPayments.length / itemsPerPage);
  const paginatedPaymentsList = therapistPayments.slice((paymentsPage - 1) * itemsPerPage, paymentsPage * itemsPerPage);

  const handleCallPatient = async (appId: string) => {
     try {
         const { error } = await supabase.from('appointments').update({
             status: 'calling'
         }).eq('id', appId);
         
         if (error) throw error;
         
         fetchData(); 
     } catch(e) {
         console.error(e);
         alert('Erro ao liberar sala.');
     }
  };

  const handleStartSession = async (app: any) => {
     try {
         const { error } = await supabase.from('appointments').update({
             status: 'in_progress'
         }).eq('id', app.id);
         
         if (error) throw error;
         
         fetchData(); 
         
         // Iniciar a sessão ativa no contexto para abrir a tela de registro de sessão (SessionLogger)
         startActiveSession({
             id: app.id,
             patientId: app.patient_id,
             patient: app.patients?.name || 'Paciente',
             time: new Date(app.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
             type: app.type || 'Presencial',
             therapy: app.service_type || 'Terapia Integrativa',
             therapistId: app.therapist_id,
             therapist: currentTherapist?.name || 'Terapeuta'
         });

         // Abre o painel de atendimento e registro de sessão diretamente no Portal do Terapeuta
         setShowSessionLoggerModal(true);
         
     } catch(e) {
         console.error(e);
         alert('Erro ao iniciar sessão.');
     }
  };

  if (isActiveTherapist === null) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-10 h-10 animate-spin text-indigo-600" />
          <p className="text-slate-500 text-sm font-medium animate-pulse">Verificando permissões de acesso...</p>
        </div>
      </div>
    );
  }

  if (isActiveTherapist === false) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center space-y-6 animate-in fade-in">
        <div className="w-20 h-20 rounded-3xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shadow-xl shadow-rose-100">
          <Lock className="w-10 h-10" />
        </div>
        <div className="max-w-md space-y-2">
          <h2 className="text-2xl font-black text-slate-900">Acesso Restrito ao Portal</h2>
          <p className="text-slate-500 text-sm leading-relaxed">
            O Portal do Terapeuta é de acesso individual e confidencial, reservado exclusivamente a terapeutas com cadastro ativo na clínica.
          </p>
        </div>
        <button
          onClick={() => navigate('/admin')}
          className="px-6 py-3 bg-indigo-600 text-white rounded-2xl text-sm font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
        >
          Voltar ao Dashboard Geral
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-10 animate-in fade-in duration-500 pb-20">
      {/* Modals */}
      {showSessionLoggerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-6 overflow-y-auto animate-in fade-in">
          <div className="bg-slate-50 w-full max-w-7xl h-[92vh] rounded-[2.5rem] border border-slate-200 shadow-2xl flex flex-col overflow-hidden relative">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-100 rounded-2xl flex items-center justify-center text-indigo-600 font-bold">
                  <PlayCircle className="w-6 h-6 text-indigo-600" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-lg">Atendimento & Prontuário Clínico</h3>
                  <p className="text-xs text-slate-500 font-medium">Portal do Terapeuta — Registro em tempo real</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {activeSession && (
                  <button
                    onClick={async () => {
                      if (activeSession.patientId) {
                        const { data } = await supabase.from('patients').select('*').eq('id', activeSession.patientId).single();
                        setProfilePatient(data || { id: activeSession.patientId, name: activeSession.patient });
                        setShowProfileModal(true);
                      }
                    }}
                    className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-2xl text-xs font-bold transition-all border border-indigo-200 flex items-center gap-2 shadow-sm cursor-pointer"
                    title="Consultar Prontuário 360º deste Paciente"
                  >
                    <FileIcon className="w-4 h-4 text-indigo-600" />
                    <span className="hidden sm:inline">Ver Prontuário 360º</span>
                    <span className="sm:hidden">Prontuário</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setShowSessionLoggerModal(false);
                    fetchData();
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all border border-slate-200 flex items-center gap-2 cursor-pointer"
                  title="Minimizar (a sessão continuará ativa)"
                >
                  <X className="w-4 h-4" />
                  <span>Minimizar</span>
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 sm:p-6">
              <SessionLogger />
            </div>
          </div>
        </div>
      )}
      {showProfileModal && profilePatient && (
          <PatientProfileModal patient={profilePatient} onClose={() => setShowProfileModal(false)} />
      )}
      {/* Floating Active Session Pill when minimized */}
      {activeSession && !showSessionLoggerModal && (
        <div className="fixed bottom-6 right-6 z-40 bg-indigo-600 text-white px-5 py-3.5 rounded-3xl shadow-2xl flex items-center gap-4 border border-indigo-400 animate-in slide-in-from-bottom-5">
          <div className="relative flex items-center justify-center">
            <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping absolute" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 relative" />
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-200 uppercase tracking-widest">Sessão em Andamento</p>
            <p className="text-xs font-black truncate max-w-[160px] sm:max-w-[200px]">{activeSession.patient}</p>
          </div>
          <button
            onClick={() => setShowSessionLoggerModal(true)}
            className="px-3.5 py-2 bg-white text-indigo-700 hover:bg-indigo-50 rounded-2xl text-xs font-black transition-all shadow-md active:scale-95 cursor-pointer"
          >
            Retomar
          </button>
        </div>
      )}
      {/* Welcome Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6 bg-white p-6 sm:p-10 rounded-[2rem] sm:rounded-[3rem] border border-slate-100 shadow-sm">
        <div className="flex items-center gap-4 sm:gap-6 min-w-0 flex-1">
          {/* Avatar com Upload Direto */}
          <div className="relative group shrink-0" title="Clique para alterar a foto do terapeuta">
            <input
              type="file"
              accept="image/*"
              id="header-therapist-photo-input"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  handleUploadPhoto(file);
                  e.target.value = '';
                }
              }}
            />
            <label htmlFor="header-therapist-photo-input" className="cursor-pointer block relative">
              {profile?.photo_url || currentTherapist?.photo_url ? (
                <img
                  src={profile?.photo_url || currentTherapist?.photo_url}
                  alt="Foto do perfil"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl object-cover shadow-xl shadow-indigo-100 border-2 border-white"
                />
              ) : (
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-indigo-600 rounded-3xl flex items-center justify-center text-white text-2xl sm:text-3xl font-bold shadow-xl shadow-indigo-100">
                  {currentTherapist?.name?.charAt(0) || 'T'}
                </div>
              )}
              <div className="absolute inset-0 bg-slate-900/60 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-bold gap-1">
                <Camera className="w-5 h-5 text-white" />
                <span>Foto</span>
              </div>
            </label>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight truncate">
                Olá, {currentTherapist?.name?.split(' ')[0] || 'Terapeuta'}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 font-medium leading-relaxed mt-1">
              <span>Você tem {appointments.length} atendimentos agendados para hoje.</span>
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto mt-4 md:mt-0 shrink-0">
          <button className="p-3.5 sm:p-4 bg-slate-50 text-slate-400 rounded-2xl hover:text-indigo-600 transition-all border border-slate-100 w-full sm:w-auto flex justify-center"><Bell className="w-5 h-5 sm:w-6 sm:h-6" /></button>
          <button onClick={handleOpenAppointmentModal} className="px-5 py-3 sm:px-6 sm:py-4 bg-indigo-600 text-white rounded-2xl text-xs sm:text-sm font-bold hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-100 flex items-center justify-center gap-2 w-full sm:w-auto">
            <Plus className="w-4 h-4 sm:w-5 sm:h-5" /> Novo Agendamento
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex p-1 bg-slate-100 rounded-2xl w-full md:w-fit border border-slate-200 overflow-x-auto scrollbar-thin">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex items-center gap-1.5 sm:gap-2 px-4 py-2.5 sm:px-8 sm:py-4 rounded-xl font-bold text-xs sm:text-sm transition-all whitespace-nowrap",
              activeTab === tab.id 
                ? "bg-white text-indigo-600 shadow-md" 
                : "text-slate-500 hover:text-slate-700 hover:bg-white/50"
            )}
          >
            <tab.icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'agenda' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          <div className="lg:col-span-2 space-y-6">
            <h3 className="text-2xl font-bold text-slate-900 mb-2">Atendimentos de Hoje</h3>
            {appointments.some(a => a.status === 'arrived') && (
               <div className="mb-6 p-4 bg-amber-50 border border-amber-200 text-amber-700 rounded-2xl flex items-center justify-center font-bold animate-pulse">
                  ⚠️ Há paciente(s) aguardando na recepção!
               </div>
            )}
            <div className="space-y-4">
            {appointments.map((app) => (
              <div key={app.id} className={cn(
                 "group p-6 sm:p-8 rounded-[2.5rem] border shadow-sm hover:shadow-xl hover:scale-[1.01] transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6",
                 app.status === 'arrived' ? 'bg-amber-50 border-amber-200' : 
                 app.status === 'calling' ? 'bg-emerald-50 border-emerald-200' : 
                 app.status === 'in_progress' ? 'bg-blue-50 border-blue-200' : 'bg-white border-slate-100'
              )}>
                 <div className="flex items-center gap-4 sm:gap-6 w-full sm:w-auto">
                  <div className="text-center min-w-[60px]">
                    <p className="text-2xl font-black text-slate-900 leading-none">
                      {new Date(app.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <p className="text-[10px] font-bold text-slate-400 uppercase mt-1">60 min</p>
                  </div>
                  <div className="w-px h-12 bg-slate-100" />
                  <div className="flex-1">
                    <h4 className="text-xl font-bold text-slate-900 truncate">{app.patients?.name || 'Paciente'}</h4>
                    <p className="text-sm text-slate-500 font-medium truncate">{app.service_type || 'Sessão de Terapia'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto justify-end border-t border-slate-100 sm:border-0 pt-4 sm:pt-0 mt-2 sm:mt-0">
                  {app.status === 'arrived' ? (
                     <button onClick={() => handleCallPatient(app.id)} className="flex-1 sm:flex-none px-4 py-3 bg-amber-500 text-white rounded-xl font-bold hover:bg-amber-600 transition-all shadow-lg flex items-center justify-center animate-bounce gap-2">
                        <span>Liberar Sala</span>
                     </button>
                  ) : app.status === 'in_progress' ? (
                     <button onClick={() => handleStartSession(app)} className="flex-1 sm:flex-none px-5 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all shadow-lg flex items-center justify-center group gap-2">
                        <PlayCircle className="w-5 h-5 text-white" />
                        <span>Continuar Atendimento</span>
                        <ChevronRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                     </button>
                  ) : app.status === 'completed' ? (
                     <div className="flex-1 sm:flex-none px-4 py-3 bg-emerald-100 text-emerald-700 rounded-xl font-bold flex items-center justify-center gap-2" title="Sessão Finalizada">
                       <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                       <span>Concluído</span>
                     </div>
                  ) : (
                     <button onClick={() => handleStartSession(app)} className="flex-1 sm:flex-none px-5 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200 flex items-center justify-center group gap-2">
                        <PlayCircle className="w-5 h-5 text-white" />
                        <span>Iniciar Atendimento</span>
                        <ChevronRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                     </button>
                  )}
                  <div className="flex gap-1">
                    <button 
                      onClick={() => { setSelectedPatient({ id: app.patient_id, name: app.patients?.name || app.patient_name || 'Paciente' }); setShowRecordModal(true); }}
                      title="Prontuário Rápido"
                      className="p-3 hover:bg-slate-100 hover:text-indigo-600 rounded-xl transition-colors text-slate-300"
                    >
                      <ClipboardList className="w-5 h-5" />
                    </button>
                    {app.status !== 'completed' && app.status !== 'cancelled' && (
                      <>
                        <button 
                          onClick={() => handleOpenRescheduleModal(app)}
                          title="Reagendar Sessão"
                          className="p-3 hover:bg-slate-100 hover:text-indigo-600 rounded-xl transition-colors text-slate-300"
                        >
                          <Calendar className="w-5 h-5" />
                        </button>
                        <button 
                          onClick={() => handleCancelAppointment(app)}
                          title="Desmarcar Sessão"
                          className="p-3 hover:bg-slate-100 hover:text-rose-600 rounded-xl transition-colors text-slate-300"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
            </div>
            {appointments.length === 0 && (
              <div className="p-12 text-center bg-white rounded-[3rem] border border-dashed border-slate-200 text-slate-500 font-medium space-y-4">
                <p className="text-base text-slate-700 font-bold">Nenhum agendamento para hoje. Aproveite o tempo para atualizar os prontuários!</p>
                <button 
                  onClick={() => setShowSessionLoggerModal(true)} 
                  className="px-6 py-3.5 bg-indigo-600 text-white font-bold text-sm rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100 inline-flex items-center gap-2"
                >
                  <PlayCircle className="w-5 h-5 text-white" />
                  <span>Iniciar Atendimento / Abrir Prontuários</span>
                </button>
              </div>
            )}
          </div>
          <div className="space-y-6">
            <div className="bg-slate-900 rounded-[3rem] p-8 text-white shadow-xl">
              <h4 className="text-lg font-bold mb-6">Mini Calendário</h4>
              <div className="grid grid-cols-7 gap-2 text-center text-[10px] font-black uppercase text-slate-500 mb-4">
                {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={`${d}-${i}`}>{d}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-2 text-center">
                {Array.from({length: 31}).map((_, i) => {
                  const dayNum = i + 1;
                  const now = new Date();
                  const dayAppointments = [...appointments, ...appointmentsHistory].filter(app => {
                    const d = new Date(app.start_time);
                    return d.getDate() === dayNum && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
                  });
                  const count = dayAppointments.length;

                  const hasBlock = blockDaysThisMonth.has(dayNum);
                  return (
                    <div 
                      key={i} 
                      onClick={() => count > 0 && setSelectedDateAppointments({ date: new Date(now.getFullYear(), now.getMonth(), dayNum), appts: dayAppointments })}
                      className={cn(
                        "aspect-square rounded-xl flex flex-col items-center justify-center font-bold text-sm transition-all relative group",
                        dayNum === now.getDate() ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20" : count > 0 ? "hover:bg-slate-100 cursor-pointer" : "hover:bg-white/10",
                        hasBlock && dayNum !== now.getDate() ? "ring-1 ring-orange-400/60" : ""
                      )}
                    >
                      <span>{dayNum}</span>
                      {count > 0 && (
                        <div className="absolute top-1 right-1 w-3.5 h-3.5 bg-rose-500 text-white text-[8px] font-black rounded-full flex items-center justify-center border border-slate-900 group-hover:scale-110 transition-transform">
                          {count}
                        </div>
                      )}
                      {hasBlock && count === 0 && (
                        <div className="absolute top-1 right-1 w-3 h-3 bg-orange-400 rounded-full border border-slate-900" title="Bloqueio pessoal" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="bg-slate-50 p-6 rounded-[2.5rem] border border-slate-200/80 space-y-4">
              <h4 className="font-bold text-slate-900 text-sm">Resumo</h4>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                Você tem {appointments.filter(a => a.type === 'Presencial').length} atendimentos presenciais hoje.
              </p>
            </div>
            <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 rounded-[2.5rem] p-8 text-white shadow-xl space-y-6">
              <div className="flex items-center justify-between">
                <h4 className="text-lg font-bold">Minha Meta do Mês</h4>
                <Award className="w-6 h-6 text-indigo-300" />
              </div>
              
              {!currentGoal ? (
                 <p className="text-sm text-indigo-200 font-medium">Você ainda não possui uma meta definida para este mês. Fale com a administração.</p>
              ) : (
                <>
                  {currentGoal.target_revenue > 0 && (
                    <div className="space-y-2">
                      <div className="flex justify-between text-sm font-medium">
                        <span className="text-indigo-200">Financeiro</span>
                        <span>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(currentGoal.current_revenue || 0)} / {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(currentGoal.target_revenue)}</span>
                      </div>
                      <div className="w-full bg-indigo-900/50 rounded-full h-2">
                        <div className="bg-emerald-400 h-2 rounded-full transition-all duration-1000" style={{ width: `${Math.min(100, ((currentGoal.current_revenue || 0) / currentGoal.target_revenue) * 100)}%` }} />
                      </div>
                    </div>
                  )}

                  {currentGoal.target_sessions > 0 && (
                    <div className="space-y-2">
                      <div className="flex justify-between text-sm font-medium">
                        <span className="text-indigo-200">Sessões</span>
                        <span>{currentGoal.current_sessions || 0} / {currentGoal.target_sessions}</span>
                      </div>
                      <div className="w-full bg-indigo-900/50 rounded-full h-2">
                        <div className="bg-sky-400 h-2 rounded-full transition-all duration-1000" style={{ width: `${Math.min(100, ((currentGoal.current_sessions || 0) / currentGoal.target_sessions) * 100)}%` }} />
                      </div>
                    </div>
                  )}
                  
                  {(!currentGoal.target_revenue && !currentGoal.target_sessions) && (
                     <p className="text-sm text-indigo-200 font-medium">A sua meta para este mês foi configurada como zero.</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══ ABA: AGENDA PESSOAL ══════════════════════════════════════════════ */}
      {activeTab === 'agenda-pessoal' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-8 rounded-[2.5rem] border border-slate-100 shadow-sm">
            <div>
              <h3 className="text-2xl font-bold text-slate-900 flex items-center gap-3">
                <CalendarOff className="w-7 h-7 text-orange-500" />
                Agenda Pessoal
              </h3>
              <p className="text-sm text-slate-500 font-medium mt-1">
                Bloqueie horários por férias, consultas ou compromissos. Esses períodos ficarão indisponíveis para novos agendamentos.
              </p>
            </div>
            <button
              onClick={() => {
                setNewBlock({ date_start: '', time_start: '08:00', date_end: '', time_end: '18:00', reason: 'Indisponível', notes: '', all_day: false });
                setShowBlockCreateModal(true);
              }}
              className="shrink-0 px-6 py-3.5 bg-orange-500 text-white rounded-2xl text-sm font-bold hover:bg-orange-600 transition-all shadow-xl shadow-orange-100 flex items-center gap-2"
            >
              <Plus className="w-5 h-5" />
              Novo Bloqueio
            </button>
          </div>

          {/* Blocks list */}
          <div className="bg-white rounded-[2.5rem] border border-slate-100 shadow-sm overflow-hidden">
            {scheduleBlocks.length === 0 ? (
              <div className="py-20 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-slate-50 border border-slate-100 flex items-center justify-center">
                  <CalendarOff className="w-8 h-8 text-slate-300" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-700">Nenhum bloqueio ativo</h4>
                  <p className="text-sm text-slate-400 font-medium mt-1">Crie bloqueios para fechar horários quando estiver indisponível.</p>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-50">
                {scheduleBlocks.map((block) => {
                  const start = new Date(block.start_time);
                  const end = new Date(block.end_time);
                  const isPast = end < new Date();
                  return (
                    <div
                      key={block.id}
                      className={cn(
                        'flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-8 py-6 transition-all',
                        isPast ? 'opacity-40' : 'hover:bg-slate-50/50'
                      )}
                    >
                      <div className="flex items-start gap-4">
                        <div className={cn('p-3 rounded-2xl border shrink-0', getBlockStyle(block.reason))}>
                          <BanIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={cn('px-3 py-1 rounded-full text-xs font-black border', getBlockStyle(block.reason))}>
                              {block.reason}
                            </span>
                            {block.all_day && (
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-500 rounded-full text-[10px] font-bold">Dia Inteiro</span>
                            )}
                            {isPast && (
                              <span className="px-2 py-0.5 bg-slate-50 text-slate-400 rounded-full text-[10px] font-bold">Expirado</span>
                            )}
                          </div>
                          <p className="mt-1 font-bold text-slate-800 text-sm">
                            {start.toLocaleDateString('pt-BR')} {block.all_day ? '' : start.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            {' → '}
                            {end.toLocaleDateString('pt-BR')} {block.all_day ? '' : end.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                          {block.notes && (
                            <p className="text-xs text-slate-500 font-medium mt-0.5">{block.notes}</p>
                          )}
                        </div>
                      </div>
                      {!isPast && (
                        <button
                          onClick={() => handleDeleteBlock(block.id)}
                          className="shrink-0 p-3 text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all"
                          title="Remover bloqueio"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Info box */}
          <div className="p-6 bg-orange-50 border border-orange-100 rounded-2xl flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-orange-500 shrink-0 mt-0.5" />
            <div className="text-sm text-orange-700 font-medium">
              <strong className="font-bold">Como funciona:</strong> Quando você cria um bloqueio, os horários correspondentes ficam automaticamente indisponíveis na agenda — nenhum novo agendamento poderá ser criado nesse período. Os bloqueios são visíveis para a administração e secretaria.
            </div>
          </div>
        </div>
      )}

      {/* Modal: Criar Bloqueio Pessoal */}
      {showBlockCreateModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-lg shadow-2xl border border-slate-100 overflow-hidden">
            <div className="flex items-center justify-between px-8 py-6 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-orange-50 rounded-2xl">
                  <CalendarOff className="w-5 h-5 text-orange-500" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-lg">Novo Bloqueio</h3>
                  <p className="text-xs text-slate-400 font-medium">Fechar horário na agenda</p>
                </div>
              </div>
              <button onClick={() => setShowBlockCreateModal(false)} className="p-2.5 hover:bg-slate-100 rounded-xl transition-colors text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-8 space-y-6">
              {/* Motivo */}
              <div className="space-y-3">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Motivo</label>
                <div className="grid grid-cols-2 gap-2">
                  {BLOCK_REASONS.map(r => (
                    <button
                      key={r.value}
                      onClick={() => setNewBlock(b => ({ ...b, reason: r.value }))}
                      className={cn(
                        'px-4 py-3 rounded-xl text-xs font-bold border-2 transition-all text-left',
                        newBlock.reason === r.value
                          ? `${r.color} border-current shadow-sm`
                          : 'border-slate-100 text-slate-500 hover:border-slate-300'
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dia Inteiro toggle */}
              <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-100">
                <div>
                  <p className="font-bold text-slate-700 text-sm">Dia Inteiro</p>
                  <p className="text-xs text-slate-400 font-medium">Bloqueia das 00:00 às 23:59</p>
                </div>
                <button
                  onClick={() => setNewBlock(b => ({ ...b, all_day: !b.all_day }))}
                  className={cn(
                    'relative inline-flex h-7 w-12 items-center rounded-full transition-colors border-2',
                    newBlock.all_day ? 'bg-orange-500 border-orange-500' : 'bg-slate-200 border-slate-200'
                  )}
                >
                  <span className={cn('inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform', newBlock.all_day ? 'translate-x-6' : 'translate-x-0.5')} />
                </button>
              </div>

              {/* Date/Time fields */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Data Início</label>
                  <input
                    type="date"
                    value={newBlock.date_start}
                    min={new Date().toISOString().split('T')[0]}
                    onChange={e => setNewBlock(b => ({ ...b, date_start: e.target.value, date_end: b.date_end || e.target.value }))}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-orange-500/20 font-bold text-slate-700 text-sm"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Data Fim</label>
                  <input
                    type="date"
                    value={newBlock.date_end}
                    min={newBlock.date_start || new Date().toISOString().split('T')[0]}
                    onChange={e => setNewBlock(b => ({ ...b, date_end: e.target.value }))}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-orange-500/20 font-bold text-slate-700 text-sm"
                  />
                </div>
              </div>

              {!newBlock.all_day && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Hora Início</label>
                    <input
                      type="time"
                      value={newBlock.time_start}
                      onChange={e => setNewBlock(b => ({ ...b, time_start: e.target.value }))}
                      className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-orange-500/20 font-bold text-slate-700 text-sm"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Hora Fim</label>
                    <input
                      type="time"
                      value={newBlock.time_end}
                      onChange={e => setNewBlock(b => ({ ...b, time_end: e.target.value }))}
                      className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-orange-500/20 font-bold text-slate-700 text-sm"
                    />
                  </div>
                </div>
              )}

              {/* Observação */}
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Observação (opcional)</label>
                <textarea
                  value={newBlock.notes}
                  onChange={e => setNewBlock(b => ({ ...b, notes: e.target.value }))}
                  placeholder="Ex.: Viagem a trabalho, retorno dia 15..."
                  rows={2}
                  className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:ring-2 focus:ring-orange-500/20 font-medium text-slate-700 text-sm resize-none"
                />
              </div>
            </div>

            <div className="px-8 py-5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-3">
              <button
                onClick={() => setShowBlockCreateModal(false)}
                className="px-5 py-3 rounded-xl font-bold text-sm text-slate-600 hover:bg-slate-200 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateBlock}
                disabled={savingBlock || !newBlock.date_start || !newBlock.date_end}
                className="px-7 py-3.5 bg-orange-500 disabled:bg-orange-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-orange-100 transition-all hover:bg-orange-600 active:scale-95 flex items-center gap-2"
              >
                {savingBlock ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarOff className="w-4 h-4" />}
                Criar Bloqueio
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'history' && (
        <div className="bg-white rounded-[3rem] border border-slate-100 shadow-sm overflow-hidden p-10 space-y-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <h3 className="text-2xl font-bold text-slate-900">Histórico de Atendimentos</h3>
                <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200 w-fit">
                    {['mes', 'trimestre', 'ano'].map(p => (
                        <button 
                            key={p} 
                            onClick={() => setPeriodFilter(p)}
                            className={cn(
                                "px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                                periodFilter === p ? "bg-white text-indigo-600 shadow-sm" : "text-slate-400 hover:text-slate-600"
                            )}
                        >
                            {p === 'mes' ? 'Mensal' : p === 'trimestre' ? 'Trimestral' : 'Anual'}
                        </button>
                    ))}
                </div>
            </div>
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
                <table className="w-full text-left">
                    <thead className="bg-slate-50 sticky top-0 z-10 shadow-sm">
                        <tr>
                            <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Data / Hora</th>
                            <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Paciente</th>
                            <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Serviço</th>
                            <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Observação (Sec.)</th>
                            <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Status</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                        {paginatedHistory.map((app) => (
                            <tr key={app.id} className="hover:bg-slate-50/50 transition-all">
                                <td className="px-10 py-6">
                                   <p className="font-bold text-slate-900">{new Date(app.start_time).toLocaleDateString()}</p>
                                   <p className="text-xs text-slate-500 font-medium">{new Date(app.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                                </td>
                                <td className="px-10 py-6 font-bold text-slate-900">{app.patients?.name || 'Paciente'}</td>
                                <td className="px-10 py-6 text-slate-500 font-medium">{app.service_type || 'Terapia'}</td>
                                <td className="px-10 py-6">
                                  {app.notes ? (
                                    <div className="flex items-start gap-1.5 p-2 bg-amber-50 rounded-xl text-[10px] text-amber-700 font-bold border border-amber-200 max-w-[200px]" title={app.notes}>
                                      <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                                      <span className="line-clamp-2">{app.notes}</span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-300 text-xs font-medium">—</span>
                                  )}
                                </td>
                                <td className="px-10 py-6 text-right">
                                   <span className={cn(
                                       "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest",
                                       app.status === 'completed' ? "bg-emerald-50 text-emerald-600" :
                                       app.status === 'cancelled' ? "bg-rose-50 text-rose-600" :
                                       (app.status === 'confirmed' || app.status === 'confirmado') ? "bg-sky-50 text-sky-600" : "bg-slate-100 text-slate-500"
                                   )}>
                                       {app.status === 'completed' ? 'Concluído' : 
                                        app.status === 'cancelled' ? 'Cancelado' : 
                                        (app.status === 'confirmed' || app.status === 'confirmado') ? 'Confirmado' : 'Agendado'}
                                   </span>
                                </td>
                            </tr>
                        ))}
                        {filteredHistory.length === 0 && (
                            <tr>
                                <td colSpan={5} className="py-20 text-center text-slate-400 font-medium">Nenhum atendimento encontrado neste período.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
            {totalHistoryPages > 1 && (
              <div className="p-6 border-t border-slate-100 flex items-center justify-between bg-slate-50/30">
                <button 
                  onClick={() => setHistoryPage(p => Math.max(p - 1, 1))} 
                  disabled={historyPage === 1}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Anterior
                </button>
                <span className="text-sm font-bold text-slate-400">Pág. {historyPage} / {totalHistoryPages}</span>
                <button 
                  onClick={() => setHistoryPage(p => Math.min(p + 1, totalHistoryPages))} 
                  disabled={historyPage === totalHistoryPages}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Próxima
                </button>
              </div>
            )}
        </div>
      )}

      {activeTab === 'patients' && (
        <div className="space-y-8">
            <div className="bg-white p-10 rounded-[3rem] border border-slate-100 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
                    <h3 className="text-2xl font-bold text-slate-900">Meus Pacientes Ativos</h3>
                    <div className="relative">
                        <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                        <input 
                          value={patientsSearch}
                          onChange={(e) => setPatientsSearch(e.target.value)}
                          className="pl-12 pr-6 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none w-full md:w-80 font-medium" 
                          placeholder="Buscar paciente..." 
                        />
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {paginatedPatients.map((p, idx) => (
                        <div key={p.id} className="p-8 rounded-[2.5rem] border border-slate-100 bg-slate-50/30 hover:bg-white hover:shadow-xl transition-all group">
                            <div className="flex items-center justify-between mb-6">
                                <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center font-bold text-xl shadow-sm text-indigo-600">
                                    {p.name?.charAt(0)}
                                </div>
                                <span className="px-3 py-1 bg-emerald-50 text-emerald-600 rounded-full text-[10px] font-black uppercase tracking-widest">Ativo</span>
                            </div>
                            <h4 className="text-xl font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">{p.name}</h4>
                            <p className="text-sm text-slate-500 mt-1 font-medium">{p.phone || 'Sem telefone'}</p>
                            <div className="mt-6 pt-6 border-t border-slate-100 flex gap-2">
                                <button 
                                    onClick={() => {
                                      startActiveSession({
                                        id: `adhoc-${p.id}`,
                                        patientId: p.id,
                                        patient: p.name,
                                        time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
                                        type: 'Presencial',
                                        therapy: 'Terapia Integrativa',
                                        therapistId: currentTherapist?.id || '',
                                        therapist: currentTherapist?.name || 'Terapeuta'
                                      });
                                      setShowSessionLoggerModal(true);
                                    }}
                                    className="flex-1 py-3 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-1.5 shadow-md shadow-indigo-100"
                                >
                                    <PlayCircle className="w-4 h-4 text-white" /> Iniciar Atendimento
                                </button>
                                <button 
                                    onClick={() => { setSelectedPatient(p); setShowRecordModal(true); }}
                                    className="p-3 bg-white border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-100 transition-all"
                                    title="Prontuário Rápido"
                                >
                                    <ClipboardList className="w-4 h-4" />
                                </button>
                                <button 
                                    onClick={() => { setProfilePatient(p); setShowProfileModal(true); }}
                                    className="p-3 bg-white border border-slate-200 rounded-xl text-slate-400 hover:text-indigo-600 hover:border-indigo-600 transition-all"
                                    title="Visão 360º"
                                >
                                    <History className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                    ))}
                    {filteredAssignedPatients.length === 0 && (
                      <p className="col-span-full py-10 text-center text-slate-400 font-medium">Nenhum paciente ativo encontrado.</p>
                    )}
                </div>
                {totalPatientsPages > 1 && (
                  <div className="mt-8 pt-6 border-t border-slate-100 flex items-center justify-between">
                    <button 
                      onClick={() => setPatientsPage(p => Math.max(p - 1, 1))} 
                      disabled={patientsPage === 1}
                      className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                    >
                      Anterior
                    </button>
                    <span className="text-sm font-bold text-slate-400">Pág. {patientsPage} / {totalPatientsPages}</span>
                    <button 
                      onClick={() => setPatientsPage(p => Math.min(p + 1, totalPatientsPages))} 
                      disabled={patientsPage === totalPatientsPages}
                      className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                    >
                      Próxima
                    </button>
                  </div>
                )}
            </div>
        </div>
      )}

      {activeTab === 'commissions' && (
        <div className="space-y-10">
            {/* Filter */}
            <div className="flex items-center justify-between bg-white p-6 rounded-[2.5rem] border border-slate-100 shadow-sm">
               <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Filter className="w-5 h-5 text-indigo-600" /> Período de Apuração</h3>
               <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
                    {['mes', 'trimestre', 'ano'].map(p => (
                        <button 
                            key={p} 
                            onClick={() => setPeriodFilter(p)}
                            className={cn(
                                "px-6 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all",
                                periodFilter === p ? "bg-white text-indigo-600 shadow-sm" : "text-slate-400 hover:text-slate-600"
                            )}
                        >
                            {p === 'mes' ? 'Mensal' : p === 'trimestre' ? 'Trimestral' : 'Anual'}
                        </button>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                <div className="bg-white p-10 rounded-[3rem] border border-slate-100 shadow-sm relative overflow-hidden">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Total Devido à Clínica</p>
                    <h3 className="text-4xl font-black text-amber-600">R$ {totalCommissions.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</h3>
                    <p className="text-xs text-amber-600 font-bold mt-2 flex items-center gap-1"><TrendingUp className="w-4 h-4" /> Atualizado</p>
                </div>
                <div className="bg-white p-10 rounded-[3rem] border border-slate-100 shadow-sm">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Sessões Faturadas</p>
                    <h3 className="text-4xl font-black text-slate-900">{filteredCommissions.length}</h3>
                    <p className="text-xs text-slate-400 font-bold mt-2 italic">Apenas concluídas</p>
                </div>
                <div className="bg-slate-900 p-10 rounded-[3rem] text-white shadow-xl">
                    <p className="text-[10px] font-black text-white/50 uppercase tracking-widest mb-2">Acerto com a Clínica</p>
                    <h3 className="text-4xl font-black">R$ {totalCommissions.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</h3>
                    <p className="text-xs text-white/70 font-bold mt-2">Vencimento: Dia 05</p>
                </div>
            </div>

            <div className="bg-white border border-slate-100 rounded-[3rem] shadow-sm overflow-hidden">
                <div className="p-10 border-b border-slate-50 flex items-center justify-between">
                    <h3 className="text-2xl font-bold text-slate-900">Extrato de Taxas</h3>
                    <button className="text-slate-900 font-bold text-sm">Exportar PDF</button>
                </div>
                <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
                    <table className="w-full text-left">
                        <thead className="bg-slate-50 sticky top-0 z-10">
                            <tr>
                                <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Data</th>
                                <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Paciente</th>
                                <th className="px-10 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Valor Base</th>
                                <th className="px-10 py-6 text-[10px] font-black text-amber-600 uppercase tracking-widest text-right">Taxa da Clínica</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {paginatedCommissions.map((c) => (
                                <tr key={c.id} className="hover:bg-slate-50/50 transition-all">
                                    <td className="px-10 py-6 font-medium text-slate-500">{new Date(c.calculated_at).toLocaleDateString()}</td>
                                    <td className="px-10 py-6 font-bold text-slate-900">Sessão Realizada</td>
                                    <td className="px-10 py-6 text-center text-slate-500">R$ {(c.amount * 2).toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td>
                                    <td className="px-10 py-6 text-right font-black text-amber-600 text-lg">R$ {c.amount.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td>
                                </tr>
                            ))}
                            {filteredCommissions.length === 0 && (
                                <tr>
                                    <td colSpan={4} className="py-20 text-center text-slate-400 font-medium">Nenhuma taxa de sala registrada neste período.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                {totalCommissionsPages > 1 && (
                  <div className="p-6 border-t border-slate-100 flex items-center justify-between bg-slate-50/30">
                    <button 
                      onClick={() => setCommissionsPage(p => Math.max(p - 1, 1))} 
                      disabled={commissionsPage === 1}
                      className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                    >
                      Anterior
                    </button>
                    <span className="text-sm font-bold text-slate-400">Pág. {commissionsPage} / {totalCommissionsPages}</span>
                    <button 
                      onClick={() => setCommissionsPage(p => Math.min(p + 1, totalCommissionsPages))} 
                      disabled={commissionsPage === totalCommissionsPages}
                      className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                    >
                      Próxima
                    </button>
                  </div>
                )}
            </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* MEUS REPASSES — Transparência total para o terapeuta            */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'repasses' && (
        <div className="space-y-8 animate-in fade-in duration-300">
          {/* KPIs */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 shadow-sm">
              <p className="text-[10px] font-black text-amber-600 uppercase tracking-widest mb-2">Aguardando Pagamento</p>
              <h3 className="text-3xl font-black text-slate-900">R$ {totalPendingNet.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h3>
              <p className="text-xs text-slate-400 mt-2 font-medium">{pendingPayouts.length} repasse(s) pendente(s)</p>
            </div>
            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 shadow-sm">
              <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-2">Total Recebido (Histórico)</p>
              <h3 className="text-3xl font-black text-slate-900">R$ {totalPaidNet.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h3>
              <p className="text-xs text-slate-400 mt-2 font-medium">{paidPayouts.length} repasse(s) pago(s)</p>
            </div>
            <div className="bg-slate-900 p-8 rounded-[2.5rem] text-white shadow-xl">
              <p className="text-[10px] font-black text-white/50 uppercase tracking-widest mb-2">Total de Repasses</p>
              <h3 className="text-3xl font-black">{payouts.length}</h3>
              <p className="text-xs text-white/60 mt-2 font-medium">Ao longo de todo o período</p>
            </div>
          </div>

          {/* Pending Payouts */}
          {pendingPayouts.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-[2.5rem] p-8">
              <h4 className="text-lg font-bold text-amber-800 flex items-center gap-2 mb-5">
                <Clock className="w-5 h-5" /> Repasses Pendentes
              </h4>
              <div className="space-y-3">
                {pendingPayouts.map((p: any) => {
                  const patientsList = getPatientsForPayout(p);
                  return (
                    <div key={p.id} className="bg-white rounded-2xl p-5 border border-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="font-black text-slate-900">{MONTHS[(p.month || 1) - 1]} / {p.year}</p>
                        {patientsList !== '—' && (
                          <p className="text-xs text-slate-500 font-medium mt-1">
                            Pacientes: <span className="text-slate-800 font-bold">{patientsList}</span>
                          </p>
                        )}
                        <div className="flex gap-4 mt-2 text-xs text-slate-500 font-medium">
                          <span>Bruto: R$ {(p.gross_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          <span className="text-indigo-600">Taxa clínica: R$ {(p.clinic_share || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-xs text-slate-400 font-medium">Seu repasse</p>
                          <p className="font-black text-emerald-600 text-xl">R$ {(p.therapist_net || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                        </div>
                        <span className="px-3 py-1.5 bg-amber-100 text-amber-700 rounded-full text-xs font-black uppercase border border-amber-200">Aguardando</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* History Table */}
          <div className="bg-white border border-slate-100 rounded-[3rem] shadow-sm overflow-hidden">
            <div className="p-8 border-b border-slate-100">
              <h4 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-emerald-600" /> Histórico Completo de Repasses
              </h4>
              <p className="text-sm text-slate-400 mt-1">Transparência total: veja todos os repasses, como foram calculados e quando foram pagos.</p>
            </div>
            <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 sticky top-0 z-10">
                  <tr>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Período</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Pacientes</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Faturamento Bruto</th>
                    <th className="px-8 py-5 text-[10px] font-black text-indigo-600 uppercase tracking-widest">Taxa Clínica</th>
                    <th className="px-8 py-5 text-[10px] font-black text-emerald-600 uppercase tracking-widest">Valor Líquido</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Data Pagamento</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {paginatedPayouts.map((p: any) => (
                    <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-8 py-5 font-bold text-slate-900">{MONTHS[(p.month || 1) - 1]} / {p.year}</td>
                      <td className="px-8 py-5 text-xs text-slate-600 font-semibold max-w-[200px] truncate" title={getPatientsForPayout(p)}>{getPatientsForPayout(p)}</td>
                      <td className="px-8 py-5 font-medium text-slate-700">R$ {(p.gross_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                      <td className="px-8 py-5">
                        <div>
                          <p className="font-bold text-indigo-600">R$ {(p.clinic_share || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                          <p className="text-[10px] text-slate-400">{p.gross_total > 0 ? Math.round((p.clinic_share / p.gross_total) * 100) : 0}% do bruto</p>
                        </div>
                      </td>
                      <td className="px-8 py-5 font-black text-emerald-600 text-lg">R$ {(p.therapist_net || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                      <td className="px-8 py-5 text-slate-400 text-sm font-medium">{p.paid_at ? new Date(p.paid_at).toLocaleDateString('pt-BR') : '—'}</td>
                      <td className="px-8 py-5 text-right">
                        <span className={cn(
                          "px-3 py-1.5 rounded-full text-[10px] font-black uppercase border",
                          p.status === 'paid'
                            ? "bg-emerald-50 text-emerald-600 border-emerald-200"
                            : "bg-amber-50 text-amber-600 border-amber-200"
                        )}>
                          {p.status === 'paid' ? '✅ Pago' : '⏳ Pendente'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {payouts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-20 text-center text-slate-400 font-medium">
                        Nenhum repasse registrado ainda. Os repasses aparecem aqui assim que a clínica os processa.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {totalPayoutsPages > 1 && (
              <div className="p-6 border-t border-slate-100 flex items-center justify-between bg-slate-50/30">
                <button 
                  onClick={() => setPayoutsPage(p => Math.max(p - 1, 1))} 
                  disabled={payoutsPage === 1}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Anterior
                </button>
                <span className="text-sm font-bold text-slate-400">Pág. {payoutsPage} / {totalPayoutsPages}</span>
                <button 
                  onClick={() => setPayoutsPage(p => Math.min(p + 1, totalPayoutsPages))} 
                  disabled={payoutsPage === totalPayoutsPages}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Próxima
                </button>
              </div>
            )}
          </div>

          {/* Extrato Detalhado de Atendimentos */}
          <div className="bg-white border border-slate-100 rounded-[3rem] shadow-sm overflow-hidden">
            <div className="p-8 border-b border-slate-100">
              <h4 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" /> Extrato Detalhado de Atendimentos
              </h4>
              <p className="text-sm text-slate-400 mt-1">Lista de atendimentos faturados e pagos no período, com a identificação de cada paciente e comissões.</p>
            </div>
            <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 sticky top-0 z-10">
                  <tr>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Data</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Paciente</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Serviço / Descrição</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest">Origem</th>
                    <th className="px-8 py-5 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Valor Bruto</th>
                    <th className="px-8 py-5 text-[10px] font-black text-indigo-600 uppercase tracking-widest text-center">Taxa Clínica</th>
                    <th className="px-8 py-5 text-[10px] font-black text-emerald-600 uppercase tracking-widest text-right">Seu Repasse (Línguo)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {paginatedPaymentsList.map((p: any) => {
                    const clinicRate = (p.referral_source || 'therapist') === 'clinic'
                      ? (currentTherapist?.commission_rate_clinic ?? 50)
                      : (currentTherapist?.commission_rate_self ?? 25);
                    const grossValue = Math.abs(p.amount);
                    const clinicShare = grossValue * (clinicRate / 100);
                    const therapistNet = grossValue - clinicShare;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-8 py-5 text-sm text-slate-500 font-medium font-mono">
                          {new Date(p.created_at).toLocaleDateString('pt-BR')}
                        </td>
                        <td className="px-8 py-5 font-bold text-slate-900">
                          {p.patients?.name || 'Paciente'}
                        </td>
                        <td className="px-8 py-5 font-medium text-slate-700">
                          {p.description}
                        </td>
                        <td className="px-8 py-5">
                          <span className={cn(
                            "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider",
                            p.referral_source === 'clinic' ? "bg-indigo-50 text-indigo-600" : "bg-emerald-50 text-emerald-600"
                          )}>
                            {p.referral_source === 'clinic' ? '🏥 Clínica' : '👨‍⚕️ Terapeuta'}
                          </span>
                        </td>
                        <td className="px-8 py-5 text-center font-bold text-slate-700">
                          R$ {grossValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-8 py-5 text-center font-bold text-indigo-600">
                          R$ {clinicShare.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          <span className="text-[10px] text-slate-400 font-medium block">({clinicRate}%)</span>
                        </td>
                        <td className="px-8 py-5 text-right font-black text-emerald-600 text-lg">
                          R$ {therapistNet.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                          <span className="text-[10px] text-slate-400 font-medium block">({100 - clinicRate}%)</span>
                        </td>
                      </tr>
                    );
                  })}
                  {therapistPayments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-20 text-center text-slate-400 font-medium">
                        Nenhum atendimento faturado ou pago registrado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {totalPaymentsPages > 1 && (
              <div className="p-6 border-t border-slate-100 flex items-center justify-between bg-slate-50/30">
                <button 
                  onClick={() => setPaymentsPage(p => Math.max(p - 1, 1))} 
                  disabled={paymentsPage === 1}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Anterior
                </button>
                <span className="text-sm font-bold text-slate-400">Pág. {paymentsPage} / {totalPaymentsPages}</span>
                <button 
                  onClick={() => setPaymentsPage(p => Math.min(p + 1, totalPaymentsPages))} 
                  disabled={paymentsPage === totalPaymentsPages}
                  className="px-5 py-2 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-40 text-sm hover:bg-slate-50 cursor-pointer animate-in fade-in"
                >
                  Próxima
                </button>
              </div>
            )}
          </div>

          {/* Explanation Box */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-sm text-slate-600">
            <h5 className="font-black text-slate-800 mb-3 flex items-center gap-2"><Percent className="w-4 h-4 text-indigo-600" /> Como é calculado o seu repasse?</h5>
            <ul className="space-y-2 text-slate-500">
              <li className="flex items-start gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-500 mt-1.5 shrink-0" />
                <span><strong className="text-slate-700">Paciente indicado pela clínica</strong>: a clínica retém uma porcentagem (ex: 50%) do valor da sessão. O restante (50%) é o seu repasse.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                <span><strong className="text-slate-700">Paciente que você trouxe</strong>: a clínica retém uma porcentagem menor (ex: 25%). O restante (75%) é o seu repasse.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-2 h-2 rounded-full bg-slate-400 mt-1.5 shrink-0" />
                <span><strong className="text-slate-700">Não há taxa de sala separada.</strong> O uso do espaço já está incluído na porcentagem da clínica — nenhum valor extra é descontado.</span>
              </li>
            </ul>
            <p className="mt-3 text-xs text-slate-400 font-medium">Os percentuais exatos são configurados individualmente pela administração. Em caso de dúvidas, entre em contato.</p>
          </div>
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="max-w-4xl mx-auto space-y-10">
            {/* Foto e Informações Básicas */}
            <div className="bg-white p-12 rounded-[3rem] border border-slate-100 shadow-sm flex flex-col items-center text-center">
                <label htmlFor="avatar-upload" className="cursor-pointer block">
                  <div className="w-32 h-32 rounded-[2.5rem] flex items-center justify-center text-white text-5xl font-black mb-8 shadow-2xl shadow-indigo-100 relative group bg-indigo-600 overflow-hidden">
                      {profile?.photo_url ? (
                          <img src={profile.photo_url} alt="Foto do Terapeuta" className="w-full h-full object-cover" />
                      ) : (
                          profile?.name?.charAt(0) || 'T'
                      )}
                      <div className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-xs font-bold gap-1">
                          <Camera className="w-8 h-8 text-white" />
                          <span>Alterar Foto</span>
                      </div>
                  </div>
                </label>
                
                <div className="w-full max-w-lg mx-auto space-y-6">
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-left block w-full">Nome Completo</label>
                        <input 
                            value={profile?.name || ''} 
                            onChange={(e) => setProfile({...profile, name: e.target.value})}
                            className="text-xl font-black text-slate-900 w-full bg-slate-50 px-6 py-4 outline-none focus:ring-2 focus:ring-indigo-500/20 rounded-2xl border border-slate-100"
                        />
                    </div>
                    
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-left block w-full">Foto de Perfil</label>
                        <div className="flex gap-4 items-center">
                            <input 
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      handleUploadPhoto(file);
                                      e.target.value = '';
                                    }
                                }}
                                className="hidden"
                                id="avatar-upload"
                            />
                            <label htmlFor="avatar-upload" className="cursor-pointer bg-indigo-50 text-indigo-600 px-6 py-4 rounded-2xl border border-indigo-100 font-bold hover:bg-indigo-100 transition-colors flex items-center justify-center text-sm w-full">
                                <ImageIcon className="w-5 h-5 mr-2" /> Fazer Upload da Foto (500x500)
                            </label>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-left block w-full">Cargo / Especialidade</label>
                            <input 
                                value={profile?.role || ''} 
                                onChange={(e) => setProfile({...profile, role: e.target.value})}
                                className="text-slate-500 font-medium text-sm w-full bg-slate-50 px-6 py-4 rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500/20 border border-slate-100"
                                placeholder="Psicólogo"
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-left block w-full">Registro Profissional</label>
                            <input 
                                value={profile?.registration_number || ''} 
                                onChange={(e) => setProfile({...profile, registration_number: e.target.value})}
                                className="text-slate-500 font-medium text-sm w-full bg-slate-50 px-6 py-4 rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500/20 border border-slate-100"
                                placeholder="CRP/CRM"
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Modalidade de Atendimento */}
            <div className="bg-white p-12 rounded-[3rem] border border-slate-100 shadow-sm space-y-8">
                <div>
                   <h4 className="text-2xl font-bold text-slate-900 flex items-center gap-3">
                       <MapPin className="w-7 h-7 text-indigo-600" /> Modalidade de Atendimento
                   </h4>
                   <p className="text-slate-500 text-sm mt-2 font-medium">Isso será utilizado pelo robô do WhatsApp na hora de oferecer as opções aos pacientes.</p>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                        { id: 'presencial', label: 'Presencial', icon: User },
                        { id: 'online', label: 'Online (Telemedicina)', icon: Video },
                        { id: 'ambos', label: 'Ambos (Híbrido)', icon: MonitorSmartphone }
                    ].map(mod => (
                        <button
                            key={mod.id}
                            onClick={() => setProfile({...profile, modality: mod.id})}
                            className={cn(
                                "p-6 rounded-2xl border-2 font-bold flex flex-col items-center justify-center gap-4 transition-all hover:scale-[1.02]",
                                profile?.modality === mod.id 
                                    ? "bg-indigo-50 border-indigo-600 text-indigo-700 shadow-lg shadow-indigo-100" 
                                    : "bg-white border-slate-200 text-slate-500 hover:border-indigo-300"
                            )}
                        >
                            <mod.icon className={cn("w-8 h-8", profile?.modality === mod.id ? "text-indigo-600" : "text-slate-400")} />
                            {mod.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Configuração de Horários (Working Hours) */}
            <div className="bg-white p-12 rounded-[3rem] border border-slate-100 shadow-sm space-y-10">
                <div>
                   <h4 className="text-2xl font-bold text-slate-900 flex items-center gap-3">
                       <Clock className="w-7 h-7 text-indigo-600" /> Grade de Horários
                   </h4>
                   <p className="text-slate-500 text-sm mt-2 font-medium">Defina os blocos de horário que você está disponível para agendamentos automáticos.</p>
                </div>

                <div className="space-y-4">
                    {profile?.working_hours && Object.keys(profile.working_hours).map((day) => (
                        <div key={day} className="p-6 bg-slate-50 rounded-3xl border border-slate-100">
                            <div className="flex items-center justify-between mb-4">
                               <span className="font-bold text-slate-900 capitalize text-lg">{day}</span>
                               <button 
                                 onClick={() => handleAddHourBlock(day)}
                                 className="px-4 py-2 bg-white text-indigo-600 rounded-xl text-xs font-bold shadow-sm border border-slate-200 hover:border-indigo-600 transition-all flex items-center gap-1"
                               >
                                 <Plus className="w-3 h-3" /> Add Horário
                               </button>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                {profile.working_hours[day].map((h: string, idx: number) => (
                                    <div key={idx} className="flex items-center gap-2">
                                        <input 
                                            value={h} 
                                            onChange={(e) => handleUpdateHourBlock(day, idx, e.target.value)}
                                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl font-bold text-sm text-center outline-none focus:ring-2 focus:ring-indigo-500"
                                            placeholder="08:00 às 12:00"
                                        />
                                        <button 
                                          onClick={() => handleRemoveHourBlock(day, idx)}
                                          className="p-3 text-rose-400 hover:text-white hover:bg-rose-500 rounded-xl transition-all"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                ))}
                                {profile.working_hours[day].length === 0 && (
                                    <p className="text-slate-400 text-xs font-bold italic col-span-full py-2">Sem expediente neste dia.</p>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <button 
                onClick={handleSaveProfile}
                className="w-full py-6 bg-indigo-600 text-white rounded-[2rem] font-black text-xl hover:bg-indigo-700 transition-all shadow-2xl shadow-indigo-200 flex justify-center items-center gap-3"
            >
                {loading ? <Clock className="w-6 h-6 animate-spin" /> : <Save className="w-6 h-6" />}
                Salvar Meu Perfil
            </button>
        </div>
      )}

      {/* Record Modal */}
      {showRecordModal && selectedPatient && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-6 animate-in fade-in duration-300">
           <div className="bg-white rounded-[3rem] w-full max-w-2xl shadow-2xl border border-slate-100 overflow-hidden">
              <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                 <div className="flex items-center gap-4">
                    <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg"><ClipboardList className="w-6 h-6" /></div>
                    <div>
                        <h3 className="text-2xl font-black text-slate-900 tracking-tight">Prontuário Digital</h3>
                        <p className="text-sm text-slate-400 font-medium">Paciente: {selectedPatient.name}</p>
                    </div>
                 </div>
                 <button onClick={() => { setShowRecordModal(false); setSelectedPatient(null); }} className="p-2 hover:bg-white rounded-full text-slate-400 transition-all border border-transparent hover:border-slate-200"><X className="w-6 h-6" /></button>
              </div>
              <div className="p-8 space-y-6 max-h-[75vh] overflow-y-auto">
                 {/* Pacotes Ativos */}
                 {patientPackages.length > 0 && (
                    <div className="space-y-3 mb-6">
                       <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Award className="w-4 h-4 text-indigo-600"/> Pacotes Ativos</h4>
                       {patientPackages.map(pkg => {
                          const progress = Math.min((pkg.used_sessions / pkg.total_sessions) * 100, 100);
                          return (
                             <div key={pkg.id} className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl">
                                <div className="flex justify-between items-center mb-2">
                                   <p className="font-bold text-indigo-900">{pkg.services?.name}</p>
                                   <p className="text-xs font-black text-indigo-600 bg-white px-2 py-1 rounded-lg">{pkg.used_sessions} de {pkg.total_sessions} sessões</p>
                                </div>
                                <div className="w-full bg-indigo-100 rounded-full h-2.5">
                                   <div className="bg-indigo-600 h-2.5 rounded-full transition-all" style={{ width: `${progress}%` }}></div>
                                </div>
                             </div>
                          );
                       })}
                    </div>
                 )}
                 
                 <div className="flex gap-4 p-1.5 bg-slate-100 rounded-2xl w-fit">
                    {['evolution', 'anamnesis'].map(type => (
                        <button 
                            key={type}
                            onClick={() => setNewRecord({...newRecord, type})}
                            className={cn(
                                "px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all",
                                newRecord.type === type ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                            )}
                        >
                            {type === 'evolution' ? 'Evolução' : 'Anamnese'}
                        </button>
                    ))}
                 </div>
                 {newRecord.type === 'anamnesis' ? (() => {
                     if (!isResponsible) {
                       return (
                         <div className="py-12 px-6 text-center space-y-4 bg-slate-50 rounded-3xl border border-slate-200/60 animate-in zoom-in-95 duration-300">
                           <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 flex items-center justify-center text-amber-500 shadow-sm">
                             <AlertCircle className="w-6 h-6" />
                           </div>
                           <div className="space-y-1 max-w-sm mx-auto">
                             <h5 className="font-extrabold text-slate-900 text-lg">Acesso Restrito</h5>
                             <p className="text-xs text-slate-500 leading-relaxed font-medium">
                               Apenas o terapeuta responsável pelo acompanhamento deste paciente tem permissão para visualizar e editar a Ficha de Anamnese.
                             </p>
                           </div>
                           <div className="pt-2">
                             <button onClick={() => setNewRecord({...newRecord, type: 'evolution'})} className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm">
                               Voltar para Evolução
                             </button>
                           </div>
                         </div>
                       );
                     }

                     return (
                       <div className="space-y-6 animate-in fade-in duration-300">
                         {/* 2ª PARTE: ENTREVISTA PESSOAL DO TERAPEUTA */}
                         <div className="p-5 bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/70 rounded-2xl border border-indigo-200/80 shadow-sm space-y-3">
                           <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                             <div>
                               <div className="flex flex-wrap items-center gap-2">
                                 <h5 className="text-sm font-black text-slate-900">2ª Parte — Entrevista Pessoal (Terapeuta)</h5>
                                 <span className={cn(
                                   "px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase",
                                   hasPart2Filled(patientAnamnesis) ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                                 )}>
                                   {hasPart2Filled(patientAnamnesis) ? 'Preenchida' : 'Pendente de Entrevista'}
                                 </span>
                               </div>
                               <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                                 Complemento clínico preenchido por você em entrevista pessoal com o paciente (Linha do Tempo, Barômetro, Anamnese Clínica, HTP, Demanda e Programa).
                               </p>
                             </div>
                             <button
                               type="button"
                               onClick={() => setShowClinicalEvalModal(true)}
                               className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-md shadow-indigo-100 transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
                             >
                               <Sparkles className="w-3.5 h-3.5" />
                               {hasPart2Filled(patientAnamnesis) ? 'Editar 2ª Parte' : 'Preencher 2ª Parte (Entrevista)'}
                             </button>
                           </div>
                           {hasPart2Filled(patientAnamnesis) && patientAnamnesis?.responses?.clinical_evaluation && (
                             <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-indigo-100">
                               {patientAnamnesis.responses.clinical_evaluation.defined_demand && (
                                 <div className="p-3 bg-white rounded-xl border border-indigo-100">
                                   <p className="text-[9px] font-black text-indigo-600 uppercase tracking-widest mb-0.5">Demanda Definida</p>
                                   <p className="text-xs font-semibold text-slate-700 line-clamp-2">{patientAnamnesis.responses.clinical_evaluation.defined_demand}</p>
                                 </div>
                               )}
                               {patientAnamnesis.responses.clinical_evaluation.therapeutic_program && (
                                 <div className="p-3 bg-white rounded-xl border border-emerald-100">
                                   <p className="text-[9px] font-black text-emerald-700 uppercase tracking-widest mb-0.5">Programa Terapêutico</p>
                                   <p className="text-xs font-semibold text-slate-700 line-clamp-2">{patientAnamnesis.responses.clinical_evaluation.therapeutic_program}</p>
                                 </div>
                               )}
                             </div>
                           )}
                         </div>

                         {/* 1ª PARTE: FICHA INICIAL DO PACIENTE */}
                         <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                           <div>
                             <div className="flex items-center gap-2">
                               <h5 className="text-xs font-black text-slate-800 uppercase tracking-wide">1ª Parte — Ficha Inicial (Enviada ao Paciente)</h5>
                               <span className={cn(
                                 "px-2 py-0.5 rounded-full text-[9px] font-black uppercase",
                                 hasPart1Filled(patientAnamnesis) ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-200 text-slate-500"
                               )}>
                                 {hasPart1Filled(patientAnamnesis) ? 'Preenchida' : 'Aguardando'}
                               </span>
                             </div>
                             <p className="text-[11px] text-slate-500 font-medium">Triagem inicial respondida via link (não conta como avaliação clínica).</p>
                           </div>
                         </div>

                         {(activeTemplate?.fields?.length ? activeTemplate.fields : DEFAULT_ANAMNESIS_FIELDS).map((field: any, idx: number) => {
                             const val = editResponses[field.id] !== undefined ? editResponses[field.id] : '';
                             return (
                               <div key={field.id} className="space-y-2">
                                 <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">
                                   {field.label} {field.required && <span className="text-rose-500">*</span>}
                                 </label>
                                 {field.type === 'textarea' ? (
                                   <textarea 
                                     value={val}
                                     onChange={(e) => setEditResponses({...editResponses, [field.id]: e.target.value})}
                                     className="w-full px-6 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none min-h-[100px] focus:ring-4 focus:ring-indigo-500/10 transition-all font-medium text-slate-700"
                                     placeholder="Digite a resposta..."
                                   />
                                 ) : field.type === 'date' ? (
                                   <input 
                                     type="date"
                                     value={val}
                                     onChange={(e) => setEditResponses({...editResponses, [field.id]: e.target.value})}
                                     className="px-6 py-3 bg-slate-50 border border-slate-200 rounded-xl outline-none font-bold text-slate-700 focus:ring-4 focus:ring-indigo-500/10 transition-all"
                                   />
                                 ) : field.type === 'select' ? (
                                   <select 
                                     value={val}
                                     onChange={(e) => setEditResponses({...editResponses, [field.id]: e.target.value})}
                                     className="w-full px-6 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none font-bold text-slate-700 focus:ring-4 focus:ring-indigo-500/10 transition-all appearance-none cursor-pointer"
                                   >
                                     <option value="">Selecione...</option>
                                     {field.options && field.options.map((opt: string, i: number) => (
                                       <option key={i} value={opt}>{opt}</option>
                                     ))}
                                   </select>
                                 ) : field.type === 'yesno' ? (
                                   <div className="flex gap-2">
                                     {['Sim', 'Não'].map(opt => (
                                       <button
                                         key={opt}
                                         type="button"
                                         onClick={() => setEditResponses({...editResponses, [field.id]: opt})}
                                         className={cn(
                                           "px-5 py-2.5 rounded-xl text-xs font-bold border transition-all",
                                           val === opt 
                                             ? opt === 'Sim' ? "bg-indigo-600 text-white border-indigo-600" : "bg-slate-700 text-white border-slate-700"
                                             : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                                         )}
                                       >
                                         {opt}
                                       </button>
                                     ))}
                                   </div>
                                 ) : field.type === 'scale' ? (
                                   <div className="space-y-1">
                                     <div className="flex gap-1.5 flex-wrap">
                                       {Array.from({ length: 11 }, (_, i) => (
                                         <button
                                           key={i}
                                           type="button"
                                           onClick={() => setEditResponses({...editResponses, [field.id]: i})}
                                           className={cn(
                                             "w-9 h-9 rounded-lg text-xs font-bold border flex items-center justify-center transition-all",
                                             val === i ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200"
                                           )}
                                         >
                                           {i}
                                         </button>
                                       ))}
                                     </div>
                                   </div>
                                 ) : (
                                   <input 
                                     type="text"
                                     value={val}
                                     onChange={(e) => setEditResponses({...editResponses, [field.id]: e.target.value})}
                                     className="w-full px-6 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none font-medium text-slate-700 focus:ring-4 focus:ring-indigo-500/10 transition-all"
                                     placeholder="Digite a resposta..."
                                   />
                                 )}
                               </div>
                             );
                           })}
                         <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                           <button onClick={() => { setShowRecordModal(false); setSelectedPatient(null); }} className="px-8 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all">Fechar</button>
                           <button 
                             onClick={handleSendAnamnesisLink}
                             className="px-8 py-4 bg-emerald-50 text-emerald-600 rounded-2xl font-bold hover:bg-emerald-100 transition-all flex items-center gap-2 border border-emerald-200"
                           >
                             <MessageSquare className="w-5 h-5" /> Enviar Ficha (WhatsApp)
                           </button>
                           <button 
                             onClick={handleSaveAnamnesis}
                             className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-bold shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center gap-2"
                           >
                             <Save className="w-5 h-5" /> Salvar 1ª Parte
                           </button>
                         </div>
                       </div>
                     );
                  })() : (
                     <>
                        <div className="space-y-2">
                           <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Relato da Sessão</label>
                           <textarea 
                             value={newRecord.content}
                             onChange={(e) => setNewRecord({...newRecord, content: e.target.value})}
                             className="w-full px-6 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none min-h-[250px] focus:ring-4 focus:ring-indigo-500/10 transition-all font-medium text-slate-700" 
                             placeholder="Descreva detalhadamente o atendimento..." 
                           />
                        </div>
                        <div className="flex justify-end gap-3">
                           <button onClick={() => { setShowRecordModal(false); setSelectedPatient(null); }} className="px-8 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all">Fechar</button>
                           <button 
                               onClick={handleAddRecord}
                               className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-bold shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center gap-2"
                           >
                               <Save className="w-5 h-5" /> Salvar Novo
                           </button>
                        </div>
                     </>
                  )}

                 {/* Prontuário (Registros Passados) */}
                 {patientRecords.length > 0 && (
                    <div className="mt-10 pt-10 border-t border-slate-100">
                       <div className="border border-slate-200 bg-slate-50/30 rounded-lg overflow-hidden shadow-sm">
                          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-white">
                             <h4 className="font-bold text-slate-800">Prontuário</h4>
                             <button className="text-slate-400 hover:text-slate-600 transition-colors"><MoreHorizontal className="w-5 h-5"/></button>
                          </div>
                          
                          <div className="divide-y divide-slate-200 bg-slate-50/30">
                             {patientRecords.map(rec => (
                                <div key={rec.id} className="p-6 transition-colors hover:bg-slate-50">
                                   <div className="text-[15px] text-slate-800 whitespace-pre-wrap leading-relaxed font-medium">
                                      {rec.content?.text || (rec.type === 'evolution' ? '(Sem anotações)' : '')}
                                   </div>
                                   <div className="mt-8 text-right">
                                      <span className="italic text-slate-500 text-[13px] font-medium">
                                         {rec.therapists?.name || user?.name || 'Terapeuta'} - {new Date(rec.created_at).toLocaleDateString('pt-BR')} {new Date(rec.created_at).toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})}
                                      </span>
                                   </div>
                                </div>
                             ))}
                          </div>
                       </div>
                    </div>
                 )}
              </div>
           </div>
        </div>
      )}

      {/* Appointment Modal */}
      {showAppointmentModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-6 animate-in fade-in duration-300">
           <div className="bg-white rounded-[3rem] w-full max-w-lg shadow-2xl border border-slate-100 overflow-hidden">
              <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                 <div className="flex items-center gap-4">
                    <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg"><Calendar className="w-6 h-6" /></div>
                    <h3 className="text-2xl font-black text-slate-900 tracking-tight">Novo Agendamento</h3>
                 </div>
                 <button onClick={handleCloseAppointmentModal} className="p-2 hover:bg-white rounded-full text-slate-400 transition-all border border-transparent hover:border-slate-200"><X className="w-6 h-6" /></button>
              </div>
              <div className="p-8 space-y-6">
                 <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Paciente</label>
                    <select 
                      value={newApp.patient_id}
                      onChange={(e) => setNewApp({...newApp, patient_id: e.target.value})}
                      className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none appearance-none font-bold text-slate-700"
                    >
                        <option value="">Selecione um paciente...</option>
                        {assignedPatients.map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                    </select>
                 </div>
                 {rooms.length > 0 && (
                     <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Sala de Atendimento</label>
                        <select 
                          value={newApp.room_id}
                          onChange={(e) => setNewApp({...newApp, room_id: e.target.value})}
                          className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none appearance-none font-bold text-slate-700 cursor-pointer"
                        >
                            <option value="">Sem sala fixa...</option>
                            {rooms.map(r => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                        </select>
                     </div>
                  )}
                 <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Data e Hora</label>
                    <input 
                      type="datetime-local"
                      value={newApp.start_time}
                      min={(() => {
                         const now = new Date();
                         const offset = now.getTimezoneOffset() * 60000;
                         const localISOTime = (new Date(now.getTime() - offset)).toISOString().slice(0, 16);
                         return localISOTime;
                      })()}
                      onChange={(e) => setNewApp({...newApp, start_time: e.target.value})}
                      className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-700" 
                    />
                 </div>
                 <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Modalidade</label>
                    <div className="grid grid-cols-2 gap-4">
                       <button 
                          type="button"
                          onClick={() => setNewApp({...newApp, type: 'Presencial'})}
                          className={cn(
                            "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                            newApp.type === 'Presencial' ? "bg-indigo-50 border-indigo-500 text-indigo-700 shadow-sm" : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                          )}
                        >
                          <MapPin className="w-5 h-5" /> Presencial
                        </button>
                        <button 
                          type="button"
                          onClick={() => setNewApp({...newApp, type: 'Online'})}
                          className={cn(
                            "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                            newApp.type === 'Online' ? "bg-blue-50 border-blue-500 text-blue-700 shadow-sm" : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                          )}
                        >
                          <Video className="w-5 h-5" /> Online
                        </button>
                    </div>
                 </div>
                 <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Tipo de Atendimento</label>
                    <div className="grid grid-cols-2 gap-3">
                       {([
                         { value: 'consulta_inicial', label: 'Consulta',         emoji: '🌟' },
                         { value: 'sessao_avulsa',    label: 'Sessão Avulsa',    emoji: '🎯' },
                         { value: 'sessao_pacote',   label: 'Sessão de Pacote', emoji: '📦' },
                         { value: 'retorno',          label: 'Retorno',          emoji: '🔄' },
                       ] as const).map(({ value, label, emoji }) => (
                         <button
                           key={value}
                           type="button"
                           onClick={() => setNewApp({ ...newApp, session_category: value } as any)}
                           className={cn(
                             "py-3 px-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all text-sm",
                             (newApp as any).session_category === value
                               ? "bg-violet-50 border-violet-500 text-violet-700 shadow-sm"
                               : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                           )}
                         >
                           <span>{emoji}</span> {label}
                         </button>
                       ))}
                    </div>
                 </div>
                 <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Número da Sessão (manual)</label>
                    <input
                       type="number"
                       min={1}
                       placeholder="Ex: 1, 2, 3..."
                       value={(newApp as any).session_number ?? ''}
                       onChange={(e) => setNewApp({
                         ...newApp,
                         session_number: e.target.value === '' ? '' : Math.max(1, parseInt(e.target.value) || 1)
                       } as any)}
                       className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-700"
                    />
                 </div>
                 <button 
                  onClick={handleCreateAppointment}
                  className="w-full py-5 bg-indigo-600 text-white rounded-2xl font-bold shadow-2xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center justify-center gap-2"
                 >
                   <Save className="w-5 h-5" /> Agendar Sessão
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* Daily Appointments Modal */}
      {selectedDateAppointments && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-6 animate-in fade-in duration-300">
           <div className="bg-white rounded-[3rem] w-full max-w-2xl shadow-2xl border border-slate-100 overflow-hidden">
              <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                 <div className="flex items-center gap-4">
                    <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg"><Calendar className="w-6 h-6" /></div>
                    <div>
                        <h3 className="text-2xl font-black text-slate-900 tracking-tight">Agenda do Dia</h3>
                        <p className="text-sm text-slate-400 font-medium">{selectedDateAppointments.date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</p>
                    </div>
                 </div>
                 <button onClick={() => setSelectedDateAppointments(null)} className="p-2 hover:bg-white rounded-full text-slate-400 transition-all border border-transparent hover:border-slate-200"><X className="w-6 h-6" /></button>
              </div>
              <div className="p-8 space-y-4 max-h-[60vh] overflow-y-auto">
                 {selectedDateAppointments.appts.map((app) => (
                   <div key={app.id} className="p-6 bg-slate-50 border border-slate-100 rounded-[2rem] flex items-center justify-between hover:border-indigo-200 hover:bg-white hover:shadow-md transition-all group">
                     <div className="flex items-center gap-4">
                       <div className="w-14 h-14 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center font-black text-lg">
                         {new Date(app.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                       </div>
                       <div>
                         <h4 className="font-bold text-slate-900 text-lg">{app.patients?.name || app.leads?.name || 'Paciente'}</h4>
                         <p className="text-sm text-slate-500 font-medium flex items-center gap-1.5">
                           {app.session_category === 'consulta_inicial' && <><span>🌟</span> Consulta Inicial</>}
                           {app.session_category === 'sessao_avulsa'    && <><span>🎯</span> Sessão Avulsa</>}
                           {app.session_category === 'sessao_pacote'    && <><span>📦</span> Sessão de Pacote</>}
                           {app.session_category === 'retorno'          && <><span>🔄</span> Retorno</>}
                           {!app.session_category                       && (app.service_type || 'Sessão de Terapia')}
                         </p>
                       </div>
                     </div>
                     <div className="flex items-center gap-4">
                        <span className={cn(
                          "px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5",
                          app.type === 'Online' ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-600"
                        )}>
                          {app.type === 'Online' ? <Video className="w-3.5 h-3.5" /> : <MapPin className="w-3.5 h-3.5" />}
                          {app.type || 'Presencial'}
                        </span>
                        
                        {app.status !== 'completed' && app.status !== 'cancelled' && (
                          <div className="flex gap-1">
                            <button 
                              onClick={() => {
                                 setSelectedDateAppointments(null);
                                 handleOpenRescheduleModal(app);
                              }}
                              title="Reagendar Sessão"
                              className="p-2 hover:bg-slate-100 hover:text-indigo-600 rounded-xl transition-colors text-slate-300"
                            >
                              <Calendar className="w-5 h-5" />
                            </button>
                            <button 
                              onClick={() => {
                                 handleCancelAppointment(app);
                                 setSelectedDateAppointments(prev => prev ? {
                                    ...prev,
                                    appts: prev.appts.filter(x => x.id !== app.id)
                                 } : null);
                              }}
                              title="Desmarcar Sessão"
                              className="p-2 hover:bg-slate-100 hover:text-rose-600 rounded-xl transition-colors text-slate-300"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                        )}
                      </div>
                   </div>
                 ))}
              </div>
           </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {reschedulingAppt && (
         <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-6 animate-in fade-in duration-300">
            <div className="bg-white rounded-[3rem] w-full max-w-2xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh]">
               <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="flex items-center gap-4">
                     <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg">
                        <Calendar className="w-6 h-6" />
                     </div>
                     <div>
                        <h3 className="text-2xl font-black text-slate-900 tracking-tight">Reagendar Consulta</h3>
                        <p className="text-sm text-slate-400 font-medium mt-2">Reagendando sessão de {reschedulingAppt.patients?.name || reschedulingAppt.patient_name || 'Paciente'}</p>
                     </div>
                  </div>
                  <button onClick={() => setReschedulingAppt(null)} className="p-2 hover:bg-white rounded-full text-slate-400 transition-all border border-transparent hover:border-slate-200">
                     <X className="w-6 h-6" />
                  </button>
               </div>
               <div className="p-8 space-y-6 overflow-y-auto">
                  <div className="space-y-2">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Modalidade</label>
                     <div className="grid grid-cols-2 gap-4">
                        <button 
                           type="button"
                           onClick={() => setRescheduleData({...rescheduleData, type: 'Presencial'})}
                           className={cn(
                             "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                             (rescheduleData as any).type === 'Presencial' ? "bg-indigo-50 border-indigo-500 text-indigo-700 shadow-sm" : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                           )}
                         >
                           <MapPin className="w-5 h-5" /> Presencial
                         </button>
                         <button 
                           type="button"
                           onClick={() => setRescheduleData({...rescheduleData, type: 'Online'})}
                           className={cn(
                             "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                             (rescheduleData as any).type === 'Online' ? "bg-blue-50 border-blue-500 text-blue-700 shadow-sm" : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                           )}
                         >
                           <Video className="w-5 h-5" /> Online
                         </button>
                     </div>
                  </div>

                  <div className="space-y-2">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tipo de Atendimento</label>
                     <div className="grid grid-cols-2 gap-3">
                        {([
                          { value: 'consulta_inicial', label: 'Consulta',         emoji: '🌟' },
                          { value: 'sessao_avulsa',    label: 'Sessão Avulsa',    emoji: '🎯' },
                          { value: 'sessao_pacote',    label: 'Sessão de Pacote', emoji: '📦' },
                          { value: 'retorno',          label: 'Retorno',          emoji: '🔄' },
                        ] as const).map(({ value, label, emoji }) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setRescheduleData({ ...rescheduleData, session_category: value } as any)}
                            className={cn(
                              "py-3 px-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all text-sm",
                              (rescheduleData as any).session_category === value
                                ? "bg-violet-50 border-violet-500 text-violet-700 shadow-sm"
                                : "bg-slate-50 border-transparent text-slate-400 hover:border-slate-200"
                            )}
                          >
                            <span>{emoji}</span> {label}
                          </button>
                        ))}
                     </div>
                  </div>

                  <div className="space-y-2">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Número da Sessão (manual)</label>
                     <input
                        type="number"
                        min={1}
                        placeholder="Ex: 1, 2, 3..."
                        value={(rescheduleData as any).session_number ?? ''}
                        onChange={(e) => setRescheduleData({
                          ...rescheduleData,
                          session_number: e.target.value === '' ? '' : Math.max(1, parseInt(e.target.value) || 1)
                        } as any)}
                        className="w-full p-4 bg-white border-2 border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 rounded-2xl outline-none font-bold text-slate-700 text-base transition-all"
                     />
                  </div>

                  <div className="space-y-2">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Nova Data</label>
                     <input 
                        type="date" 
                        value={rescheduleData.date}
                        min={new Date().toISOString().split('T')[0]}
                        className="w-full p-5 bg-white border-2 border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 rounded-2xl outline-none font-bold text-slate-700 text-lg transition-all" 
                        onChange={(e) => {
                           setRescheduleData({...rescheduleData, date: e.target.value, time: ''});
                       }}
                     />
                  </div>
                  
                  <div className="space-y-4">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center justify-between">
                        <span>Novos Horários Disponíveis</span>
                        <span className="text-indigo-500 bg-indigo-50 px-2 py-0.5 rounded-md">{rescheduleSlots.length} livres</span>
                     </label>
                     {rescheduleSlots.length > 0 ? (
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                           {rescheduleSlots.map(slot => (
                              <button
                                 key={slot}
                                 onClick={() => setRescheduleData({...rescheduleData, time: slot})}
                                 className={cn(
                                    "py-4 rounded-xl font-bold text-sm border-2 transition-all",
                                    rescheduleData.time === slot 
                                      ? "bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-200" 
                                      : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                                 )}
                              >
                                 {slot}
                              </button>
                           ))}
                        </div>
                     ) : (
                        <div className="py-12 flex flex-col items-center justify-center text-center bg-slate-50 rounded-[2rem] border border-slate-100">
                           <Calendar className="w-10 h-10 text-slate-300 mb-4" />
                           <h4 className="font-bold text-slate-700">Sem horários livres</h4>
                           <p className="text-sm text-slate-500">Você não possui horários livres neste dia.</p>
                        </div>
                     )}
                  </div>
               </div>
               <div className="p-8 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-3">
                  <button 
                     onClick={() => setReschedulingAppt(null)}
                     className="px-6 py-3 rounded-xl font-bold text-sm text-slate-600 hover:bg-slate-200 transition-colors"
                  >
                     Cancelar
                  </button>
                  <button 
                     onClick={handleRescheduleAppointment}
                     disabled={loading || !rescheduleData.date || !rescheduleData.time}
                     className="px-8 py-4 bg-emerald-500 disabled:bg-emerald-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-emerald-100 transition-all hover:bg-emerald-600 active:scale-95 flex items-center gap-2"
                  >
                     {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                     Confirmar Reagendamento
                  </button>
               </div>
            </div>
         </div>
       )}

      {/* Custom Cancellation Confirmation Modal */}
      {cancelConfirmationAppt && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-6 animate-in fade-in duration-300">
           <div className="bg-white rounded-[2.5rem] w-full max-w-md shadow-2xl border border-slate-100 overflow-hidden p-8 space-y-6">
              <div className="flex items-center gap-4">
                 <div className="p-3 bg-rose-50 text-rose-600 rounded-2xl">
                    <X className="w-6 h-6" />
                 </div>
                 <div>
                     <h3 className="text-xl font-black text-slate-900 tracking-tight">Desmarcar Sessão</h3>
                     <p className="text-xs text-slate-400 font-medium">Esta ação enviará uma notificação ao paciente</p>
                 </div>
              </div>
              
              <p className="text-sm text-slate-600 font-medium leading-relaxed">
                 Deseja realmente desmarcar a sessão de <strong className="text-slate-900 font-bold">{cancelConfirmationAppt.patients?.name || cancelConfirmationAppt.patient_name || 'Paciente'}</strong>?
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                 <button 
                    onClick={() => setCancelConfirmationAppt(null)}
                    className="px-5 py-3 rounded-xl font-bold text-sm text-slate-600 hover:bg-slate-200 transition-colors"
                 >
                    Cancelar
                 </button>
                 <button 
                    onClick={executeCancelAppointment}
                    className="px-6 py-3 bg-rose-600 text-white rounded-xl font-bold text-sm shadow-lg shadow-rose-100 hover:bg-rose-700 transition-all active:scale-95"
                 >
                    Sim, Desmarcar
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* Modal 2ª Parte: Entrevista Pessoal / Avaliação Clínica */}
      {showClinicalEvalModal && selectedPatient && (
        <ClinicalEvaluationModal
          isOpen={showClinicalEvalModal}
          onClose={() => setShowClinicalEvalModal(false)}
          patientId={selectedPatient.id}
          patientName={selectedPatient.name || 'Paciente'}
          onSaved={async () => {
            const { data: ana } = await supabase.from('patient_anamnesis').select('*').eq('patient_id', selectedPatient.id).maybeSingle();
            setPatientAnamnesis(ana || null);
          }}
        />
      )}

      {/* Native Toast */}
      {toastMessage && (
         <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-slate-900 text-white px-6 py-3 rounded-full shadow-2xl font-medium text-sm flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 z-50">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            {toastMessage}
         </div>
      )}
    </div>
  );
}
