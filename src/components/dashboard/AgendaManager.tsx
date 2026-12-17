import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Calendar as CalendarIcon, Clock, User, ChevronLeft, ChevronRight, Video, MapPin, MoreHorizontal, X, Loader2, CheckCircle2, MessageCircle, Activity, DoorOpen, Search, Trash2, StickyNote, Plus, BanIcon } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/contexts/AuthContext';
import { playRoomReleasedChime, playCheckinChime } from '@/src/lib/soundAlerts';
import PatientNotesModal from '@/src/components/patient/PatientNotesModal';
import { buildAppointmentLocationText, formatSessionBadgeLabel } from '@/src/utils/templateReplacer';
import { syncPackageUsage } from '@/src/lib/packages';

interface Appointment {
  id: string;
  patient_id: string | null;
  therapist_id: string | null;
  room_id?: string | null;
  room_name?: string | null;
  room_color?: string | null;
  patient_name: string;
  therapist_name: string;
  start_time: string;
  end_time?: string;
  type: string;
  meet_link?: string;
  status?: string;
  notes?: string;
  google_event_id?: string;
  package_id?: string | null;
  service_id?: string | null;
  package_name?: string | null;
  session_category?: string | null;
  session_number?: number | null;
  is_room_rental?: boolean;
  renter_name?: string | null;
  renter_phone?: string | null;
  renter_document?: string | null;
  rental_value?: number | null;
}

export default function AgendaManager() {
  const { user } = useAuth();
  const location = useLocation();
  const [showModal, setShowModal] = useState(false);
  const [selectedDateAppointments, setSelectedDateAppointments] = useState<{date: Date, appts: Appointment[]} | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<{id: string, name: string, cpf?: string}[]>([]);
  const [patientSearchTerm, setPatientSearchTerm] = useState('');
  const [isPatientDropdownOpen, setIsPatientDropdownOpen] = useState(false);
  const [therapists, setTherapists] = useState<{id: string, name: string, room_id?: string}[]>([]);
  const [rooms, setRooms] = useState<{id: string, name: string, color: string}[]>([]);
  const [patientPackages, setPatientPackages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [scheduleBlocks, setScheduleBlocks] = useState<any[]>([]);
  
  // Wizard State
  const [wizardStep, setWizardStep] = useState(1);
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // New Patient State (Quick Add)
  const [isCreatingPatient, setIsCreatingPatient] = useState(false);
  const [newPatientData, setNewPatientData] = useState({ name: '', phone: '', email: '' });
  const [savingPatient, setSavingPatient] = useState(false);
  const [notesPatient, setNotesPatient] = useState<{ id: string; name: string; phone?: string } | null>(null);

  
  const [newAppt, setNewAppt] = useState({
    patient_id: '',
    therapist_id: '',
    room_id: '',
    service_id: '',
    date: new Date().toISOString().split('T')[0],
    time: '09:00',
    type: 'Presencial',
    use_package_id: '',
    batch_schedule: false,
    batch_count: 4,
    recurrence: 'semanal',
    batch_dates: [] as {date: string, time: string}[],
    session_category: 'sessao_avulsa',
    session_number: 1,
    is_room_rental: false,
    renter_name: '',
    renter_phone: '',
    renter_document: '',
    rental_value: '',
    rental_duration_hours: 1,
    record_financial: false,
    notes: ''
  });

  // Reschedule State
  const [reschedulingAppt, setReschedulingAppt] = useState<Appointment | null>(null);
  const [rescheduleData, setRescheduleData] = useState<any>({
    date: '',
    time: '',
    type: 'Presencial',
    room_id: '',
    session_category: 'sessao_avulsa',
    session_number: 1
  });
  const [rescheduleSlots, setRescheduleSlots] = useState<string[]>([]);
  const [cancelConfirmationAppt, setCancelConfirmationAppt] = useState<Appointment | null>(null);

  const fetchData = async (loadStatic = false) => {
    try {
      if (loadStatic) setLoading(true);
      
      const start = new Date(currentDate);
      start.setDate(start.getDate() - 35);
      const end = new Date(currentDate);
      end.setDate(end.getDate() + 35);
      
      const startStr = start.toISOString().split('T')[0] + 'T00:00:00';
      const endStr = end.toISOString().split('T')[0] + 'T23:59:59';

      let myTherapistId = '';
      if (user?.id) {
        const { data: tData } = await supabase
          .from('therapists')
          .select('id')
          .eq('user_id', user.id)
          .maybeSingle();
        if (tData?.id) {
          myTherapistId = tData.id;
        } else if (user.email) {
          const { data: tEmail } = await supabase
            .from('therapists')
            .select('id')
            .eq('email', user.email)
            .maybeSingle();
          if (tEmail?.id) myTherapistId = tEmail.id;
        }
      }

      let apptQuery = supabase.from('appointments')
        .select('*, patients(name), therapists(name), rooms(id, name, color), patient_packages(id, total_sessions, used_sessions, services(name))')
        .gte('start_time', startStr)
        .lte('start_time', endStr)
        .order('start_time', { ascending: true });

      if (user?.role === 'terapeuta') {
        if (myTherapistId) {
          apptQuery = apptQuery.eq('therapist_id', myTherapistId);
        } else {
          apptQuery = apptQuery.eq('therapist_id', '00000000-0000-0000-0000-000000000000');
        }
      }

      const promises: Promise<any>[] = [
        Promise.resolve(apptQuery)
      ];

      if (loadStatic) {
        const fetchAllPatientsAgenda = async () => {
          let all: any[] = [];
          let from = 0;
          const step = 1000;
          while (true) {
            const { data, error } = await supabase
              .from('patients')
              .select('id, name, cpf, status')
              .range(from, from + step - 1);
            if (error || !data || data.length === 0) break;
            all.push(...data);
            if (data.length < step) break;
            from += step;
          }
          return { data: all };
        };
        promises.push(fetchAllPatientsAgenda());
        promises.push(Promise.resolve(supabase.from('therapists').select('id, name, room_id').eq('active', true)));
        promises.push(Promise.resolve(supabase.from('patient_packages').select('*, services(name), patient_package_items(*, services(name))').eq('status', 'active')));
        promises.push(Promise.resolve(supabase.from('rooms').select('id, name, color').eq('status', 'active')));
      }

      const results = await Promise.all(promises);
      const apptsRes = results[0];

      // Fetch all therapist blocks visible to admin/secretary
      const blocksQuery = supabase
        .from('therapist_schedule_blocks')
        .select('*, therapists(name)')
        .gte('end_time', startStr)
        .lte('start_time', endStr)
        .order('start_time');
      const { data: blocksData } = await blocksQuery;
      setScheduleBlocks(blocksData || []);
      
      let currentPatients = patients;
      let currentTherapists = therapists;

      if (loadStatic) {
        const patientsRes = results[1];
        const therapistsRes = results[2];
        const packagesRes = results[3];
        const roomsRes = results[4];

        let rawPats = (patientsRes?.data || []).filter((p: any) => p.status?.toLowerCase() !== 'lead');
        let rawTherapists = therapistsRes?.data || [];

        if (user?.role === 'terapeuta') {
          rawTherapists = rawTherapists.filter((t: any) => t.id === myTherapistId);
          const apptPIds = new Set((apptsRes?.data || []).map((a: any) => a.patient_id).filter(Boolean));
          rawPats = rawPats.filter((p: any) => apptPIds.has(p.id));
        }

        currentPatients = rawPats;
        currentTherapists = rawTherapists;
        
        setPatients(currentPatients);
        setTherapists(currentTherapists);
        if (roomsRes?.data) setRooms(roomsRes.data);
        if (packagesRes?.data) {
          const activePackages = (packagesRes.data || []).filter((p: any) => p.used_sessions < p.total_sessions);
          setPatientPackages(activePackages);
        }
      }

      const patientsMap = new Map(currentPatients.map(p => [p.id, p.name]));
      const therapistsMap = new Map(currentTherapists.map(t => [t.id, t.name]));

      const formatted: Appointment[] = (apptsRes.data || []).map(a => ({
        id: a.id,
        patient_id: a.patient_id,
        therapist_id: a.therapist_id,
        room_id: a.room_id || null,
        room_name: a.rooms?.name || null,
        room_color: a.rooms?.color || null,
        patient_name: a.is_room_rental
          ? (a.renter_name || 'Terceiro (Locação de Sala)')
          : (a.patients?.name || 'Paciente Não Encontrado'),
        therapist_name: a.is_room_rental
          ? 'Locação de Sala (Terceiro)'
          : (a.therapists?.name || 'Terapeuta'),
        start_time: a.start_time,
        end_time: a.end_time,
        type: a.type || 'Presencial',
        meet_link: a.meet_link,
        status: a.status,
        notes: a.notes,
        google_event_id: a.google_event_id,
        package_id: a.package_id || null,
        service_id: a.service_id || null,
        package_name: a.patient_packages?.services?.name || null,
        session_category: a.session_category || 'sessao_avulsa',
        session_number: a.session_number ?? null,
        is_room_rental: Boolean(a.is_room_rental),
        renter_name: a.renter_name || null,
        renter_phone: a.renter_phone || null,
        renter_document: a.renter_document || null,
        rental_value: a.rental_value ?? null,
      }));

      setAppointments(formatted);

    } catch (error) {
      console.error('Erro ao buscar dados da agenda:', error);
    } finally {
      if (loadStatic) setLoading(false);
    }
  };

  
  const handleOpenWizard = (openAsRoomRental = false) => {
     setWizardStep(1);
     setNewAppt({
        patient_id: '',
        therapist_id: '',
        room_id: '',
        service_id: '',
        date: new Date().toISOString().split('T')[0],
        time: '',
        type: 'Presencial',
        use_package_id: '',
        batch_schedule: false,
        batch_count: 4,
        recurrence: 'semanal',
        batch_dates: [],
        session_category: openAsRoomRental ? 'locacao_sala' : 'sessao_avulsa',
        session_number: 1,
        is_room_rental: openAsRoomRental,
        renter_name: '',
        renter_phone: '',
        renter_document: '',
        rental_value: '',
        rental_duration_hours: 1,
        record_financial: false,
        notes: ''
     });
     setErrorMsg(null);
     setShowModal(true);
  };

  const handleAddBatchDate = () => {
    const lastDate = newAppt.batch_dates[newAppt.batch_dates.length - 1];
    let nextDate = new Date();
    if (lastDate) {
      nextDate = new Date(`${lastDate.date}T12:00:00`);
      if (newAppt.recurrence === 'quinzenal') nextDate.setDate(nextDate.getDate() + 14);
      else if (newAppt.recurrence === 'mensal') nextDate.setMonth(nextDate.getMonth() + 1);
      else nextDate.setDate(nextDate.getDate() + 7);
    }
    setNewAppt(prev => ({
      ...prev,
      batch_dates: [
        ...prev.batch_dates,
        {
          date: nextDate.toISOString().split('T')[0],
          time: lastDate ? lastDate.time : prev.time || '09:00'
        }
      ]
    }));
  };

  const handleRemoveBatchDate = (index: number) => {
    if (newAppt.batch_dates.length <= 1) return;
    setNewAppt(prev => ({
      ...prev,
      batch_dates: prev.batch_dates.filter((_, i) => i !== index)
    }));
  };

  useEffect(() => {
    const canCheckSlots = newAppt.is_room_rental
      ? (newAppt.date && newAppt.room_id && wizardStep === 2)
      : (newAppt.date && newAppt.therapist_id && wizardStep === 2);

    if (canCheckSlots) {
       const allSlots = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
       const durationHours = newAppt.is_room_rental ? Math.max(1, Number(newAppt.rental_duration_hours) || 1) : 1;

       const conflicts = appointments.filter(a => {
           if (a.status === 'cancelled') return false;
           const d = new Date(a.start_time);
           const localDate = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
           if (localDate !== newAppt.date) return false;

           if (newAppt.is_room_rental) {
             return a.room_id === newAppt.room_id && a.type !== 'Online';
           }
           const therapistConflict = a.therapist_id === newAppt.therapist_id;
           const roomConflict = Boolean(newAppt.room_id && a.room_id === newAppt.room_id && newAppt.type !== 'Online' && a.type !== 'Online');
           return therapistConflict || roomConflict;
       });

       // Também considerar bloqueios pessoais do terapeuta (somente sessões clínicas)
       const blockConflictsLocal = newAppt.is_room_rental ? [] : scheduleBlocks.filter(b => {
           if (b.therapist_id !== newAppt.therapist_id) return false;
           const bStart = new Date(b.start_time);
           const bEnd = new Date(b.end_time);
           const d = new Date(`${newAppt.date}T12:00:00`);
           return bStart <= d && bEnd >= d;
       });
       
       const freeSlots = allSlots.filter(slot => {
           const slotStart = new Date(`${newAppt.date}T${slot}:00`);
           const slotEnd = new Date(slotStart.getTime() + durationHours * 60 * 60 * 1000);
           
           const nowLocal = new Date();
           const todayLocal = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
           const isToday = newAppt.date === todayLocal;
           if (isToday && slotStart < nowLocal) {
               return false;
           }

           const hasBlockOverlap = blockConflictsLocal.some(b => {
               const bStart = new Date(b.start_time);
               const bEnd = new Date(b.end_time);
               return bStart < slotEnd && bEnd > slotStart;
           });
           if (hasBlockOverlap) return false;

           const hasOverlap = conflicts.some(a => {
               const aStart = new Date(a.start_time);
               const aEnd = a.end_time ? new Date(a.end_time) : new Date(aStart.getTime() + 60 * 60 * 1000);
               return aStart < slotEnd && aEnd > slotStart;
           });
           
           return !hasOverlap;
       });
       
       setAvailableSlots(freeSlots);
    }
  }, [newAppt.date, newAppt.therapist_id, newAppt.room_id, newAppt.type, newAppt.is_room_rental, newAppt.rental_duration_hours, appointments, scheduleBlocks, wizardStep]);

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientData.name.trim()) return;
    setSavingPatient(true);
    try {
      const { data, error } = await supabase.from('patients').insert([{
        name: newPatientData.name.trim(),
        phone: newPatientData.phone.trim(),
        email: newPatientData.email.trim(),
        status: 'Ativo'
      }]).select().single();
      
      if (error) throw error;
      
      if (data) {
        setPatients(prev => [...prev, { id: data.id, name: data.name }]);
        setNewAppt(prev => ({ ...prev, patient_id: data.id }));
        setIsCreatingPatient(false);
        setNewPatientData({ name: '', phone: '', email: '' });
      }
    } catch (err) {
      console.error('Erro ao criar paciente:', err);
      setErrorMsg('Erro ao criar paciente. Verifique os dados.');
    } finally {
      setSavingPatient(false);
    }
  };

  const fetchClinicAddress = async (): Promise<string> => {
    try {
      const { data: clinicProfileSett } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'clinic_profile')
        .maybeSingle();
      if (clinicProfileSett?.value?.address && clinicProfileSett.value.address.trim() !== '') {
        return clinicProfileSett.value.address.trim();
      }
    } catch (err) {
      console.error("Erro ao buscar endereço da clínica:", err);
    }
    return 'Av. Marginal Neblina, Neblina Shopping, 2º andar';
  };

  const getRoomNameById = (roomId?: string | null): string | null => {
    if (!roomId) return null;
    return rooms.find(r => r.id === roomId)?.name || null;
  };

  const handleAddAppointment = async () => {
    try {
      setErrorMsg(null);
      const tzo = -new Date().getTimezoneOffset();
      const dif = tzo >= 0 ? '+' : '-';
      const pad = (num: number) => (Math.floor(Math.abs(num)) < 10 ? '0' : '') + Math.floor(Math.abs(num));
      const tzOffset = dif + pad(tzo / 60) + ':' + pad(tzo % 60);

      // --- FLUXO 1: LOCAÇÃO DE SALA PARA TERCEIROS SEM CADASTRO PRÉVIO ---
      if (newAppt.is_room_rental) {
        if (!newAppt.room_id || !newAppt.renter_name.trim() || !newAppt.date || !newAppt.time) {
          setErrorMsg('Informe a sala, data, horário e o nome completo do locatário.');
          return;
        }
        setLoading(true);
        const durationHours = Math.max(1, Number(newAppt.rental_duration_hours) || 1);
        const startTime = `${newAppt.date}T${newAppt.time}:00${tzOffset}`;
        const endDateObj = new Date(new Date(startTime).getTime() + durationHours * 60 * 60 * 1000);
        const endTime = endDateObj.toISOString();

        // Validação de conflito de sala
        const { data: roomConflicts } = await supabase
          .from('appointments')
          .select('id')
          .eq('room_id', newAppt.room_id)
          .lt('start_time', endTime)
          .gt('end_time', startTime)
          .neq('status', 'cancelled')
          .neq('type', 'Online');

        if (roomConflicts && roomConflicts.length > 0) {
          setErrorMsg('Conflito de sala! Esta sala já está reservada ou ocupada neste horário. Escolha outro horário ou sala.');
          setLoading(false);
          return;
        }

        const parsedValue = newAppt.rental_value ? parseFloat(String(newAppt.rental_value).replace(',', '.')) : null;
        const { data: createdRental, error: rentalErr } = await supabase
          .from('appointments')
          .insert({
            patient_id: null,
            therapist_id: null,
            room_id: newAppt.room_id,
            start_time: startTime,
            end_time: endTime,
            type: 'Presencial',
            session_category: 'locacao_sala',
            session_number: null,
            status: 'scheduled',
            is_room_rental: true,
            renter_name: newAppt.renter_name.trim(),
            renter_phone: newAppt.renter_phone.trim() || null,
            renter_document: newAppt.renter_document.trim() || null,
            rental_value: parsedValue && !isNaN(parsedValue) ? parsedValue : null,
            notes: newAppt.notes.trim() || null
          })
          .select('id')
          .single();

        if (rentalErr) throw rentalErr;

        // Lançamento opcional no financeiro
        if (newAppt.record_financial && parsedValue && !isNaN(parsedValue) && parsedValue > 0) {
          try {
            const roomName = getRoomNameById(newAppt.room_id) || 'Sala';
            await supabase.from('payments').insert({
              amount: parsedValue,
              net_amount: parsedValue,
              type: 'income',
              status: 'paid',
              category: 'Locação de Sala',
              description: `Locação ${roomName} — ${newAppt.renter_name.trim()} (${new Date(startTime).toLocaleDateString('pt-BR')} ${newAppt.time})`,
              payment_method: 'pix',
              created_at: new Date().toISOString()
            });
          } catch (finErr) {
            console.warn('Erro ao lançar locação no financeiro:', finErr);
          }
        }

        // Alerta WhatsApp para o locatário com data, hora e local/sala
        if (newAppt.renter_phone.trim()) {
          try {
            const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
            const clinicAddress = await fetchClinicAddress();
            const roomName = getRoomNameById(newAppt.room_id);
            const locationText = buildAppointmentLocationText('Presencial', clinicAddress, roomName);
            const dataFormatada = new Date(startTime).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
            const endTimeStr = endDateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
            const firstName = newAppt.renter_name.trim().split(' ')[0];

            let msg = `Olá, *${firstName}*! 🔑\n\nSua locação de sala na *Clínica Tzion Terapias* está confirmada!\n\n`;
            msg += `📅 *Data:* ${dataFormatada}\n`;
            msg += `⏰ *Horário:* ${newAppt.time} às ${endTimeStr}\n`;
            msg += `📍 *Local:* ${locationText}\n`;
            if (parsedValue && !isNaN(parsedValue) && parsedValue > 0) {
              msg += `💰 *Valor:* R$ ${parsedValue.toFixed(2).replace('.', ',')}\n`;
            }
            msg += `\nQualquer dúvida, estamos à disposição! 💙`;

            await sendWhatsAppMessage(null, newAppt.renter_phone.trim(), msg, 'room_rental_created');
          } catch (waErr) {
            console.warn('Erro ao enviar confirmação de locação via WhatsApp:', waErr);
          }
        }

        fetchData();
        setWizardStep(5);
        return;
      }

      // --- FLUXO 2: SESSÃO CLÍNICA NORMAL ---
      if (!newAppt.patient_id || !newAppt.therapist_id) {
        setErrorMsg('Por favor, selecione o paciente e o terapeuta.');
        return;
      }
      setLoading(true);

      const startTime = `${newAppt.date}T${newAppt.time}:00${tzOffset}`;
      const endTime = new Date(new Date(startTime).getTime() + 60 * 60 * 1000).toISOString();

      // Validação de conflito de horário
      const { data: conflicts } = await supabase
        .from('appointments')
        .select('id')
        .eq('therapist_id', newAppt.therapist_id)
        .lt('start_time', endTime)
        .gt('end_time', startTime)
        .neq('status', 'cancelled');

      if (conflicts && conflicts.length > 0) {
        setErrorMsg('Conflito de horário! Este terapeuta já possui um agendamento neste horário. Por favor, volte e escolha outro.');
        setLoading(false);
        return;
      }

      // Verificar bloqueio pessoal do terapeuta
      const { data: blockConflicts } = await supabase
        .from('therapist_schedule_blocks')
        .select('id, reason')
        .eq('therapist_id', newAppt.therapist_id)
        .lt('start_time', endTime)
        .gt('end_time', startTime);

      if (blockConflicts && blockConflicts.length > 0) {
        const reason = blockConflicts[0]?.reason || 'Indisponível';
        setErrorMsg(`Horário bloqueado na agenda pessoal do terapeuta: "${reason}". Por favor, escolha outro horário.`);
        setLoading(false);
        return;
      }

      // Validação de conflito de sala
      if (newAppt.room_id && newAppt.type !== 'Online') {
        const { data: roomConflicts } = await supabase
          .from('appointments')
          .select('id')
          .eq('room_id', newAppt.room_id)
          .lt('start_time', endTime)
          .gt('end_time', startTime)
          .neq('status', 'cancelled')
          .neq('type', 'Online');

        if (roomConflicts && roomConflicts.length > 0) {
          setErrorMsg('Conflito de sala! Esta sala já está ocupada por outro atendimento neste horário. Por favor, selecione outra sala ou altere o horário.');
          setLoading(false);
          return;
        }
      }

      const manualSessionNumber = newAppt.session_number && Number(newAppt.session_number) > 0 ? Number(newAppt.session_number) : null;

      const { data: createdAppt, error } = await supabase
        .from('appointments')
        .insert({
          patient_id: newAppt.patient_id,
          therapist_id: newAppt.therapist_id,
          room_id: newAppt.type === 'Online' ? null : (newAppt.room_id || null),
          start_time: startTime,
          end_time: endTime,
          type: newAppt.type,
          service_id: newAppt.service_id || null,
          package_id: newAppt.use_package_id || null,
          session_category: (newAppt as any).session_category || 'sessao_avulsa',
          session_number: manualSessionNumber,
          status: 'scheduled'
        }).select('id').single();

      if (error) throw error;

      // Promover paciente para 'Ativo' caso ainda conste como lead
      try {
        await supabase
          .from('patients')
          .update({ status: 'Ativo' })
          .eq('id', newAppt.patient_id)
          .or('status.ilike.lead,status.is.null');
      } catch (_) {}

      // Abater do pacote, se selecionado (unificado via syncPackageUsage)
      if (newAppt.use_package_id) {
        await syncPackageUsage(newAppt.use_package_id, {
          delta: 1,
          serviceId: newAppt.service_id || null
        });
      }

      // 1. Busca dados de contato
      const { data: patientData } = await supabase.from('patients').select('phone, name').eq('id', newAppt.patient_id).single();
      const { data: therapistData } = await supabase.from('therapists').select('phone, name').eq('id', newAppt.therapist_id).single();
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      const dataFormatada = new Date(startTime).toLocaleDateString('pt-BR');
      let meetLink = '';
      let googleEventId = '';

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

      // 2. Dispara o Webhook (aguardando o n8n criar o evento)
      try {
         const { data: settings } = await supabase.from('settings').select('value').eq('key', 'integrations').maybeSingle();
         const webhookUrl = settings?.value?.n8n_webhook_url;
         if (webhookUrl) {
            const { data: { session } } = await supabase.auth.getSession();
            const token = session?.access_token || '';
            const webhookRes = await fetch('/api/n8n-proxy', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                   webhookUrl,
                   payload: {
                      event: 'appointment_created',
                      patient_name: patientData?.name || 'Paciente',
                      patient_phone: patientData?.phone || '',
                      patient_id: newAppt.patient_id,
                      appointment_id: createdAppt.id,
                      therapist_name: therapistData?.name || 'Terapeuta',
                      therapist_phone: therapistData?.phone || '',
                      date_br: dataFormatada,
                      date_iso: newAppt.date,
                      time: newAppt.time,
                      type: newAppt.type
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

                if (newAppt.type === 'Online' && !meetLink) {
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

      // 3. Salva o link do Meet e o Event ID no banco (se devolvidos)
      const updateData: any = {};
      if (meetLink && newAppt.type === 'Online') updateData.meet_link = meetLink;
      if (googleEventId) updateData.google_event_id = googleEventId;
      
      if (Object.keys(updateData).length > 0) {
          await supabase.from('appointments').update(updateData).eq('id', createdAppt.id);
      }

      // 4. Monta identificação da sessão / consulta e localização (com sala)
      const roomName = getRoomNameById(newAppt.room_id);
      const locationText = buildAppointmentLocationText(newAppt.type, localAddress, roomName, meetLink);
      let sessionInfoMsg = `📌 *Atendimento:* ${formatSessionBadgeLabel(newAppt.session_category, manualSessionNumber)}`;
      if (newAppt.use_package_id) {
          const pkg = patientPackages.find(p => p.id === newAppt.use_package_id);
          if (pkg) {
              const sessaoAtual = manualSessionNumber || ((pkg.used_sessions || 0) + 1);
              const totalSessoes = pkg.total_sessions || '?';
              const nomeServico = pkg.services?.name || pkg.patient_package_items?.[0]?.services?.name || '';
              sessionInfoMsg = nomeServico
                ? `📌 *Sessão:* ${sessaoAtual}ª de ${totalSessoes} - ${nomeServico}`
                : `📌 *Sessão:* ${sessaoAtual}ª de ${totalSessoes} (pacote)`;
          }
      }

      // 5. Envia as mensagens no WhatsApp formatadas com Data, Hora e Local
      if (patientData && patientData.phone) {
          const firstName = patientData.name.split(' ')[0];
          let mensagem = `Olá, *${firstName}*! ✨\n\n`;
          mensagem += `Seu agendamento na *Clínica Tzion Terapias* está confirmado!\n\n`;
          if (sessionInfoMsg) mensagem += `${sessionInfoMsg}\n`;
          mensagem += `📅 *Data:* ${dataFormatada}\n`;
          mensagem += `⏰ *Horário:* ${newAppt.time}\n`;
          mensagem += `📍 *Modalidade:* ${newAppt.type}\n`;
          if (newAppt.type !== 'Online') {
              mensagem += `📍 *Local:* ${locationText}\n\n`;
          } else {
              mensagem += `\n`;
          }

          if (meetLink && newAppt.type === 'Online') {
              mensagem += `💻 *Acesso à Sessão Online:*\n🔗 ${meetLink}\n\n`;
              mensagem += `Acesse o link com uns minutinhos de antecedência. Qualquer imprevisto, é só nos avisar!\n\n`;
          } else if (newAppt.type === 'Online') {
              mensagem += `💻 *Sessão Online:*\nO link seguro do Google Meet será gerado pelo seu terapeuta e enviado logo antes da sessão. Fique de olho!\n\n`;
          }
          mensagem += `Um abraço e te esperamos! 💙`;
          
          await sendWhatsAppMessage(newAppt.patient_id, patientData.phone, mensagem, 'appointment_created');
      }

      if (therapistData && therapistData.phone) {
          let msgTerapeuta = `Olá, *${therapistData.name.split(' ')[0]}*! 👋\n\n`;
          msgTerapeuta += `Você tem um novo agendamento marcado.\n\n`;
          msgTerapeuta += `👤 *Paciente:* ${patientData?.name || 'Não informado'}\n`;
          if (sessionInfoMsg) msgTerapeuta += `${sessionInfoMsg}\n`;
          msgTerapeuta += `📅 *Data:* ${dataFormatada}\n`;
          msgTerapeuta += `⏰ *Horário:* ${newAppt.time}\n`;
          msgTerapeuta += `📍 *Modalidade:* ${newAppt.type}\n`;
          msgTerapeuta += `📍 *Local:* ${locationText}\n`;
          
          if (meetLink && newAppt.type === 'Online') {
              msgTerapeuta += `\n🔗 *Link do Meet da Sessão:*\n${meetLink}`;
          }
          await sendWhatsAppMessage(null, therapistData.phone, msgTerapeuta, 'appointment_created_therapist');
      }

      fetchData();
      setWizardStep(5);
    } catch (error) {
      console.error('Erro ao agendar:', error);
      alert('Falha ao realizar agendamento.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddBatchAppointments = async () => {
    try {
      setErrorMsg(null);
      if (!newAppt.patient_id || !newAppt.therapist_id || !newAppt.batch_dates.length) {
        setErrorMsg('Dados incompletos para agendamento em lote.');
        return;
      }
      setLoading(true);

      const tzo = -new Date().getTimezoneOffset();
      const dif = tzo >= 0 ? '+' : '-';
      const pad = (num: number) => (Math.floor(Math.abs(num)) < 10 ? '0' : '') + Math.floor(Math.abs(num));
      const tzOffset = dif + pad(tzo / 60) + ':' + pad(tzo % 60);

      // Check conflicts for ALL dates
      for (const bd of newAppt.batch_dates) {
         const startTime = `${bd.date}T${bd.time}:00${tzOffset}`;
         const endTime = new Date(new Date(startTime).getTime() + 60 * 60 * 1000).toISOString();
         
         const { data: conflicts } = await supabase
           .from('appointments')
           .select('id')
           .eq('therapist_id', newAppt.therapist_id)
           .lt('start_time', endTime)
           .gt('end_time', startTime)
           .neq('status', 'cancelled');
           
         if (conflicts && conflicts.length > 0) {
            setErrorMsg(`Conflito de horário no dia ${new Date(bd.date).toLocaleDateString('pt-BR')} às ${bd.time}. Ajuste manualmente esta data no passo anterior.`);
            setLoading(false);
            return;
         }

         if (newAppt.room_id && newAppt.type !== 'Online') {
           const { data: roomConflicts } = await supabase
             .from('appointments')
             .select('id')
             .eq('room_id', newAppt.room_id)
             .lt('start_time', endTime)
             .gt('end_time', startTime)
             .neq('status', 'cancelled')
             .neq('type', 'Online');
           if (roomConflicts && roomConflicts.length > 0) {
             setErrorMsg(`Conflito de sala no dia ${new Date(bd.date).toLocaleDateString('pt-BR')} às ${bd.time}. Selecione outra sala ou horário.`);
             setLoading(false);
             return;
           }
         }
      }

      // If no conflicts, insert all (incrementando número da sessão manualmente a partir do informado)
      const startingSessionNum = newAppt.session_number && Number(newAppt.session_number) > 0 ? Number(newAppt.session_number) : 1;
      const appointmentsToInsert = newAppt.batch_dates.map((bd, idx) => {
         const startTime = `${bd.date}T${bd.time}:00${tzOffset}`;
         const endTime = new Date(new Date(startTime).getTime() + 60 * 60 * 1000).toISOString();
         return {
            patient_id: newAppt.patient_id,
            therapist_id: newAppt.therapist_id,
            room_id: newAppt.type === 'Online' ? null : (newAppt.room_id || null),
            start_time: startTime,
            end_time: endTime,
            type: newAppt.type,
            service_id: newAppt.service_id || null,
            package_id: newAppt.use_package_id || null,
            session_category: (newAppt as any).session_category || 'sessao_avulsa',
            session_number: startingSessionNum + idx,
            status: 'scheduled'
         };
      });

      const { error: insertError } = await supabase.from('appointments').insert(appointmentsToInsert);
      if (insertError) throw insertError;

      // Promover paciente para 'Ativo' caso ainda conste como lead
      try {
        await supabase
          .from('patients')
          .update({ status: 'Ativo' })
          .eq('id', newAppt.patient_id)
          .or('status.ilike.lead,status.is.null');
      } catch (_) {}

      // Update package (unificado via syncPackageUsage)
      if (newAppt.use_package_id) {
        await syncPackageUsage(newAppt.use_package_id, {
          delta: newAppt.batch_dates.length,
          serviceId: newAppt.service_id || null
        });
      }

      const clinicAddress = await fetchClinicAddress();
      const roomName = getRoomNameById(newAppt.room_id);
      const locationText = buildAppointmentLocationText(newAppt.type, clinicAddress, roomName);
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');

      // Send WhatsApp message to patient and therapist with Date, Time & Location
      const { data: patientData } = await supabase.from('patients').select('phone, name').eq('id', newAppt.patient_id).single();
      const { data: therapistData } = await supabase.from('therapists').select('phone, name').eq('id', newAppt.therapist_id).single();

      if (patientData && patientData.phone) {
         const firstName = patientData.name.split(' ')[0];
         let mensagem = `Olá, *${firstName}*! ✨\n\nAs ${newAppt.batch_dates.length} sessões do seu tratamento na *Clínica Tzion Terapias* foram agendadas com sucesso!\n\nConfira as datas marcadas:\n`;
         
         newAppt.batch_dates.forEach((bd, i) => {
            mensagem += `📅 Sessão ${startingSessionNum + i}: ${new Date(`${bd.date}T12:00:00`).toLocaleDateString('pt-BR')} às ${bd.time}\n`;
         });
         
         mensagem += `\n📍 *Modalidade:* ${newAppt.type}\n`;
         mensagem += `📍 *Local:* ${locationText}\n`;
         if (newAppt.type === 'Online') {
             mensagem += `\n💻 *Sessão Online:*\nOs links do Google Meet serão enviados antes de cada sessão.\n`;
         }
         mensagem += `\nQualquer dúvida ou necessidade de ajuste, estamos à disposição! 💙`;
         
         await sendWhatsAppMessage(newAppt.patient_id, patientData.phone, mensagem, 'batch_scheduled');
      }

      if (therapistData && therapistData.phone) {
         const firstNameT = therapistData.name.split(' ')[0];
         let msgT = `Olá, *${firstNameT}*! 📅\n\nSérie de ${newAppt.batch_dates.length} sessões agendada com *${patientData?.name || 'Paciente'}*:\n`;
         newAppt.batch_dates.forEach((bd, i) => {
            msgT += `• Sessão ${startingSessionNum + i}: ${new Date(`${bd.date}T12:00:00`).toLocaleDateString('pt-BR')} às ${bd.time}\n`;
         });
         msgT += `\n📍 *Local:* ${locationText}`;
         await sendWhatsAppMessage(null, therapistData.phone, msgT, 'batch_scheduled_therapist');
      }

      fetchData();
      setWizardStep(5);
    } catch (error) {
      console.error('Erro ao agendar lote:', error);
      alert('Falha ao realizar agendamento em lote.');
    } finally {
      setLoading(false);
    }
  };


  // Carga inicial dos dados estáticos e dinâmicos
  useEffect(() => {
    fetchData(true);
  }, []);

  useEffect(() => {
    if (location.search.includes('new=true')) {
      handleOpenWizard();
    }
  }, [location.search]);

  // Monitora mudança de data visível na agenda para recarregar agendamentos do período
  const isMounted = React.useRef(false);
  useEffect(() => {
    if (isMounted.current) {
      fetchData(false);
    } else {
      isMounted.current = true;
    }
  }, [currentDate]);

  // Integração com Supabase Realtime para atualizar agendamentos
  useEffect(() => {
    const channel = supabase
      .channel('agenda_appointments_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'appointments' },
        (payload: any) => {
          if (payload.eventType === 'UPDATE' && payload.new?.status === 'calling' && payload.old?.status !== 'calling') {
            playRoomReleasedChime();
            setToastMessage('🚪 Sala Liberada! O terapeuta chamou o próximo paciente.');
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification('🚪 Sala Liberada - Tzion Terapias', {
                body: 'O terapeuta liberou a sala para o próximo atendimento.',
                icon: '/favicon.ico'
              });
            }
            setTimeout(() => setToastMessage(null), 6000);
          }
          if (payload.eventType === 'UPDATE' && payload.new?.status === 'arrived' && payload.old?.status !== 'arrived') {
            playCheckinChime();
            setToastMessage('🔔 Paciente Chegou! Check-in realizado na recepção.');
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification('🔔 Paciente Chegou - Tzion Terapias', {
                body: 'Um paciente acabou de fazer check-in e está aguardando.',
                icon: '/favicon.ico'
              });
            }
            setTimeout(() => setToastMessage(null), 6000);
          }
          fetchData(false);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentDate, patients, therapists]);

  // Calcula horários disponíveis no reagendamento
  useEffect(() => {
    if (rescheduleData.date && reschedulingAppt) {
       const allSlots = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
       
       const targetRoomId = rescheduleData.room_id || reschedulingAppt.room_id;
       const targetType = rescheduleData.type || reschedulingAppt.type;
       const conflicts = appointments.filter(a => {
           if (a.status === 'cancelled') return false;
           if (a.id === reschedulingAppt.id) return false; // Ignora o próprio agendamento
           
           const d = new Date(a.start_time);
           const localDate = `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
           if (localDate !== rescheduleData.date) return false;

           if (reschedulingAppt.is_room_rental) {
             return Boolean(targetRoomId && a.room_id === targetRoomId && a.type !== 'Online');
           }
           const therapistConflict = Boolean(reschedulingAppt.therapist_id && a.therapist_id === reschedulingAppt.therapist_id);
           const roomConflict = Boolean(targetRoomId && targetType !== 'Online' && a.room_id === targetRoomId && a.type !== 'Online');
           return therapistConflict || roomConflict;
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
  }, [rescheduleData.date, rescheduleData.room_id, rescheduleData.type, reschedulingAppt, appointments]);

  const handleCancelAppointment = (event: Appointment) => {
     setCancelConfirmationAppt(event);
  };

  const executeCancelAppointment = async () => {
    if (!cancelConfirmationAppt) return;
    const event = cancelConfirmationAppt;
    setCancelConfirmationAppt(null);

    try {
      setLoading(true);
      
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'cancelled' })
        .eq('id', event.id);

      if (error) throw error;

      // Estornar sessão do pacote vinculado, caso não estivesse cancelada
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
      const clinicAddress = await fetchClinicAddress();
      const roomName = event.room_name || getRoomNameById(event.room_id);
      const locationText = buildAppointmentLocationText(event.type, clinicAddress, roomName, event.meet_link);

      // Dispara o Webhook do n8n para cancelar o evento no Google Calendar
      if (!event.is_room_rental) {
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
                        google_event_id: (event as any).google_event_id || null,
                        patient_name: event.patient_name,
                        therapist_name: event.therapist_name
                     }
                  })
               });
           }
        } catch (e) {
           console.warn('Erro ao notificar cancelamento ao n8n:', e);
        }
      }

      // Envia notificações via WhatsApp com Data, Hora e Local
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      if (event.is_room_rental && event.renter_phone) {
         const firstName = (event.renter_name || event.patient_name || 'Cliente').split(' ')[0];
         const msg = `Olá, *${firstName}*! ⚠️\n\nConfirmamos o cancelamento da sua locação de sala na *Clínica Tzion Terapias*.\n\n📅 *Data:* ${dataFormatada}\n⏰ *Horário:* ${horaFormatada}\n📍 *Local:* ${locationText}\n\nQualquer dúvida, estamos à disposição! 💙`;
         await sendWhatsAppMessage(null, event.renter_phone, msg, 'room_rental_cancelled');
      } else if (patientData && patientData.phone) {
         const firstName = patientData.name.split(' ')[0];
         const msg = `Olá, *${firstName}*! 👋\n\nConfirmamos o cancelamento da sua sessão na *Clínica Tzion Terapias*.\n\n📅 *Data:* ${dataFormatada}\n⏰ *Horário:* ${horaFormatada}\n📍 *Local:* ${locationText}\n👤 *Terapeuta:* ${event.therapist_name}\n\nSe precisar reagendar, entre em contato conosco! 💙`;
         await sendWhatsAppMessage(event.patient_id, patientData.phone, msg, 'appointment_cancelled');
      }

      if (therapistData && therapistData.phone) {
         const firstNameT = therapistData.name.split(' ')[0];
         const msg = `Olá, *${firstNameT}*! ⚠️\n\nA sessão com o(a) paciente *${patientData?.name || event.patient_name}* foi *cancelada/desmarcada*.\n\n📅 *Data:* ${dataFormatada}\n⏰ *Horário:* ${horaFormatada}\n📍 *Local:* ${locationText}`;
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

  const executeDeleteAppointment = async () => {
    if (!cancelConfirmationAppt) return;
    const event = cancelConfirmationAppt;
    setCancelConfirmationAppt(null);

    try {
      setLoading(true);
      const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', event.id);

      if (error) throw error;

      // Estornar sessão do pacote vinculado ao excluir agendamento ativo
      if (event.package_id && event.status !== 'cancelled') {
        await syncPackageUsage(event.package_id, {
          delta: -1,
          serviceId: event.service_id || null
        });
      }

      setSelectedDateAppointments(prev => prev ? {
         ...prev,
         appts: prev.appts.filter(x => x.id !== event.id)
      } : null);

      setToastMessage('Consulta removida permanentemente com sucesso!');
      setTimeout(() => setToastMessage(null), 3500);
      fetchData(false);
    } catch (e: any) {
      console.error(e);
      setToastMessage('Erro ao remover consulta: ' + e.message);
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenRescheduleModal = (app: Appointment) => {
     setReschedulingAppt(app);
     const initialDate = app.start_time ? app.start_time.split('T')[0] : new Date().toISOString().split('T')[0];
     setRescheduleData({
        date: initialDate,
        time: '',
        type: app.type || 'Presencial',
        room_id: app.room_id || '',
        session_category: app.session_category || 'sessao_avulsa',
        session_number: app.session_number || 1
     });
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
      const durationMs = reschedulingAppt.end_time && reschedulingAppt.start_time
        ? Math.max(60 * 60 * 1000, new Date(reschedulingAppt.end_time).getTime() - new Date(reschedulingAppt.start_time).getTime())
        : 60 * 60 * 1000;
      const endTime = new Date(new Date(startTime).getTime() + durationMs).toISOString();
      const finalType = rescheduleData.type || reschedulingAppt.type || 'Presencial';
      const finalRoomId = finalType === 'Online'
        ? null
        : (rescheduleData.room_id !== undefined ? (rescheduleData.room_id || null) : (reschedulingAppt.room_id || null));
      const manualSessionNum = rescheduleData.session_number && Number(rescheduleData.session_number) > 0 ? Number(rescheduleData.session_number) : null;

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
          status: 'scheduled',
          session_category: rescheduleData.session_category || reschedulingAppt.session_category || 'sessao_avulsa',
          session_number: reschedulingAppt.is_room_rental ? null : manualSessionNum
        })
        .eq('id', reschedulingAppt.id);

      if (error) throw error;

      const clinicAddress = await fetchClinicAddress();
      const roomName = getRoomNameById(finalRoomId);
      const locationText = buildAppointmentLocationText(finalType, clinicAddress, roomName, reschedulingAppt.meet_link);

      // Busca contatos para enviar avisos
      const { data: patientData } = reschedulingAppt.patient_id
        ? await supabase.from('patients').select('phone, name').eq('id', reschedulingAppt.patient_id).maybeSingle()
        : { data: null };
      const { data: therapistData } = reschedulingAppt.therapist_id
        ? await supabase.from('therapists').select('phone, name').eq('id', reschedulingAppt.therapist_id).maybeSingle()
        : { data: null };
      const dataFormatada = new Date(startTime).toLocaleDateString('pt-BR');
      const newTime = rescheduleData.time;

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
                      google_event_id: (reschedulingAppt as any).google_event_id || null,
                      meet_link: reschedulingAppt.meet_link || null,
                      patient_name: reschedulingAppt.patient_name,
                      therapist_name: reschedulingAppt.therapist_name,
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

      // Envia notificações via WhatsApp com Data, Hora e Local
      const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
      const sessionTypeName = formatSessionBadgeLabel(
        rescheduleData.session_category || reschedulingAppt.session_category,
        manualSessionNum,
        reschedulingAppt.is_room_rental
      );

      if (reschedulingAppt.is_room_rental && reschedulingAppt.renter_phone) {
         const firstName = (reschedulingAppt.renter_name || reschedulingAppt.patient_name || 'Cliente').split(' ')[0];
         const msg = `Olá, *${firstName}*! 🔄\n\nSua locação de sala na *Clínica Tzion Terapias* foi reagendada!\n\n📅 *Nova Data:* ${dataFormatada}\n⏰ *Novo Horário:* ${newTime}\n📍 *Local:* ${locationText}\n\nQualquer dúvida, estamos à disposição! 💙`;
         await sendWhatsAppMessage(null, reschedulingAppt.renter_phone, msg, 'room_rental_rescheduled');
      } else if (patientData && patientData.phone) {
         const firstName = patientData.name.split(' ')[0];
         let msg = `Olá, *${firstName}*! ✨\n\nSua sessão na *Clínica Tzion Terapias* foi reagendada com sucesso!\n\n📅 *Nova Data:* ${dataFormatada}\n⏰ *Novo Horário:* ${newTime}\n📍 *Modalidade:* ${finalType}\n🏷️ *Atendimento:* ${sessionTypeName}\n📍 *Local:* ${locationText}\n\n`;
         if (finalType === 'Online' && !reschedulingAppt.meet_link) {
            msg += `💻 *Sessão Online:*\nO link seguro do Google Meet será gerado pelo seu terapeuta e enviado logo antes da sessão.\n\n`;
         }
         msg += `Um abraço e te esperamos! 💙`;
         await sendWhatsAppMessage(reschedulingAppt.patient_id, patientData.phone, msg, 'appointment_rescheduled');
      }

      if (therapistData && therapistData.phone) {
         const firstNameT = therapistData.name.split(' ')[0];
         let msg = `Olá, *${firstNameT}*! 🔄\n\nA sessão do paciente *${patientData?.name || reschedulingAppt.patient_name}* foi reagendada.\n\n📅 *Nova Data:* ${dataFormatada}\n⏰ *Novo Horário:* ${newTime}\n📍 *Modalidade:* ${finalType}\n📍 *Local:* ${locationText}\n`;
         if (finalType === 'Online' && reschedulingAppt.meet_link) {
            msg += `\n🔗 *Link do Meet da Sessão:*\n${reschedulingAppt.meet_link}`;
         }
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

  const todayEvents = appointments.filter(a => new Date(a.start_time).toDateString() === new Date().toDateString() && a.status !== 'cancelled');

  // Retorna a label da sessão do paciente com aquele terapeuta (ex: "3ª Sessão")
  // Conta todos os agendamentos do mesmo paciente com o mesmo terapeuta na janela carregada
  const getSessionLabel = (appt: Appointment): string | null => {
    if (appt.is_room_rental) return '🔑 Locação de Sala';
    if (appt.session_category || appt.session_number) {
      return formatSessionBadgeLabel(appt.session_category, appt.session_number, appt.is_room_rental);
    }
    if (!appt.patient_id || !appt.therapist_id) return null;
    const history = appointments
      .filter(a =>
        a.patient_id === appt.patient_id &&
        a.therapist_id === appt.therapist_id &&
        a.status !== 'cancelled'
      )
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    const idx = history.findIndex(a => a.id === appt.id);
    if (idx === -1) return null;
    return `${idx + 1}ª Sessão`;
  };

  const handleSendReminder = async (event: Appointment) => {
    try {
       const clinicAddress = await fetchClinicAddress();
       const roomName = event.room_name || getRoomNameById(event.room_id);
       const locationText = buildAppointmentLocationText(event.type, clinicAddress, roomName, event.meet_link);
       const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
       const dataFormatada = new Date(event.start_time).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
       const horaFormatada = new Date(event.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

       if (event.is_room_rental) {
         if (!event.renter_phone) {
           alert('Locatário não possui telefone cadastrado.');
           return;
         }
         const firstName = (event.renter_name || event.patient_name || 'Cliente').split(' ')[0];
         const msg = `Olá, *${firstName}*! 🔑\n\nLembrete da sua locação de sala na *Clínica Tzion Terapias*:\n\n📅 *Data:* ${dataFormatada}\n⏰ *Horário:* ${horaFormatada}\n📍 *Local:* ${locationText}\n\nTe esperamos! 💙`;
         await sendWhatsAppMessage(null, event.renter_phone, msg, 'room_rental_reminder');
         setToastMessage('Lembrete de locação enviado via WhatsApp!');
         setTimeout(() => setToastMessage(null), 3500);
         return;
       }

       const { data: patientData } = await supabase.from('patients').select('phone').eq('id', event.patient_id).single();
       if (!patientData?.phone) {
           alert('Paciente não possui telefone cadastrado.');
           return;
       }

       const sessionLabel = getSessionLabel(event);
       const firstName = event.patient_name.split(' ')[0];
       let mensagem = `Olá, *${firstName}*! ✨\n\nPassando aqui para lembrar da sua sessão na *Clínica Tzion Terapias*!\n\n`;
       if (sessionLabel) {
           mensagem += `📌 *Atendimento:* ${sessionLabel}\n`;
       }
       mensagem += `📅 *Data:* ${dataFormatada}\n`;
       mensagem += `⏰ *Horário:* ${horaFormatada}\n`;
       mensagem += `📍 *Modalidade:* ${event.type}\n`;
       mensagem += `📍 *Local:* ${locationText}\n\n`;

       if (event.type === 'Online' && !event.meet_link) {
           mensagem += `💻 *Sessão Online:*\nO link do Google Meet será gerado e enviado logo antes da sessão iniciar. Fique de olho!\n\n`;
       }
       mensagem += `Um abraço e até mais tarde! 💙`;
       
       await sendWhatsAppMessage(event.patient_id, patientData.phone, mensagem, 'appointment_reminder');
       setToastMessage('Lembrete enviado com sucesso via WhatsApp!');
       setTimeout(() => setToastMessage(null), 3500);
    } catch (e: any) {
       console.error(e);
       setToastMessage('Erro ao enviar lembrete: ' + e.message);
       setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const handleCheckin = async (event: Appointment) => {
     try {
         const { error } = await supabase.from('appointments').update({
             status: 'arrived'
         }).eq('id', event.id);
         
         if (error) throw error;
         
         // Notificar o terapeuta via WhatsApp com Data, Hora e Local/Sala
         if (!event.is_room_rental && event.therapist_id) {
           try {
               const { data: therapistData } = await supabase
                   .from('therapists')
                   .select('name, phone')
                   .eq('id', event.therapist_id)
                   .maybeSingle();

               if (therapistData && therapistData.phone) {
                   const { sendWhatsAppMessage } = await import('@/src/lib/whatsapp');
                   const dataFmt = new Date(event.start_time).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
                   const time = new Date(event.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
                   const clinicAddress = await fetchClinicAddress();
                   const roomName = event.room_name || getRoomNameById(event.room_id);
                   const locationText = buildAppointmentLocationText(event.type, clinicAddress, roomName, event.meet_link);
                   const msg = `Olá, *${therapistData.name.split(' ')[0]}*! 🔔\n\nSeu paciente *${event.patient_name}* acabou de realizar o check-in na recepção!\n\n📅 *Data:* ${dataFmt}\n⏰ *Horário:* ${time}\n📍 *Local:* ${locationText}\n\nEle(a) já está te aguardando!`;
                   await sendWhatsAppMessage(null, therapistData.phone, msg, 'patient_arrived_therapist');
               }
           } catch (notifyError) {
               console.error('Erro ao enviar notificação de check-in para o terapeuta:', notifyError);
           }
         }
         
         playCheckinChime();
         setToastMessage(event.is_room_rental ? 'Check-in da locação registrado!' : 'Check-in realizado! Terapeuta notificado.');
         setTimeout(() => setToastMessage(null), 3500);
         fetchData(); 
     } catch(e: any) {
         console.error(e);
         setToastMessage('Erro no check-in: ' + e.message);
         setTimeout(() => setToastMessage(null), 3500);
     }
  };

  const handleReleaseRoom = async (event: Appointment) => {
    try {
      const { error } = await supabase.from('appointments').update({
        status: 'calling'
      }).eq('id', event.id);
      
      if (error) throw error;
      playRoomReleasedChime();
      setToastMessage('🚪 Sala Liberada! Alerta emitido.');
      setTimeout(() => setToastMessage(null), 4000);
      fetchData(false);
    } catch(e: any) {
      console.error(e);
      setToastMessage('Erro ao liberar sala: ' + e.message);
      setTimeout(() => setToastMessage(null), 4000);
    }
  };

  const handleFinishSession = async (event: Appointment) => {
     if (!confirm(`Confirmar o encerramento da sessão de ${event.patient_name}? O NPS será programado.`)) return;
     
     try {
         const { error } = await supabase.from('appointments').update({
             status: 'completed',
             completed_at: new Date().toISOString(),
             nps_sent: false
         }).eq('id', event.id);
         
         if (error) throw error;
         
         setToastMessage('Sessão finalizada! Pesquisa NPS programada.');
         setTimeout(() => setToastMessage(null), 3500);
         fetchData(); 
     } catch(e: any) {
         console.error(e);
         setToastMessage('Erro ao finalizar sessão: ' + e.message);
         setTimeout(() => setToastMessage(null), 3500);
     }
  };

  const handlePrev = () => {
    const d = new Date(currentDate);
    if (viewMode === 'month') d.setMonth(d.getMonth() - 1);
    if (viewMode === 'week') d.setDate(d.getDate() - 7);
    if (viewMode === 'day') d.setDate(d.getDate() - 1);
    setCurrentDate(d);
  };

  const handleNext = () => {
    const d = new Date(currentDate);
    if (viewMode === 'month') d.setMonth(d.getMonth() + 1);
    if (viewMode === 'week') d.setDate(d.getDate() + 7);
    if (viewMode === 'day') d.setDate(d.getDate() + 1);
    setCurrentDate(d);
  };

  const handleToday = () => setCurrentDate(new Date());

  const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const headerTitle = viewMode === 'month' 
    ? `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`
    : viewMode === 'week'
    ? `Semana de ${currentDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
    : `${currentDate.toLocaleDateString('pt-BR')}`;

  const renderCalendar = () => {
    if (viewMode === 'month') {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const firstDay = new Date(year, month, 1).getDay();
      
      const blanks = Array.from({ length: firstDay }, () => null);
      const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
      const totalSlots = [...blanks, ...days];
      while(totalSlots.length % 7 !== 0) totalSlots.push(null);

      return (
        <div className="overflow-x-auto w-full rounded-[2rem] border border-slate-200 shadow-sm bg-slate-200 custom-scrollbar">
          <div className="grid grid-cols-7 gap-px min-w-[700px] bg-slate-200">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day) => (
              <div key={day} className="bg-slate-50 p-4 text-center">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{day}</span>
              </div>
            ))}
            {totalSlots.map((dayNum, i) => {
              if (dayNum === null) return <div key={i} className="bg-slate-50/50 h-32 p-3 opacity-30" />;
              
              const cellDate = new Date(year, month, dayNum);
              const dayAppts = appointments.filter(a => {
                 const d = new Date(a.start_time);
                 return d.getDate() === dayNum && d.getMonth() === month && d.getFullYear() === year;
              });
              const dayBlocks = scheduleBlocks.filter(b => {
                const bs = new Date(b.start_time);
                const be = new Date(b.end_time);
                const cellStart = new Date(year, month, dayNum, 0, 0, 0);
                const cellEnd = new Date(year, month, dayNum, 23, 59, 59);
                return bs <= cellEnd && be >= cellStart;
              });
              const isToday = cellDate.toDateString() === new Date().toDateString();
              const hasBlock = dayBlocks.length > 0;
              
              return (
                <div 
                  key={i} 
                  onClick={() => dayAppts.length > 0 && setSelectedDateAppointments({ date: cellDate, appts: dayAppts })}
                  className={cn("bg-white h-32 p-3 transition-all group relative", dayAppts.length > 0 ? 'hover:bg-indigo-50/30 cursor-pointer' : '', hasBlock ? 'bg-orange-50/40' : '')}
                >
                  <span className={cn("text-sm font-bold", isToday ? 'bg-indigo-600 text-white w-7 h-7 flex items-center justify-center rounded-lg shadow-lg shadow-indigo-100' : 'text-slate-600')}>
                    {dayNum}
                  </span>
                  {hasBlock && (
                    <div className="absolute top-1 left-1 flex flex-col gap-0.5">
                      {dayBlocks.slice(0, 2).map((b: any, bi: number) => (
                        <div key={bi} className="flex items-center gap-1 px-1.5 py-0.5 bg-orange-100 border border-orange-200 text-orange-700 rounded text-[8px] font-bold">
                          <BanIcon className="w-2 h-2" />
                          <span className="truncate max-w-[60px]">{b.reason || 'Bloqueado'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 space-y-1">
                    {dayAppts.slice(0, 2).map((appt, idx) => (
                      <div key={idx} className={cn(
                        "px-2 py-1 rounded text-[9px] font-bold truncate border flex items-center gap-1",
                        appt.is_room_rental
                          ? "bg-amber-50 border-amber-200 text-amber-800"
                          : "bg-indigo-50 border-indigo-100 text-indigo-700"
                      )}>
                        {appt.room_name && (
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: appt.room_color || '#6366f1' }} title={appt.room_name} />
                        )}
                        <span className="truncate">
                          {new Date(appt.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} - {appt.patient_name}{appt.room_name ? ` (${appt.room_name})` : ''}
                        </span>
                      </div>
                    ))}
                    {dayAppts.length > 2 && <div className="text-[8px] text-slate-400 font-bold px-1">+{dayAppts.length - 2} mais</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }
    
    // Visões de Dia e Semana
    const getDaysForView = () => {
      if (viewMode === 'day') return [currentDate];
      const start = new Date(currentDate);
      start.setDate(start.getDate() - start.getDay()); // Domingo
      return Array.from({length: 7}, (_, i) => {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        return d;
      });
    };

    const daysToRender = getDaysForView();

    return (
      <div className={cn(viewMode === 'week' ? "overflow-x-auto w-full rounded-[2rem] border border-slate-200 shadow-sm bg-slate-200 custom-scrollbar" : "")}>
        <div className={cn("grid gap-px overflow-hidden", viewMode === 'week' ? "grid-cols-7 min-w-[1050px]" : "grid-cols-1 rounded-[2rem] border border-slate-200 shadow-sm bg-slate-200")}>
          {daysToRender.map((date, i) => (
            <div key={i} className="bg-slate-50 p-4 text-center border-b border-slate-200">
               <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                 {date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })}
               </span>
            </div>
          ))}
          {daysToRender.map((date, i) => {
            const dayAppts = appointments.filter(a => new Date(a.start_time).toDateString() === date.toDateString());
            const dayBlocks = scheduleBlocks.filter(b => {
              const bs = new Date(b.start_time);
              const be = new Date(b.end_time);
              const cellStart = new Date(date); cellStart.setHours(0,0,0,0);
              const cellEnd = new Date(date); cellEnd.setHours(23,59,59,999);
              return bs <= cellEnd && be >= cellStart;
            });
            return (
              <div key={`content-${i}`} className="bg-white h-[380px] overflow-y-auto custom-scrollbar p-2 sm:p-4 space-y-2 sm:space-y-3">
                 {dayAppts.length === 0 && dayBlocks.length === 0 && <p className="text-xs sm:text-sm text-slate-400 text-center mt-10">Livre</p>}
                 {dayBlocks.map((block: any) => (
                   <div
                     key={`block-${block.id}`}
                     className="p-2 sm:p-3 bg-orange-50 rounded-xl border border-orange-200 flex flex-col gap-1 min-w-0"
                     title={`Bloqueio: ${block.reason}${block.notes ? ' — ' + block.notes : ''}`}
                   >
                     <div className="flex items-center gap-1">
                       <BanIcon className="w-3 h-3 text-orange-500 shrink-0" />
                       <span className="text-orange-700 font-black text-[10px] sm:text-xs">{block.all_day ? 'Dia Inteiro' : `${new Date(block.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} – ${new Date(block.end_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}</span>
                     </div>
                     <p className="font-bold text-slate-800 text-xs truncate">{block.therapists?.name || 'Terapeuta'}</p>
                     <p className="text-[9px] sm:text-[10px] text-orange-600 font-bold uppercase tracking-widest">{block.reason}</p>
                   </div>
                 ))}
                 {dayAppts.map(appt => {
                   const sessionLbl = getSessionLabel(appt);
                   return (
                    <div 
                      key={appt.id} 
                      onClick={() => setSelectedDateAppointments({ date: date, appts: dayAppts })}
                      className={cn(
                        "p-2 sm:p-3 rounded-xl border flex flex-col gap-1.5 transition-colors cursor-pointer min-w-0",
                        appt.is_room_rental
                          ? "bg-amber-50/80 border-amber-200 hover:border-amber-400"
                          : "bg-indigo-50 border-indigo-100 hover:border-indigo-300"
                      )}
                    >
                     <div className="flex flex-wrap items-center justify-between gap-1">
                       <span className={cn("font-black text-[10px] sm:text-xs shrink-0", appt.is_room_rental ? "text-amber-800" : "text-indigo-700")}>
                         {new Date(appt.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                       </span>
                       <span className={cn("text-[8px] sm:text-[9px] font-bold uppercase tracking-widest shrink-0", appt.is_room_rental ? "text-amber-600" : "text-indigo-400")}>
                         {appt.is_room_rental ? 'Locação' : appt.type}
                       </span>
                     </div>
                     <h4 className="font-bold text-slate-900 text-xs sm:text-sm leading-tight truncate">{appt.patient_name}</h4>
                     <p className="text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                       {appt.is_room_rental ? 'Terceiro (Sem cadastro)' : `Com ${appt.therapist_name}`}
                     </p>
                     <div className="flex flex-wrap items-center gap-1 mt-0.5">
                       {appt.room_name && (
                         <span
                           className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-black border bg-white/90 truncate max-w-full"
                           style={{ borderColor: (appt.room_color || '#6366f1') + '55', color: appt.room_color || '#4f46e5' }}
                           title={`Sala: ${appt.room_name}`}
                         >
                           <DoorOpen className="w-2.5 h-2.5 shrink-0" />
                           <span className="truncate">{appt.room_name}</span>
                         </span>
                       )}
                       {sessionLbl && (
                         <span className={cn(
                           "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold truncate max-w-full",
                           appt.is_room_rental ? "bg-amber-100 text-amber-800" : "bg-indigo-100/80 text-indigo-700"
                         )}>
                           <span className="truncate">{sessionLbl}</span>
                         </span>
                       )}
                     </div>
                     {appt.notes && (
                       <div className="mt-0.5 flex items-start gap-1 p-1 bg-amber-100/50 rounded text-[9px] text-amber-700 font-bold border border-amber-200" title={appt.notes}>
                         <MessageCircle className="w-2.5 h-2.5 shrink-0 mt-0.5" />
                         <span className="line-clamp-2">{appt.notes}</span>
                       </div>
                     )}
                    </div>
                  );
                 })}
              </div>
            );
          })}

        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between bg-white p-4 sm:p-6 rounded-[2rem] border border-slate-200 shadow-sm gap-4">
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-4">
          <div className="flex items-center gap-1 sm:gap-2">
            <button onClick={handlePrev} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
              <ChevronLeft className="w-5 h-5 text-slate-400" />
            </button>
            <h2 className="text-lg sm:text-xl font-bold text-slate-800 min-w-[150px] sm:min-w-[200px] text-center capitalize leading-none">{headerTitle}</h2>
            <button onClick={handleNext} className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
               <ChevronRight className="w-5 h-5 text-slate-400" />
            </button>
          </div>
          <button onClick={handleToday} className="px-3 py-1.5 sm:px-4 sm:py-2 border border-slate-200 rounded-lg text-xs sm:text-sm font-bold hover:bg-slate-50 transition-colors text-slate-600">Hoje</button>
        </div>
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 w-full lg:w-auto">
          <div className="flex bg-slate-100 p-1 rounded-xl">
            <button onClick={() => setViewMode('day')} className={cn("px-3 py-1.5 sm:px-4 sm:py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-all", viewMode === 'day' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500 hover:text-slate-700")}>Dia</button>
            <button onClick={() => setViewMode('week')} className={cn("px-3 py-1.5 sm:px-4 sm:py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-all", viewMode === 'week' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500 hover:text-slate-700")}>Semana</button>
            <button onClick={() => setViewMode('month')} className={cn("px-3 py-1.5 sm:px-4 sm:py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-all", viewMode === 'month' ? "bg-white shadow-sm text-indigo-600" : "text-slate-500 hover:text-slate-700")}>Mês</button>
          </div>
          <button 
            onClick={() => handleOpenWizard(true)}
            className="px-4 py-2 sm:px-5 sm:py-2.5 bg-amber-500 text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-amber-600 shadow-lg shadow-amber-100 transition-all active:scale-95 text-center flex items-center justify-center gap-1.5"
          >
            <DoorOpen className="w-4 h-4" /> Locar Sala
          </button>
          <button 
            onClick={() => handleOpenWizard(false)}
            className="px-4 py-2 sm:px-6 sm:py-2.5 bg-indigo-600 text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-indigo-700 shadow-lg shadow-indigo-100 transition-all active:scale-95 text-center flex-1 sm:flex-initial"
          >
            + Novo Agendamento
          </button>
        </div>
      </div>

      {renderCalendar()}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-6">
          <h3 className="text-xl font-bold text-slate-900 tracking-tight">Sessões do Dia ({new Date().toLocaleDateString('pt-BR')})</h3>
          <div className="space-y-3">
            {todayEvents.map((event, i) => {
              const todaySessionLbl = getSessionLabel(event);
              const hora = new Date(event.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

              const statusBadge = event.status === 'completed' ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-600 rounded-xl text-xs font-bold border border-emerald-100 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Finalizado
                </div>
              ) : event.status === 'calling' ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold animate-pulse shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Sala Liberada!
                </div>
              ) : event.status === 'in_progress' ? (
                <div className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 rounded-xl text-xs font-bold border border-blue-100 shrink-0">
                  <Activity className="w-3.5 h-3.5" /> Em Atendimento
                </div>
              ) : event.status === 'arrived' ? (
                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 text-amber-700 rounded-xl text-xs font-bold border border-amber-200 shrink-0">
                    <Clock className="w-3.5 h-3.5" /> Aguardando
                  </div>
                  <button
                    onClick={() => handleReleaseRoom(event)}
                    title="Liberar Sala"
                    className="px-3 py-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-emerald-200 shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Liberar Sala
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => handleCheckin(event)}
                  title="Fazer Check-in"
                  className="px-4 py-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-indigo-100 shrink-0 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" /> Check-in
                </button>
              );

              return (
                <div key={i} className={cn(
                  "group rounded-2xl border transition-all",
                  event.status === 'in_progress'
                    ? "bg-blue-50/60 border-blue-200"
                    : event.status === 'completed'
                    ? "bg-emerald-50/40 border-emerald-100"
                    : event.status === 'arrived'
                    ? "bg-amber-50/40 border-amber-200"
                    : "bg-white border-slate-100 hover:border-indigo-200 hover:bg-slate-50/50"
                )}>
                  {/* Linha principal */}
                  <div className="flex items-center gap-3 p-4 pb-2">
                    {/* Horário */}
                    <div className="text-indigo-600 font-mono font-black text-base w-14 shrink-0">{hora}</div>
                    <div className="w-px h-8 bg-slate-200 shrink-0" />
                    {/* Nome + terapeuta + sessão */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm sm:text-base text-slate-900 group-hover:text-indigo-600 transition-colors leading-tight">
                          {event.patient_name}
                        </h4>
                        {todaySessionLbl && (
                          <span className={cn(
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap shrink-0",
                            event.is_room_rental ? "bg-amber-100 text-amber-800" : "bg-indigo-100 text-indigo-700"
                          )}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", event.is_room_rental ? "bg-amber-500" : "bg-indigo-500")} />
                            {todaySessionLbl}
                          </span>
                        )}
                        {event.room_name && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap shrink-0 bg-white border shadow-xs"
                            style={{ borderColor: (event.room_color || '#6366f1') + '66', color: event.room_color || '#4f46e5' }}
                          >
                            <DoorOpen className="w-3 h-3 shrink-0" />
                            {event.room_name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 font-medium mt-0.5">
                        {event.is_room_rental
                          ? `Terceiro${event.renter_phone ? ` • ${event.renter_phone}` : ''}${event.rental_value ? ` • R$ ${Number(event.rental_value).toFixed(2).replace('.', ',')}` : ''}`
                          : `Com ${event.therapist_name}`}
                      </p>
                      {event.notes && (
                        <div className="mt-1.5 flex items-start gap-1.5 p-2 bg-amber-50 rounded-xl text-[11px] text-amber-700 font-bold border border-amber-200 max-w-sm">
                          <MessageCircle className="w-3 h-3 shrink-0 mt-0.5 text-amber-600" />
                          <span>{event.notes}</span>
                        </div>
                      )}
                    </div>
                    {/* Tipo online/presencial */}
                    <div className={cn(
                      "hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest shrink-0",
                      event.type === 'Online' ? 'bg-blue-50 text-blue-500' : 'bg-slate-100 text-slate-400'
                    )}>
                      {event.type === 'Online' ? <Video className="w-3 h-3" /> : <MapPin className="w-3 h-3" />}
                      {event.type}
                    </div>
                  </div>

                  {/* Linha de ações */}
                  <div className="flex items-center justify-between px-4 pb-3 pt-0 gap-2">
                    {/* Ações utilitárias */}
                    <div className="flex items-center gap-0.5">
                      <div className={cn(
                        "sm:hidden flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold uppercase mr-1",
                        event.type === 'Online' ? 'bg-blue-50 text-blue-500' : 'bg-slate-100 text-slate-400'
                      )}>
                        {event.type === 'Online' ? <Video className="w-3 h-3" /> : <MapPin className="w-3 h-3" />}
                        {event.type}
                      </div>
                      {event.patient_id && (
                        <button
                          onClick={() => setNotesPatient({ id: event.patient_id!, name: event.patient_name })}
                          title="Anotações do Paciente"
                          className="p-1.5 hover:bg-amber-100 hover:text-amber-700 rounded-lg transition-colors text-slate-300"
                        >
                          <StickyNote className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleSendReminder(event)}
                        title="Enviar Lembrete WhatsApp"
                        className="p-1.5 hover:bg-emerald-100 hover:text-emerald-600 rounded-lg transition-colors text-slate-300"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                      {event.status !== 'completed' && (
                        <>
                          <button
                            onClick={() => handleOpenRescheduleModal(event)}
                            title="Reagendar"
                            className="p-1.5 hover:bg-slate-100 hover:text-indigo-600 rounded-lg transition-colors text-slate-300"
                          >
                            <CalendarIcon className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleCancelAppointment(event)}
                            title="Cancelar"
                            className="p-1.5 hover:bg-rose-50 hover:text-rose-500 rounded-lg transition-colors text-slate-300"
                          >
                            <X className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleFinishSession(event)}
                            title="Finalizar Sessão"
                            className="p-1.5 hover:bg-emerald-50 hover:text-emerald-600 rounded-lg transition-colors text-slate-300"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                    {/* Status / CTA principal */}
                    {statusBadge}
                  </div>
                </div>
              );
            })}
            {!loading && todayEvents.length === 0 && (
              <div className="py-20 text-center text-slate-400 font-medium">Nenhuma sessão marcada para hoje.</div>
            )}
            {loading && (
              <div className="py-20 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /></div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-indigo-600 p-8 rounded-[2.5rem] text-white shadow-xl shadow-indigo-100 relative overflow-hidden">
            <div className="relative z-10">
              <h4 className="font-bold text-xl mb-6">Resumo Geral</h4>
              <div className="space-y-6">
                {[
                  { label: 'Total de Agendamentos', val: appointments.length.toString() },
                  { label: 'Pacientes Cadastrados', val: patients.length.toString() },
                  { label: 'Terapeutas Ativos', val: therapists.length.toString() },
                ].map((stat, i) => (
                  <div key={i} className="flex justify-between items-end border-b border-white/10 pb-4 last:border-0 last:pb-0">
                    <p className="text-indigo-100/70 text-xs font-bold uppercase tracking-widest w-1/2">{stat.label}</p>
                    <p className="text-4xl font-bold">{stat.val}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-3xl" />
          </div>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-2xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh] min-h-[500px]">
            <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                 <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                   {newAppt.is_room_rental ? 'Locar Sala para Terceiros' : 'Agendar Sessão / Consulta'}
                 </h3>
                 <div className="flex items-center gap-2 mt-2">
                    <span className={`w-2 h-2 rounded-full ${wizardStep >= 1 ? 'bg-indigo-600' : 'bg-slate-200'}`}></span>
                    <span className={`w-2 h-2 rounded-full ${wizardStep >= 2 ? 'bg-indigo-600' : 'bg-slate-200'}`}></span>
                    {!newAppt.is_room_rental && (
                      <span className={`w-2 h-2 rounded-full ${wizardStep >= 3 ? 'bg-indigo-600' : 'bg-slate-200'}`}></span>
                    )}
                 </div>
              </div>
              <button onClick={() => setShowModal(false)} className="p-2 hover:bg-white rounded-full transition-colors text-slate-400 border border-transparent hover:border-slate-200">
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="p-8 space-y-8 flex-1 flex flex-col overflow-y-auto">
               
               {errorMsg && (
                 <div className="bg-red-50 text-red-600 p-4 rounded-xl border border-red-200 flex items-center justify-center font-bold text-sm text-center">
                   {errorMsg}
                 </div>
               )}

               {wizardStep === 1 && (
                  <div className="space-y-8 animate-in slide-in-from-right-4 duration-300">
                     {/* Alternador Sessão Clínica vs Locação de Sala para Terceiros */}
                     <div className="p-1.5 bg-slate-100 rounded-2xl grid grid-cols-2 gap-1.5">
                       <button
                         type="button"
                         onClick={() => setNewAppt({ ...newAppt, is_room_rental: false, session_category: 'sessao_avulsa' })}
                         className={cn(
                           "py-3 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer",
                           !newAppt.is_room_rental ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
                         )}
                       >
                         <CalendarIcon className="w-4 h-4" /> Sessão / Consulta
                       </button>
                       <button
                         type="button"
                         onClick={() => setNewAppt({ ...newAppt, is_room_rental: true, type: 'Presencial', session_category: 'locacao_sala' })}
                         className={cn(
                           "py-3 px-4 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer",
                           newAppt.is_room_rental ? "bg-amber-500 text-white shadow-sm" : "text-slate-500 hover:text-slate-700"
                         )}
                       >
                         <DoorOpen className="w-4 h-4" /> Locar Sala (Terceiros)
                       </button>
                     </div>

                     {newAppt.is_room_rental ? (
                       <div className="space-y-6">
                         <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-medium">
                           Reserve uma sala para profissionais externos ou terceiros <strong>sem necessidade de cadastro prévio</strong> no sistema. O horário ficará bloqueado na sala para evitar conflitos.
                         </div>

                         {/* Seleção de Sala */}
                         <div className="space-y-3">
                           <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sala para Locação *</label>
                           {rooms.length > 0 ? (
                             <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                               {rooms.map(r => (
                                 <button
                                   key={r.id}
                                   type="button"
                                   onClick={() => setNewAppt({ ...newAppt, room_id: r.id })}
                                   className={cn(
                                     "p-4 rounded-2xl border-2 text-left flex items-center gap-3 transition-all cursor-pointer",
                                     newAppt.room_id === r.id ? "border-amber-500 bg-amber-50/70" : "border-slate-100 bg-white hover:border-slate-200"
                                   )}
                                 >
                                   <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: (r.color || '#f59e0b') + '22', border: `2px solid ${r.color || '#f59e0b'}` }}>
                                     <DoorOpen className="w-4 h-4" style={{ color: r.color || '#d97706' }} />
                                   </div>
                                   <span className="font-bold text-sm text-slate-800">{r.name}</span>
                                 </button>
                               ))}
                             </div>
                           ) : (
                             <p className="text-xs text-rose-500 font-bold">Nenhuma sala ativa cadastrada. Cadastre salas em Configurações &gt; Salas de Atendimento.</p>
                           )}
                         </div>

                         {/* Dados do Locatário (Sem Cadastro Prévio) */}
                         <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                           <div className="space-y-1.5 sm:col-span-2">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Nome Completo do Locatário / Terceiro *</label>
                             <input
                               type="text"
                               value={newAppt.renter_name}
                               onChange={(e) => setNewAppt({ ...newAppt, renter_name: e.target.value })}
                               placeholder="Ex: Dra. Maria Silva"
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                             />
                           </div>
                           <div className="space-y-1.5">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Telefone / WhatsApp (para alertas)</label>
                             <input
                               type="tel"
                               value={newAppt.renter_phone}
                               onChange={(e) => setNewAppt({ ...newAppt, renter_phone: e.target.value })}
                               placeholder="(63) 99999-9999"
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                             />
                           </div>
                           <div className="space-y-1.5">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">CPF / Registro (opcional)</label>
                             <input
                               type="text"
                               value={newAppt.renter_document}
                               onChange={(e) => setNewAppt({ ...newAppt, renter_document: e.target.value })}
                               placeholder="Opcional"
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                             />
                           </div>
                           <div className="space-y-1.5">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Duração (horas)</label>
                             <select
                               value={newAppt.rental_duration_hours}
                               onChange={(e) => setNewAppt({ ...newAppt, rental_duration_hours: parseInt(e.target.value) || 1 })}
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-amber-500 cursor-pointer"
                             >
                               {[1, 2, 3, 4, 6, 8].map(h => (
                                 <option key={h} value={h}>{h} {h === 1 ? 'hora' : 'horas'}</option>
                               ))}
                             </select>
                           </div>
                           <div className="space-y-1.5">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Valor da Locação R$ (opcional)</label>
                             <input
                               type="text"
                               value={newAppt.rental_value}
                               onChange={(e) => setNewAppt({ ...newAppt, rental_value: e.target.value })}
                               placeholder="Ex: 80,00"
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                             />
                           </div>
                           {newAppt.rental_value && parseFloat(String(newAppt.rental_value).replace(',', '.')) > 0 && (
                             <label className="sm:col-span-2 flex items-center gap-2.5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl cursor-pointer">
                               <input
                                 type="checkbox"
                                 checked={newAppt.record_financial}
                                 onChange={(e) => setNewAppt({ ...newAppt, record_financial: e.target.checked })}
                                 className="w-4 h-4 rounded text-emerald-600"
                               />
                               <span className="text-xs font-bold text-emerald-800">Lançar receita de locação automaticamente no Financeiro (Pago)</span>
                             </label>
                           )}
                           <div className="space-y-1.5 sm:col-span-2">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Observações (opcional)</label>
                             <input
                               type="text"
                               value={newAppt.notes}
                               onChange={(e) => setNewAppt({ ...newAppt, notes: e.target.value })}
                               placeholder="Ex: Atendimento particular de psicologia..."
                               className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-amber-500"
                             />
                           </div>
                         </div>
                       </div>
                     ) : (
                       <>
                         <div className="space-y-4">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Modalidade do Atendimento</label>
                            <div className="grid grid-cols-2 gap-4">
                               <button 
                                  type="button"
                                  onClick={() => setNewAppt({...newAppt, type: 'Presencial'})}
                                  className={cn(
                                  "p-6 rounded-[2rem] font-bold flex flex-col items-center justify-center gap-3 border-2 transition-all",
                                  newAppt.type === 'Presencial' ? "bg-indigo-50 border-indigo-500 text-indigo-700" : "bg-white border-slate-100 hover:border-slate-300 text-slate-400 hover:text-slate-600 hover:bg-slate-50"
                                  )}
                               >
                                  <MapPin className="w-8 h-8" /> 
                                  <span>Presencial</span>
                               </button>
                               <button 
                                  type="button"
                                  onClick={() => setNewAppt({...newAppt, type: 'Online'})}
                                  className={cn(
                                  "p-6 rounded-[2rem] font-bold flex flex-col items-center justify-center gap-3 border-2 transition-all",
                                  newAppt.type === 'Online' ? "bg-blue-50 border-blue-500 text-blue-700" : "bg-white border-slate-100 hover:border-slate-300 text-slate-400 hover:text-slate-600 hover:bg-slate-50"
                                  )}
                               >
                                  <Video className="w-8 h-8" /> 
                                  <span>Online (Meet)</span>
                               </button>
                            </div>
                         </div>

                         {/* Tipo de Atendimento & Número Manual da Sessão */}
                         <div className="space-y-4">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tipo de Atendimento (Consulta / Sessão)</label>
                            <div className="grid grid-cols-2 gap-3">
                              {[
                                { value: 'consulta_inicial', label: '🌟 Consulta' },
                                { value: 'sessao_avulsa', label: '🎯 Sessão Avulsa' },
                                { value: 'sessao_pacote', label: '📦 Sessão de Pacote' },
                                { value: 'retorno', label: '🔄 Retorno' },
                              ].map(({ value, label }) => (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => setNewAppt({ ...newAppt, session_category: value } as any)}
                                  className={cn(
                                    "px-3 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                                    (newAppt as any).session_category === value
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300'
                                  )}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <div className="space-y-1.5 pt-1">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                Número da Sessão (qual sessão está sendo realizada — manual)
                              </label>
                              <input
                                type="number"
                                min={1}
                                placeholder="Ex: 1, 2, 3..."
                                value={(newAppt as any).session_number ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  setNewAppt({ ...newAppt, session_number: raw === '' ? '' : Math.max(1, parseInt(raw) || 1) } as any);
                                }}
                                className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                         </div>

                         <div className="space-y-4">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Terapeuta</label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                               {therapists.map(t => (
                                  <button 
                                     key={t.id}
                                     type="button"
                                     onClick={() => setNewAppt({...newAppt, therapist_id: t.id, room_id: (t as any).room_id || newAppt.room_id || ''})}
                                     className={cn(
                                        "p-4 rounded-2xl border-2 text-left flex items-center gap-4 transition-all",
                                        newAppt.therapist_id === t.id ? "border-indigo-500 bg-indigo-50" : "border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50"
                                     )}
                                  >
                                     <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center font-black text-xl", newAppt.therapist_id === t.id ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-400")}>{t.name.charAt(0)}</div>
                                     <div>
                                        <h4 className={cn("font-bold", newAppt.therapist_id === t.id ? "text-indigo-900" : "text-slate-700")}>{t.name}</h4>
                                        {(t as any).room_id && rooms.find(r => r.id === (t as any).room_id) && (
                                          <p className="text-xs text-indigo-500 font-bold flex items-center gap-1 mt-0.5">
                                            <DoorOpen className="w-3 h-3" />
                                            {rooms.find(r => r.id === (t as any).room_id)?.name}
                                          </p>
                                        )}
                                     </div>
                                  </button>
                               ))}
                            </div>
                         </div>

                         {/* Tag da Sala no Agendamento */}
                         {rooms.length > 0 && newAppt.type !== 'Online' && (
                           <div className="space-y-3">
                             <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                               <DoorOpen className="w-3.5 h-3.5 text-indigo-500" /> Sala de Atendimento (Tag da Sala)
                             </label>
                             <div className="flex flex-wrap gap-2">
                               <button
                                 type="button"
                                 onClick={() => setNewAppt({ ...newAppt, room_id: '' })}
                                 className={cn(
                                   "px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                                   !newAppt.room_id ? "bg-slate-800 text-white border-slate-800" : "bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300"
                                 )}
                               >
                                 Sem sala definida
                               </button>
                               {rooms.map(r => (
                                 <button
                                   key={r.id}
                                   type="button"
                                   onClick={() => setNewAppt({ ...newAppt, room_id: r.id })}
                                   className={cn(
                                     "px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer",
                                     newAppt.room_id === r.id
                                       ? "bg-indigo-50 border-indigo-500 text-indigo-800 shadow-xs"
                                       : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300"
                                   )}
                                 >
                                   <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.color || '#6366f1' }} />
                                   <span>{r.name}</span>
                                 </button>
                               ))}
                             </div>
                           </div>
                         )}
                       </>
                     )}
                  </div>
               )}

                {wizardStep === 2 && (
                  <div className="space-y-8 animate-in slide-in-from-right-4 duration-300 h-full flex flex-col">
                     <div className="space-y-4">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Data da Sessão</label>
                        <input 
                           type="date" 
                           value={newAppt.date}
                           min={new Date().toISOString().split('T')[0]}
                           className="w-full p-5 bg-white border-2 border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 rounded-2xl outline-none font-bold text-slate-700 text-lg transition-all" 
                           onChange={(e) => {
                              setNewAppt({...newAppt, date: e.target.value, time: ''});
                           }}
                        />
                     </div>
                     
                     <div className="space-y-4 flex-1">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center justify-between">
                           <span>Horários Disponíveis</span>
                           <span className="text-indigo-500 bg-indigo-50 px-2 py-0.5 rounded-md">{availableSlots.length} horários livres</span>
                        </label>
                        {availableSlots.length > 0 ? (
                           <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                              {availableSlots.map(slot => (
                                 <button
                                    key={slot}
                                    onClick={() => setNewAppt({...newAppt, time: slot})}
                                    className={cn(
                                       "py-4 rounded-xl font-bold text-sm border-2 transition-all",
                                       newAppt.time === slot ? "bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-200" : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
                                    )}
                                 >
                                    {slot}
                                 </button>
                              ))}
                           </div>
                        ) : (
                           <div className="py-12 flex flex-col items-center justify-center text-center bg-slate-50 rounded-[2rem] border border-slate-100">
                              <CalendarIcon className="w-10 h-10 text-slate-300 mb-4" />
                              <h4 className="font-bold text-slate-700">Agenda Lotada</h4>
                              <p className="text-sm text-slate-500">Este profissional não possui horários livres neste dia.</p>
                           </div>
                        )}
                     </div>
                  </div>
               )}

               {wizardStep === 3 && (
                  <div className="space-y-8 animate-in slide-in-from-right-4 duration-300">
                     <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Identificação do Paciente</label>
                          {!isCreatingPatient && (
                            <button
                              type="button"
                              onClick={() => setIsCreatingPatient(true)}
                              className="text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-2 py-1 rounded-md"
                            >
                              + Novo Cliente
                            </button>
                          )}
                        </div>

                        {isCreatingPatient ? (
                          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between mb-2">
                              <h4 className="text-sm font-bold text-slate-700">Cadastro Rápido</h4>
                              <button type="button" onClick={() => setIsCreatingPatient(false)} className="text-slate-400 hover:text-slate-600">
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <input 
                              type="text" placeholder="Nome Completo *" required
                              className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500"
                              value={newPatientData.name} onChange={e => setNewPatientData({...newPatientData, name: e.target.value})}
                            />
                            <div className="grid grid-cols-2 gap-3">
                              <input 
                                type="tel" placeholder="Telefone / WhatsApp"
                                className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500"
                                value={newPatientData.phone} onChange={e => setNewPatientData({...newPatientData, phone: e.target.value})}
                              />
                              <input 
                                type="email" placeholder="E-mail"
                                className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-indigo-500"
                                value={newPatientData.email} onChange={e => setNewPatientData({...newPatientData, email: e.target.value})}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleCreatePatient}
                              disabled={savingPatient || !newPatientData.name.trim()}
                              className="w-full py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-bold disabled:opacity-50 hover:bg-indigo-700 transition-colors"
                            >
                              {savingPatient ? 'Salvando...' : 'Salvar e Selecionar'}
                            </button>
                          </div>
                        ) : (
                          <div className="relative">
                            <div className="relative">
                              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none" />
                              <input
                                type="text"
                                placeholder="Buscar paciente por nome ou CPF..."
                                value={
                                  newAppt.patient_id && !isPatientDropdownOpen
                                    ? (patients.find(p => p.id === newAppt.patient_id)?.name || patientSearchTerm)
                                    : patientSearchTerm
                                }
                                onFocus={() => setIsPatientDropdownOpen(true)}
                                onChange={(e) => {
                                  setPatientSearchTerm(e.target.value);
                                  setNewAppt({ ...newAppt, patient_id: '' });
                                  setIsPatientDropdownOpen(true);
                                }}
                                className="w-full pl-12 pr-10 py-4 bg-white border-2 border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 rounded-2xl outline-none font-bold text-slate-800 text-base transition-all"
                              />
                              {newAppt.patient_id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewAppt({ ...newAppt, patient_id: '' });
                                    setPatientSearchTerm('');
                                    setIsPatientDropdownOpen(true);
                                  }}
                                  className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-rose-600 rounded-full hover:bg-rose-50 transition-colors"
                                  title="Limpar seleção"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              )}
                            </div>

                            {/* Dropdown com os resultados da pesquisa */}
                            {isPatientDropdownOpen && (
                              <>
                                <div 
                                  className="fixed inset-0 z-10" 
                                  onClick={() => setIsPatientDropdownOpen(false)} 
                                />

                                <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl z-20 max-h-60 overflow-y-auto divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-150">
                                  {(() => {
                                    const searchLower = patientSearchTerm.toLowerCase().trim();
                                    const searchDigits = searchLower.replace(/\D/g, '');

                                    const filtered = patients.filter(p => {
                                      if (!searchLower) return true;
                                      const nameMatch = p.name?.toLowerCase().includes(searchLower);
                                      const cpfRaw = p.cpf ? p.cpf.replace(/\D/g, '') : '';
                                      const cpfMatch = searchDigits.length > 0 && cpfRaw.includes(searchDigits);
                                      return nameMatch || cpfMatch;
                                    });

                                    if (filtered.length === 0) {
                                      return (
                                        <div className="p-5 text-center text-slate-400 text-sm font-medium">
                                          Nenhum paciente encontrado para "{patientSearchTerm}"
                                        </div>
                                      );
                                    }

                                    return filtered.map(p => (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                          setNewAppt({ ...newAppt, patient_id: p.id });
                                          setPatientSearchTerm(p.name);
                                          setIsPatientDropdownOpen(false);
                                        }}
                                        className={cn(
                                          "w-full text-left px-5 py-3.5 hover:bg-indigo-50/70 transition-colors flex items-center justify-between group",
                                          newAppt.patient_id === p.id && "bg-indigo-50/90"
                                        )}
                                      >
                                        <div className="flex items-center gap-3">
                                          <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center font-black text-sm shrink-0">
                                            {p.name?.charAt(0).toUpperCase() || 'P'}
                                          </div>
                                          <div>
                                            <div className="font-bold text-slate-800 group-hover:text-indigo-600 text-sm">
                                              {p.name}
                                            </div>
                                            {p.cpf ? (
                                              <div className="text-xs text-slate-400 font-medium">
                                                CPF: {p.cpf}
                                              </div>
                                            ) : (
                                              <div className="text-xs text-slate-300 italic">
                                                CPF não informado
                                              </div>
                                            )}
                                          </div>
                                        </div>

                                        {newAppt.patient_id === p.id && (
                                          <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0" />
                                        )}
                                      </button>
                                    ));
                                  })()}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                     </div>

                     {/* Pacote Ativo do Paciente */}
                      {newAppt.patient_id && patientPackages.filter(p => p.patient_id === newAppt.patient_id).length > 0 && (
                        <div className="p-6 bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-amber-200 rounded-[2rem] flex flex-col gap-4 animate-in slide-in-from-bottom-4">
                           <div className="flex items-center gap-3 text-amber-700">
                              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center"><User className="w-5 h-5" /></div>
                              <div>
                                 <h4 className="font-bold">Pacote Ativo Encontrado</h4>
                                 <p className="text-xs font-medium opacity-80">Deseja descontar uma sessão deste pacote?</p>
                              </div>
                           </div>
                           <select 
                              className="w-full p-4 bg-white border border-amber-200 focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10 rounded-xl outline-none font-bold text-amber-900 transition-all appearance-none cursor-pointer"
                              onChange={(e) => {
                                 const pkgId = e.target.value;
                                 const pkg = patientPackages.find(p => p.id === pkgId);
                                 const hasItems = pkg?.patient_package_items && pkg.patient_package_items.length > 0;
                                 
                                 let detectedRecurrence = newAppt.recurrence;
                                 const pkgName = (pkg?.services?.name || '').toLowerCase();
                                 if (pkgName.includes('quinzenal')) detectedRecurrence = 'quinzenal';
                                 else if (pkgName.includes('mensal')) detectedRecurrence = 'mensal';
                                 else if (pkgName.includes('semanal')) detectedRecurrence = 'semanal';

                                 const remaining = pkg ? Math.max(1, pkg.total_sessions - pkg.used_sessions) : 4;

                                 setNewAppt({
                                    ...newAppt,
                                    use_package_id: pkgId,
                                    service_id: hasItems ? '' : (pkg?.service_id || ''),
                                    recurrence: detectedRecurrence,
                                    batch_count: remaining
                                 });
                              }}
                              value={newAppt.use_package_id}
                           >
                              <option value="">Não descontar (Cobrança Avulsa via Asaas)</option>
                              {patientPackages.filter(p => p.patient_id === newAppt.patient_id).map(p => (
                                 <option key={p.id} value={p.id}>
                                    Usar: {p.services?.name || 'Pacote Terapêutico'} ({p.total_sessions - p.used_sessions} sessões restantes)
                                 </option>
                              ))}
                           </select>

                           {(() => {
                             const selectedPkg = patientPackages.find(p => p.id === newAppt.use_package_id);
                             if (selectedPkg?.patient_package_items && selectedPkg.patient_package_items.length > 0) {
                               return (
                                 <div className="space-y-2 animate-in slide-in-from-top-2">
                                   <label className="text-[10px] font-black text-amber-800 uppercase tracking-widest ml-1">Serviço do Pacote Multimodal *</label>
                                   <select
                                     className="w-full p-4 bg-white border border-amber-200 focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10 rounded-xl outline-none font-bold text-amber-950 transition-all"
                                     value={newAppt.service_id}
                                     onChange={(e) => setNewAppt({...newAppt, service_id: e.target.value})}
                                     required
                                   >
                                     <option value="">Selecione a modalidade da sessão...</option>
                                     {selectedPkg.patient_package_items.filter((item: any) => item.total_sessions - item.used_sessions > 0).map((item: any) => (
                                       <option key={item.id} value={item.service_id}>
                                         {item.services?.name} ({item.total_sessions - item.used_sessions} restantes)
                                       </option>
                                     ))}
                                   </select>
                                 </div>
                               );
                             }
                             return null;
                           })()}
                        </div>
                      )}

                      {/* Configuração de Agendamento Recorrente (Lote) - Disponível com ou sem pacote */}
                      {newAppt.patient_id && (
                        <div className="p-6 bg-slate-50 border border-slate-200/80 rounded-[2rem] space-y-4">
                           <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                 <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold">
                                    <CalendarIcon className="w-5 h-5" />
                                 </div>
                                 <div>
                                    <h4 className="font-bold text-slate-800 text-sm">Agendamento em Série (Recorrente)</h4>
                                    <p className="text-xs text-slate-500 font-medium">Agendar múltiplas sessões (semanal, quinzenal ou mensal)</p>
                                 </div>
                              </div>
                              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                 <input 
                                    type="checkbox" 
                                    checked={newAppt.batch_schedule}
                                    onChange={(e) => setNewAppt({...newAppt, batch_schedule: e.target.checked})}
                                    className="sr-only peer"
                                 />
                                 <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                              </label>
                           </div>

                           {newAppt.batch_schedule && (
                              <div className="space-y-4 pt-4 border-t border-slate-200/80 animate-in fade-in duration-200">
                                 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                       <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                                          Qtd. de Sessões a Agendar
                                       </label>
                                       <div className="space-y-2">
                                          <input
                                             type="number"
                                             min="1"
                                             max="52"
                                             value={newAppt.batch_count}
                                             onChange={(e) => setNewAppt({...newAppt, batch_count: Math.max(1, parseInt(e.target.value) || 1)})}
                                             className="w-full p-4 bg-white border border-slate-200 rounded-xl font-black text-indigo-600 text-base outline-none focus:border-indigo-500 shadow-sm"
                                             placeholder="Ex: 4, 8, 12..."
                                          />
                                          <div className="flex flex-wrap gap-1.5">
                                             {[4, 6, 8, 10, 12].map(n => (
                                                <button
                                                   key={n}
                                                   type="button"
                                                   onClick={() => setNewAppt({...newAppt, batch_count: n})}
                                                   className={cn(
                                                      "px-2.5 py-1 rounded-lg text-xs font-bold transition-all",
                                                      newAppt.batch_count === n ? "bg-indigo-600 text-white shadow-sm" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                                   )}
                                                >
                                                   {n} sessões
                                                </button>
                                             ))}
                                             {(() => {
                                                const selPkg = patientPackages.find(p => p.id === newAppt.use_package_id);
                                                if (selPkg) {
                                                   const remaining = selPkg.total_sessions - selPkg.used_sessions;
                                                   return (
                                                      <button
                                                         type="button"
                                                         onClick={() => setNewAppt({...newAppt, batch_count: Math.max(1, remaining)})}
                                                         className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-100 text-amber-800 hover:bg-amber-200 transition-all"
                                                      >
                                                         Saldo do Pacote ({remaining})
                                                      </button>
                                                   );
                                                }
                                                return null;
                                             })()}
                                          </div>
                                       </div>
                                    </div>

                                    <div className="space-y-2">
                                       <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                                          Periodicidade / Frequência
                                       </label>
                                       <div className="space-y-2">
                                          <select 
                                             className="w-full p-4 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 text-sm outline-none focus:border-indigo-500 shadow-sm cursor-pointer"
                                             value={newAppt.recurrence}
                                             onChange={(e) => setNewAppt({...newAppt, recurrence: e.target.value})}
                                          >
                                             <option value="semanal">📅 Semanal (de semana em semana / 7 dias)</option>
                                             <option value="quinzenal">🗓️ Quinzenal (a cada 14 dias)</option>
                                             <option value="mensal">📆 Mensal (a cada 30 dias)</option>
                                          </select>
                                          <p className="text-[11px] text-slate-400 font-medium pl-1">
                                             {newAppt.recurrence === 'semanal' && 'Marcadas no mesmo dia e horário toda semana.'}
                                             {newAppt.recurrence === 'quinzenal' && 'Marcadas de 15 em 15 dias no mesmo horário.'}
                                             {newAppt.recurrence === 'mensal' && 'Marcadas uma vez por mês no mesmo horário.'}
                                          </p>
                                       </div>
                                    </div>
                                 </div>
                              </div>
                           )}
                        </div>
                      )}
                  </div>
               )}

               {wizardStep === 4 && newAppt.batch_schedule && (
                   <div className="space-y-6 animate-in slide-in-from-right-4 duration-300 flex-1 flex flex-col">
                      <div className="bg-indigo-50 text-indigo-700 p-4 rounded-2xl border border-indigo-100 flex items-center justify-between gap-3">
                         <div className="flex items-center gap-3">
                            <CalendarIcon className="w-6 h-6 flex-shrink-0" />
                            <div>
                               <h4 className="font-bold text-sm">Revisão das Datas ({newAppt.batch_dates.length} sessões)</h4>
                               <p className="text-xs opacity-80">Você pode ajustar individualmente a data e horário de cada sessão.</p>
                            </div>
                         </div>
                         <button
                            type="button"
                            onClick={handleAddBatchDate}
                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md shadow-indigo-100 shrink-0 cursor-pointer active:scale-95"
                         >
                            <Plus className="w-3.5 h-3.5" /> + Sessão
                         </button>
                      </div>
                      
                      <div className="space-y-3 flex-1 overflow-y-auto pr-2 max-h-[380px]">
                         {newAppt.batch_dates.map((bd, index) => (
                            <div key={index} className="flex items-center gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 hover:border-indigo-200 transition-all shadow-sm">
                               <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-black flex items-center justify-center text-xs flex-shrink-0">
                                  {index + 1}
                               </div>
                               <input 
                                  type="date"
                                  className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500"
                                  value={bd.date}
                                  onChange={(e) => {
                                     const newDates = [...newAppt.batch_dates];
                                     newDates[index].date = e.target.value;
                                     setNewAppt({...newAppt, batch_dates: newDates});
                                  }}
                               />
                               <input 
                                  type="time"
                                  className="w-28 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500"
                                  value={bd.time}
                                  onChange={(e) => {
                                     const newDates = [...newAppt.batch_dates];
                                     newDates[index].time = e.target.value;
                                     setNewAppt({...newAppt, batch_dates: newDates});
                                  }}
                               />
                               {newAppt.batch_dates.length > 1 && (
                                  <button
                                     type="button"
                                     onClick={() => handleRemoveBatchDate(index)}
                                     className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                                     title="Remover esta sessão da lista"
                                  >
                                     <Trash2 className="w-4 h-4" />
                                  </button>
                               )}
                            </div>
                         ))}
                      </div>
                   </div>
                )}

               {wizardStep === 5 && (
                  <div className="py-12 flex flex-col items-center justify-center text-center animate-in zoom-in-95 duration-300">
                     <div className="w-24 h-24 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-6">
                        <CheckCircle2 className="w-12 h-12" />
                     </div>
                     <h3 className="text-2xl font-black text-slate-900 mb-2">Agendamento Confirmado!</h3>
                     <p className="text-slate-500 font-medium">As sessões foram registradas e o paciente será notificado via WhatsApp.</p>
                     
                     <button 
                        onClick={() => {
                           setShowModal(false);
                           setWizardStep(1);
                           fetchData();
                        }}
                        className="mt-8 px-8 py-4 bg-slate-900 text-white rounded-2xl font-bold shadow-lg hover:bg-slate-800 transition-all active:scale-95"
                     >
                        Fechar Janela
                     </button>
                  </div>
               )}
            </div>

            {wizardStep < 5 && (
               <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between mt-auto">
                  <button 
                     onClick={() => {
                        setWizardStep(prev => Math.max(1, prev - 1));
                        setErrorMsg(null);
                     }}
                     className={`px-6 py-3 rounded-xl font-bold text-sm transition-colors ${wizardStep > 1 ? 'text-slate-600 hover:bg-slate-200' : 'text-slate-300 cursor-not-allowed'}`}
                     disabled={wizardStep === 1}
                  >
                     Voltar
                  </button>
                  
                  {newAppt.is_room_rental ? (
                    wizardStep === 1 ? (
                      <button
                        onClick={() => setWizardStep(2)}
                        disabled={!newAppt.room_id || !newAppt.renter_name.trim()}
                        className="px-8 py-4 bg-amber-500 disabled:bg-amber-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-amber-100 transition-all hover:bg-amber-600 active:scale-95 flex items-center gap-2"
                      >
                        Escolher Data e Horário <ChevronRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        onClick={handleAddAppointment}
                        disabled={loading || !newAppt.date || !newAppt.time || !newAppt.room_id || !newAppt.renter_name.trim()}
                        className="px-8 py-4 bg-emerald-500 disabled:bg-emerald-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-emerald-100 transition-all hover:bg-emerald-600 active:scale-95 flex items-center gap-2"
                      >
                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                        Confirmar Locação da Sala
                      </button>
                    )
                  ) : (
                    wizardStep < 3 || (wizardStep === 3 && newAppt.batch_schedule) ? (
                       <button 
                          onClick={() => {
                             if (wizardStep === 3 && newAppt.batch_schedule) {
                                 const pkg = patientPackages.find(p => p.id === newAppt.use_package_id);
                                 const sessionsToSchedule = newAppt.batch_count || (pkg ? Math.max(1, pkg.total_sessions - pkg.used_sessions) : 4);
                                 const dates = [];
                                 let currentDate = new Date(`${newAppt.date}T12:00:00`);
                                 for (let i = 0; i < sessionsToSchedule; i++) {
                                    dates.push({
                                       date: currentDate.toISOString().split('T')[0],
                                       time: newAppt.time
                                    });
                                    if (newAppt.recurrence === 'semanal') {
                                       currentDate.setDate(currentDate.getDate() + 7);
                                    } else if (newAppt.recurrence === 'quinzenal') {
                                       currentDate.setDate(currentDate.getDate() + 14);
                                    } else if (newAppt.recurrence === 'mensal') {
                                       currentDate.setMonth(currentDate.getMonth() + 1);
                                    }
                                 }
                                 setNewAppt(prev => ({...prev, batch_dates: dates}));
                                 setWizardStep(4);
                             } else {
                                 setWizardStep(prev => prev + 1);
                             }
                          }}
                          disabled={(wizardStep === 1 && !newAppt.therapist_id) || (wizardStep === 2 && (!newAppt.date || !newAppt.time)) || (wizardStep === 3 && !newAppt.patient_id)}
                          className="px-8 py-4 bg-indigo-600 disabled:bg-indigo-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-indigo-100 transition-all hover:bg-indigo-700 active:scale-95 flex items-center gap-2"
                       >
                          {wizardStep === 3 && newAppt.batch_schedule ? 'Revisar Datas Lote' : 'Avançar'} <ChevronRight className="w-4 h-4" />
                       </button>
                    ) : (
                       <button 
                          onClick={newAppt.batch_schedule ? handleAddBatchAppointments : handleAddAppointment}
                          disabled={loading || !newAppt.patient_id}
                          className="px-8 py-4 bg-emerald-500 disabled:bg-emerald-300 disabled:cursor-not-allowed text-white rounded-2xl font-bold shadow-xl shadow-emerald-100 transition-all hover:bg-emerald-600 active:scale-95 flex items-center gap-2"
                       >
                          {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                          {newAppt.batch_schedule ? 'Confirmar Lote de Agendamentos' : 'Confirmar Agendamento'}
                       </button>
                    )
                  )}
               </div>
            )}
          </div>
        </div>
      )}

      {/* Daily Appointments Modal */}
      {selectedDateAppointments && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-6 animate-in fade-in duration-300">
           <div className="bg-white rounded-[3rem] w-full max-w-2xl shadow-2xl border border-slate-100 overflow-hidden">
              <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                 <div className="flex items-center gap-4">
                    <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-lg"><CalendarIcon className="w-6 h-6" /></div>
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
                         <div className="flex flex-wrap items-center gap-2">
                           <h4 className="font-bold text-slate-900 text-lg">{app.patient_name}</h4>
                           {app.room_name && (
                             <span
                               className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-white border"
                               style={{ borderColor: (app.room_color || '#6366f1') + '66', color: app.room_color || '#4f46e5' }}
                             >
                               <DoorOpen className="w-3 h-3" /> {app.room_name}
                             </span>
                           )}
                           <span className={cn(
                             "px-2 py-0.5 rounded-full text-[10px] font-black",
                             app.is_room_rental ? "bg-amber-100 text-amber-800" : "bg-indigo-100 text-indigo-700"
                           )}>
                             {getSessionLabel(app) || 'Sessão'}
                           </span>
                         </div>
                         <p className="text-sm text-slate-500 font-medium">
                           {app.is_room_rental ? 'Locação para Terceiro' : `Com ${app.therapist_name}`}
                         </p>
                       </div>
                     </div>
                     <div className="flex items-center gap-4">
                        <span className={cn(
                          "px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5",
                          app.type === 'Online' ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-600"
                        )}>
                          {app.type === 'Online' ? <Video className="w-3.5 h-3.5" /> : <MapPin className="w-3.5 h-3.5" />}
                          {app.type}
                        </span>
                        
                        <div className="flex gap-1">
                          <button 
                            onClick={() => {
                               setSelectedDateAppointments(null);
                               handleOpenRescheduleModal(app);
                            }}
                            title="Reagendar Sessão"
                            className="p-2 hover:bg-slate-100 hover:text-indigo-600 rounded-xl transition-colors text-slate-300"
                          >
                            <CalendarIcon className="w-5 h-5" />
                          </button>
                          <button 
                            onClick={() => {
                               handleCancelAppointment(app);
                            }}
                            title="Desmarcar / Remover Sessão"
                            className="p-2 hover:bg-slate-100 hover:text-rose-600 rounded-xl transition-colors text-slate-300"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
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
                       <CalendarIcon className="w-6 h-6" />
                    </div>
                    <div>
                       <h3 className="text-2xl font-black text-slate-900 tracking-tight">Reagendar Consulta</h3>
                       <p className="text-sm text-slate-400 font-medium">Reagendando sessão de {reschedulingAppt.patient_name}</p>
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
                           onClick={() => setRescheduleData({...rescheduleData, type: 'Presencial'} as any)}
                           className={cn(
                             "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                             (rescheduleData as any).type === 'Presencial' ? "bg-indigo-50 border-indigo-500 text-indigo-700 shadow-sm" : "bg-white border-slate-200 text-slate-400 hover:border-slate-300"
                           )}
                         >
                           <MapPin className="w-5 h-5" /> Presencial
                         </button>
                         <button 
                           type="button"
                           onClick={() => setRescheduleData({...rescheduleData, type: 'Online'} as any)}
                           className={cn(
                             "py-4 rounded-2xl font-bold flex items-center justify-center gap-2 border-2 transition-all",
                             (rescheduleData as any).type === 'Online' ? "bg-blue-50 border-blue-500 text-blue-700 shadow-sm" : "bg-white border-slate-200 text-slate-400 hover:border-slate-300"
                           )}
                         >
                           <Video className="w-5 h-5" /> Online
                         </button>
                     </div>
                  </div>

                  {!reschedulingAppt.is_room_rental && (
                    <>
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
                                    : "bg-white border-slate-200 text-slate-400 hover:border-slate-300"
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
                    </>
                  )}

                  {rooms.length > 0 && (rescheduleData as any).type !== 'Online' && (
                    <div className="space-y-2">
                       <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Sala de Atendimento (Tag da Sala)</label>
                       <div className="flex flex-wrap gap-2">
                         <button
                           type="button"
                           onClick={() => setRescheduleData({ ...rescheduleData, room_id: '' } as any)}
                           className={cn(
                             "px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer",
                             !(rescheduleData as any).room_id ? "bg-slate-800 text-white border-slate-800" : "bg-slate-50 text-slate-500 border-slate-200"
                           )}
                         >
                           Sem sala
                         </button>
                         {rooms.map(r => (
                           <button
                             key={r.id}
                             type="button"
                             onClick={() => setRescheduleData({ ...rescheduleData, room_id: r.id } as any)}
                             className={cn(
                               "px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 cursor-pointer",
                               (rescheduleData as any).room_id === r.id ? "bg-indigo-50 border-indigo-500 text-indigo-800" : "bg-white border-slate-200 text-slate-600"
                             )}
                           >
                             <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: r.color || '#6366f1' }} />
                             {r.name}
                           </button>
                         ))}
                       </div>
                    </div>
                  )}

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
                          <CalendarIcon className="w-10 h-10 text-slate-300 mb-4" />
                          <h4 className="font-bold text-slate-700">Sem horários livres</h4>
                          <p className="text-sm text-slate-500">Este terapeuta não possui horários livres neste dia.</p>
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
                     <h3 className="text-xl font-black text-slate-900 tracking-tight">Desmarcar ou Remover Consulta</h3>
                     <p className="text-xs text-slate-400 font-medium">Escolha a ação desejada para esta consulta</p>
                 </div>
              </div>
              
              <p className="text-sm text-slate-600 font-medium leading-relaxed">
                 Deseja alterar a consulta de <strong className="text-slate-900 font-bold">{cancelConfirmationAppt.patient_name}</strong>?
              </p>

              <div className="flex flex-col gap-3 pt-2">
                 <button 
                    onClick={executeCancelAppointment}
                    className="w-full py-3.5 bg-amber-500 text-white rounded-xl font-bold text-sm shadow-md hover:bg-amber-600 transition-all active:scale-95 flex items-center justify-center gap-2"
                 >
                    <Clock className="w-4 h-4" />
                    Desmarcar (Marcar como Cancelada)
                 </button>
                 <button 
                    onClick={executeDeleteAppointment}
                    className="w-full py-3.5 bg-rose-600 text-white rounded-xl font-bold text-sm shadow-md hover:bg-rose-700 transition-all active:scale-95 flex items-center justify-center gap-2"
                 >
                    <Trash2 className="w-4 h-4" />
                    Excluir Permanentemente
                 </button>
                 <button 
                    onClick={() => setCancelConfirmationAppt(null)}
                    className="w-full py-2.5 rounded-xl font-bold text-sm text-slate-500 hover:bg-slate-100 transition-colors"
                 >
                    Voltar / Cancelar
                 </button>
              </div>
           </div>
        </div>
      )}

      {/* Modal de Anotações da Secretaria / Recepção */}
      <PatientNotesModal
        patient={notesPatient}
        isOpen={!!notesPatient}
        onClose={() => setNotesPatient(null)}
        onNoteAdded={() => fetchData(false)}
      />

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
