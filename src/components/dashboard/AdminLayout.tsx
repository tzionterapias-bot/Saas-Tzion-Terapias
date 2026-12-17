import React, { useState, useEffect } from 'react';
import { supabase } from '@/src/lib/supabase';
import { 
  LayoutDashboard, Users, Calendar, Banknote, MessageSquare, 
  BookOpen, Settings, LogOut, Heart, Headset, Menu, X, Bell, Search, User, Award,
  Sun, Moon, Shield, Megaphone, PieChart, Globe, Monitor, UserCog, Briefcase, Package,
  Lock, Phone, Save, Loader2, Trophy, CreditCard, Brain, Bot, ArrowRight
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/src/lib/utils';
import { useAuth } from '@/src/contexts/AuthContext';
import MobilePatientList from './MobilePatientList';
import MobileDashboard from './MobileDashboard';
const menuCategories = [
  {
    title: 'Visão Geral',
    items: [
      { icon: LayoutDashboard, label: 'Dashboard', path: '/admin', roles: ['admin', 'terapeuta', 'atendimento', 'financeiro'] },
      { icon: PieChart, label: 'Relatórios', path: '/admin/relatorios', roles: ['admin', 'financeiro'] },
    ]
  },
  {
    title: 'Atendimento',
    items: [
      { icon: Calendar, label: 'Agendamentos', path: '/admin/agenda', roles: ['admin', 'terapeuta', 'atendimento'] },
      { icon: Users, label: 'Pacientes', path: '/admin/pacientes', roles: ['admin', 'atendimento', 'terapeuta'] },
      { icon: BookOpen, label: 'Registros de Sessão', path: '/admin/sessoes', roles: ['admin', 'terapeuta'] },
      { icon: Award, label: 'Portal do Terapeuta', path: '/admin/portal-terapeuta', roles: ['admin', 'terapeuta'] },
    ]
  },
  {
    title: 'Gestão & Vendas',
    items: [
      { icon: Banknote, label: 'Financeiro', path: '/admin/financeiro', roles: ['admin', 'financeiro', 'atendimento'] },
      { icon: Trophy, label: 'Gamificação & Metas', path: '/admin/gamificacao', roles: ['admin', 'financeiro', 'terapeuta'] },
      { icon: Briefcase, label: 'Venda Rápida', path: '/admin/vendas', roles: ['admin', 'financeiro', 'atendimento'] },
      { icon: Package, label: 'Insumos & Estoque', path: '/admin/insumos', roles: ['admin', 'atendimento', 'financeiro'] },
      { icon: CreditCard, label: 'Serviços & Preços', path: '/admin/servicos', roles: ['admin', 'financeiro'], emails: ['formacaoterapia@gmail.com'] },
      { icon: Headset, label: 'Central de Atendimento', path: '/admin/atendimento', roles: ['admin', 'atendimento'] },
      { icon: MessageSquare, label: 'CRM & Marketing', path: '/admin/crm', roles: ['admin', 'atendimento'] },
      { icon: Megaphone, label: 'Campanhas', path: '/admin/campanhas', roles: ['admin', 'atendimento'] },
      { icon: Brain, label: 'Base de Conhecimento (IA)', path: '/admin/base-conhecimento', roles: ['admin', 'atendimento'] },
    ]
  },
  {
    title: 'Sistema',
    items: [
      { icon: Settings, label: 'Configurações', path: '/admin/config', roles: ['admin'] },
      { icon: Globe, label: 'Editor do Site', path: '/admin/editor-site', roles: ['admin'] },
      { icon: UserCog, label: 'Terapeutas', path: '/admin/terapeutas', roles: ['admin'] },
      { icon: Shield, label: 'Gestão de Usuários', path: '/admin/usuarios', roles: ['admin'] },
    ]
  }
];

import InternalChat from './InternalChat';
import { useActiveSession } from '@/src/contexts/ActiveSessionContext';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout, updateUserProfile } = useAuth();
  const { activeSession, setShowBlockModal } = useActiveSession();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [whiteLabel, setWhiteLabel] = useState<any>(() => {
    try {
      const cached = localStorage.getItem('white_label');
      if (cached) {
        const parsed = JSON.parse(cached);
        // Aplica as cores de marca nas variáveis CSS imediatamente para evitar flash de cor
        const root = document.documentElement;
        if (parsed.primaryColor) {
          root.style.setProperty('--color-indigo-600', parsed.primaryColor);
          root.style.setProperty('--color-indigo-700', `color-mix(in srgb, ${parsed.primaryColor} 85%, black)`);
          root.style.setProperty('--color-indigo-500', parsed.primaryColor);
        }
        if (parsed.secondaryColor) {
          root.style.setProperty('--color-indigo-50', parsed.secondaryColor);
          root.style.setProperty('--color-indigo-100', `color-mix(in srgb, ${parsed.secondaryColor} 70%, white)`);
        } else if (parsed.primaryColor) {
          root.style.setProperty('--color-indigo-50', `color-mix(in srgb, ${parsed.primaryColor} 10%, white)`);
          root.style.setProperty('--color-indigo-100', `color-mix(in srgb, ${parsed.primaryColor} 20%, white)`);
        }
        return parsed;
      }
    } catch (e) {
      console.error("Erro ao ler cache de white label:", e);
    }
    return null;
  });

  useEffect(() => {
    async function loadWhiteLabel() {
      const { data } = await supabase.from('settings').select('value').eq('key', 'white_label').maybeSingle();
      if (data && data.value) {
        const valueStr = JSON.stringify(data.value);
        const cachedStr = localStorage.getItem('white_label');
        
        if (valueStr !== cachedStr) {
          localStorage.setItem('white_label', valueStr);
          setWhiteLabel(data.value);
          
          const root = document.documentElement;
          if (data.value.primaryColor) {
            root.style.setProperty('--color-indigo-600', data.value.primaryColor);
            root.style.setProperty('--color-indigo-700', `color-mix(in srgb, ${data.value.primaryColor} 85%, black)`);
            root.style.setProperty('--color-indigo-500', data.value.primaryColor);
          }
          if (data.value.secondaryColor) {
            root.style.setProperty('--color-indigo-50', data.value.secondaryColor);
            root.style.setProperty('--color-indigo-100', `color-mix(in srgb, ${data.value.secondaryColor} 70%, white)`);
          } else if (data.value.primaryColor) {
            root.style.setProperty('--color-indigo-50', `color-mix(in srgb, ${data.value.primaryColor} 10%, white)`);
            root.style.setProperty('--color-indigo-100', `color-mix(in srgb, ${data.value.primaryColor} 20%, white)`);
          }
        }
      }
    }
    loadWhiteLabel();
  }, []);

  // Theme State
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };
  
  // Header States
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [pendingTherapistsCount, setPendingTherapistsCount] = useState(0);
  
  // AI Status State (WhatsApp Bot)
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const [aiInstanceName, setAiInstanceName] = useState<string>('tzion');
  const [isTogglingAi, setIsTogglingAi] = useState(false);
  const [aiToast, setAiToast] = useState<{ message: string; active: boolean } | null>(null);

  useEffect(() => {
    const fetchAiStatus = async () => {
      try {
        // Busca especificamente pela instância oficial da clínica ('tzion')
        const { data } = await supabase
          .from('whatsapp_instances')
          .select('instance_name, ai_enabled')
          .eq('instance_name', 'tzion')
          .maybeSingle();

        if (data) {
          setAiEnabled(data.ai_enabled ?? false);
          setAiInstanceName(data.instance_name);
        } else {
          // Fallback para primeira instância caso o nome seja diferente
          const { data: fallback } = await supabase
            .from('whatsapp_instances')
            .select('instance_name, ai_enabled')
            .order('instance_name', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (fallback) {
            setAiEnabled(fallback.ai_enabled ?? false);
            setAiInstanceName(fallback.instance_name);
          } else {
            setAiEnabled(false);
          }
        }
      } catch (err) {
        console.error('Erro ao buscar status da IA:', err);
      }
    };

    fetchAiStatus();

    const channel = supabase
      .channel('header_whatsapp_ai_status')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_instances' }, (payload: any) => {
        if (payload.new && (payload.new.instance_name === 'tzion' || payload.new.instance_name === aiInstanceName)) {
          setAiEnabled(payload.new.ai_enabled ?? false);
        }
      })
      .subscribe();

    const handleLocalSync = (e: any) => {
      if (e.detail && typeof e.detail.aiEnabled !== 'undefined') {
        setAiEnabled(e.detail.aiEnabled);
      }
    };
    window.addEventListener('whatsapp-ai-toggled', handleLocalSync);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('whatsapp-ai-toggled', handleLocalSync);
    };
  }, [aiInstanceName]);

  const handleToggleGlobalAI = async () => {
    if (isTogglingAi) return;
    const targetInstance = aiInstanceName || 'tzion';
    try {
      setIsTogglingAi(true);
      const newVal = !aiEnabled;
      const { error } = await supabase
        .from('whatsapp_instances')
        .upsert({
          instance_name: targetInstance,
          ai_enabled: newVal
        }, { onConflict: 'instance_name' });

      if (error) throw error;
      setAiEnabled(newVal);
      window.dispatchEvent(new CustomEvent('whatsapp-ai-toggled', { detail: { instanceName: targetInstance, aiEnabled: newVal } }));
      setAiToast({ 
        message: newVal ? 'IA Ativada! Ela responderá aos clientes automaticamente.' : 'IA Pausada! As mensagens ficarão aguardando a secretária.', 
        active: newVal 
      });
      setTimeout(() => setAiToast(null), 4000);
    } catch (err: any) {
      console.error('Erro ao alternar IA:', err);
      setAiToast({ message: 'Erro ao alternar status da IA.', active: false });
      setTimeout(() => setAiToast(null), 4000);
    } finally {
      setIsTogglingAi(false);
    }
  };
  
  // Fechar dropdowns ao clicar fora seria ideal, mas usaremos onBlur ou toggle simples por enquanto
  const toggleNotifications = () => {
      setIsNotificationsOpen(!isNotificationsOpen);
      setIsProfileOpen(false);
  };

  const toggleProfile = () => {
      setIsProfileOpen(!isProfileOpen);
      setIsNotificationsOpen(false);
  };

  const loadDynamicNotifications = async () => {
    try {
      const list: any[] = [];
      
      // 1. Buscar aniversariantes de hoje (BRT)
      const todayBRT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
      const [, currentMonth, currentDay] = todayBRT.split('-').map(Number);

      const { data: patients } = await supabase
        .from('patients')
        .select('id, name, birth_date')
        .eq('status', 'Ativo')
        .not('birth_date', 'is', null);

      if (patients) {
        patients.forEach(p => {
          if (!p.birth_date) return;
          const [, m, d] = p.birth_date.split('-').map(Number);
          if (m === currentMonth && d === currentDay) {
            list.push({
              id: `bday-${p.id}`,
              title: '🎈 Aniversário Hoje!',
              description: `Hoje é aniversário de ${p.name}. Parabéns enviado!`
            });
          }
        });
      }

      // 2. Buscar agendamentos de hoje para lembrete de sessão (com data, hora e local/sala)
      const { data: todayAppts } = await supabase
        .from('appointments')
        .select('id, start_time, type, is_room_rental, renter_name, patients(name), rooms(name)')
        .gte('start_time', `${todayBRT}T00:00:00`)
        .lte('start_time', `${todayBRT}T23:59:59`)
        .neq('status', 'cancelled')
        .order('start_time', { ascending: true });
      
      const sessionsCount = todayAppts?.length || 0;
      if (sessionsCount > 0 && todayAppts) {
        const previewLines = todayAppts.slice(0, 3).map((a: any) => {
          const dStr = new Date(a.start_time).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
          const tStr = new Date(a.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
          const who = a.is_room_rental ? `Locação (${a.renter_name || 'Terceiro'})` : (a.patients?.name || 'Paciente');
          const loc = a.type === 'Online' ? 'Online' : (a.rooms?.name ? `Presencial • ${a.rooms.name}` : 'Presencial');
          return `${who} — ${dStr} às ${tStr} (${loc})`;
        });
        const extra = sessionsCount > 3 ? ` +${sessionsCount - 3} outra(s)` : '';
        list.push({
          id: `sessions-today-${sessionsCount}`,
          title: `Lembrete de Sessão (${sessionsCount} hoje)`,
          description: `${previewLines.join(' | ')}${extra}`
        });
      }

      // 3. Buscar leads pendentes
      const { count: pendingLeadsCount } = await supabase
        .from('leads')
        .select('*', { count: 'exact', head: true })
        .neq('status', 'converted');

      if (pendingLeadsCount && pendingLeadsCount > 0) {
        list.push({
          id: `pending-leads-${pendingLeadsCount}`,
          title: 'CRM & Leads',
          description: `Existem ${pendingLeadsCount} leads aguardando contato no funil.`
        });
      }

      // 4. Buscar terapeutas pendentes
      const { count: pendingTherapists } = await supabase
        .from('profiles')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'terapeuta')
        .eq('status', 'pending');

      setPendingTherapistsCount(pendingTherapists || 0);

      if (pendingTherapists && pendingTherapists > 0) {
        list.push({
          id: `pending-therapists-${pendingTherapists}`,
          title: '⚠️ Terapeutas Pendentes',
          description: `Existe(m) ${pendingTherapists} cadastro(s) de terapeuta(s) aguardando aprovação.`
        });
      }

      // Filtrar notificações limpas salvas no localStorage
      let cleared: string[] = [];
      try {
        cleared = JSON.parse(localStorage.getItem('cleared_notifications') || '[]');
      } catch (e) {}
      
      const filteredList = list.filter(n => !cleared.includes(n.id));
      setNotifications(filteredList);
    } catch (err) {
      console.error('Erro ao carregar notificações:', err);
    }
  };

  const handleClearNotifications = () => {
    try {
      const cleared = JSON.parse(localStorage.getItem('cleared_notifications') || '[]');
      const currentIds = notifications.map(n => n.id);
      const newCleared = Array.from(new Set([...cleared, ...currentIds]));
      localStorage.setItem('cleared_notifications', JSON.stringify(newCleared));
    } catch (e) {
      console.error('Error saving cleared notifications:', e);
    }
    setNotifications([]);
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
    } else {
      loadDynamicNotifications();
    }

    const handleNewChatMessage = (e: Event) => {
      const { title, description } = (e as CustomEvent).detail;
      setNotifications(prev => [
        {
          id: `chat-${Date.now()}`,
          title: title || '💬 Nova Mensagem Interna',
          description: description || 'Você recebeu uma nova mensagem no chat da equipe.'
        },
        ...prev
      ]);
    };

    window.addEventListener('new-chat-message', handleNewChatMessage);
    return () => window.removeEventListener('new-chat-message', handleNewChatMessage);
  }, [user, navigate]);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: '', phone: '', password: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileToast, setProfileToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const handleOpenProfileModal = async () => {
    setIsProfileOpen(false);
    setShowProfileModal(true);
    setProfileToast(null);
    if (!user) return;

    let foundName = user.name && user.name !== 'Administrador' && user.name !== 'Administrador Tzion' ? user.name : '';
    let foundPhone = (user as any).phone || '';

    try {
      // 1. Tentar buscar em public.profiles por ID ou email
      const { data: profData } = await supabase
        .from('profiles')
        .select('name, phone')
        .or(`id.eq.${user.id},email.eq.${user.email}`)
        .maybeSingle();

      if (profData) {
        if (profData.name && profData.name !== 'Administrador' && profData.name !== 'Administrador Tzion') {
          foundName = profData.name;
        }
        if (profData.phone) {
          foundPhone = profData.phone;
        }
      }

      // 2. Se for terapeuta ou membro da equipe, tentar em public.therapists
      const { data: therData } = await supabase
        .from('therapists')
        .select('name, phone')
        .or(`user_id.eq.${user.id},email.eq.${user.email}`)
        .maybeSingle();

      if (therData) {
        if (therData.name && therData.name !== 'Administrador' && therData.name !== 'Administrador Tzion') {
          foundName = therData.name;
        }
        if (therData.phone) {
          foundPhone = therData.phone;
        }
      }

      // 3. Tentar pegar das metadatas do Supabase Auth
      const { data: authUserData } = await supabase.auth.getUser();
      if (authUserData?.user?.user_metadata) {
        const meta = authUserData.user.user_metadata;
        if (!foundName && (meta.full_name || meta.name)) {
          foundName = meta.full_name || meta.name;
        }
        if (!foundPhone && meta.phone) {
          foundPhone = meta.phone;
        }
      }
    } catch (err) {
      console.error('Erro ao carregar dados do perfil:', err);
    }

    setProfileForm({
      name: foundName || user.name || '',
      phone: foundPhone,
      password: ''
    });
  };

  const handleSaveUserProfile = async () => {
    if (!user) return;
    setSavingProfile(true);
    setProfileToast(null);
    try {
      // 1. Atualizar em public.profiles
      const { error: profileErr } = await supabase
        .from('profiles')
        .upsert({
          id: user.id,
          name: profileForm.name,
          email: user.email,
          phone: profileForm.phone,
          role: user.role
        });

      if (profileErr) {
        setProfileToast({ message: 'Erro ao atualizar perfil: ' + profileErr.message, type: 'error' });
        setSavingProfile(false);
        return;
      }

      // 2. Se for terapeuta, atualizar em public.therapists tambem
      await supabase
        .from('therapists')
        .update({ name: profileForm.name, phone: profileForm.phone })
        .or(`user_id.eq.${user.id},email.eq.${user.email}`);

      // 3. Atualizar metadata no Supabase Auth e senha se informada
      const updateData: any = { data: { name: profileForm.name, phone: profileForm.phone } };
      if (profileForm.password) {
        if (profileForm.password.length < 6) {
          setProfileToast({ message: 'A senha deve ter pelo menos 6 caracteres.', type: 'error' });
          setSavingProfile(false);
          return;
        }
        updateData.password = profileForm.password;
      }

      const { error: authErr } = await supabase.auth.updateUser(updateData);
      if (authErr) {
        console.warn('Erro ao atualizar dados do auth user:', authErr);
      }

      // 4. Atualizar o estado do React
      if (updateUserProfile && profileForm.name) {
        updateUserProfile({ name: profileForm.name });
      }

      setProfileToast({ message: '✅ Perfil atualizado com sucesso!', type: 'success' });
      setTimeout(() => {
        setShowProfileModal(false);
      }, 1500);
    } catch (err: any) {
      console.error('Erro ao salvar perfil:', err);
      setProfileToast({ message: 'Erro ao salvar perfil.', type: 'error' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogout = () => {
    if (activeSession) {
      setShowBlockModal(true);
      return;
    }
    logout();
    navigate('/login');
  };

  const allItems = menuCategories.flatMap(c => c.items);

  return (
    <div className="flex h-screen overflow-hidden bg-[#F8FAFC]">
      {/* Mobile Backdrop */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={cn(
        "fixed inset-y-0 left-0 z-50 w-72 lg:w-64 xl:w-72 shrink-0 overflow-hidden bg-white border-r border-slate-200 transition-transform duration-300 lg:translate-x-0 lg:static lg:block",
        isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
      )}>
        <div className="flex flex-col h-full">
          <div className="p-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center justify-center w-full">
                <img src="/logo.png" alt="Tzion Terapias" className="max-h-12 max-w-full object-contain" />
              </div>
              <button 
                className="lg:hidden p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-50 rounded-xl"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <nav className="flex-1 px-4 py-4 space-y-6 overflow-y-auto custom-scrollbar">
            {menuCategories.map((category, catIdx) => {
              const visibleItems = category.items.filter((item: any) => {
                const hasRole = !item.roles || item.roles.includes(user?.role || '');
                const hasEmail = item.emails && user?.email && item.emails.includes(user.email);
                return hasRole || hasEmail;
              });

              if (visibleItems.length === 0) return null;

              return (
                <div key={catIdx} className="space-y-1">
                  <h3 className="px-4 text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">{category.title}</h3>
                  {visibleItems.map((item) => {
                    const isActive = location.pathname === item.path;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className={cn(
                          "flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold transition-all group",
                          isActive 
                            ? "bg-indigo-600 text-white shadow-lg shadow-indigo-100" 
                            : "text-slate-500 hover:bg-slate-50 hover:text-indigo-600"
                        )}
                      >
                        <item.icon className={cn("w-5 h-5", isActive ? "text-white" : "text-slate-400 group-hover:text-indigo-600")} />
                        <span className="flex-1">{item.label}</span>
                        {item.path === '/admin/usuarios' && pendingTherapistsCount > 0 && (
                          <span className={cn(
                            "px-2 py-0.5 text-[10px] font-black rounded-full shrink-0 animate-pulse",
                            isActive ? "bg-white text-indigo-600" : "bg-rose-500 text-white"
                          )}>
                            {pendingTherapistsCount}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>

          {/* Footer User Profile */}
          <div className="p-4 border-t border-slate-100">
            <div className="bg-slate-50 p-4 rounded-3xl flex items-center gap-3 border border-slate-100 mb-2">
              <div className="w-10 h-10 rounded-2xl bg-white border border-slate-200 flex items-center justify-center font-bold text-indigo-600 shadow-sm">
                {user?.name.charAt(0) || 'U'}
              </div>
              <div className="flex-1 overflow-hidden">
                <p className="text-sm font-bold text-slate-900 truncate">{user?.name || 'Usuário'}</p>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter">{user?.role || 'Visitante'}</p>
              </div>
            </div>
            <button onClick={handleLogout} className="flex items-center gap-3 px-4 py-3 w-full text-sm font-bold text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-2xl transition-all group">
              <LogOut className="w-5 h-5 text-slate-400 group-hover:text-rose-600" />
              Sair do Sistema
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Header */}
        <header className="h-14 lg:h-20 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button 
              className="lg:hidden p-2 bg-slate-50 rounded-xl text-slate-600"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <Menu className="w-6 h-6" />
            </button>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {allItems.find(i => i.path === location.pathname)?.label || 'Bem-vindo'}
            </h1>
          </div>

          <div className="flex items-center gap-4 md:gap-6">
            
            {/* Search - Desktop Only */}
            <div className="hidden md:flex items-center relative">
              <div className="static flex items-center relative group w-auto bg-transparent shadow-none p-0 border-none z-50">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-indigo-600 transition-colors z-10" />
                <input 
                  placeholder="Pesquisar pacientes..."
                  className="w-full pl-11 pr-4 py-2.5 bg-slate-50 border border-transparent rounded-2xl outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-sm w-64 font-medium"
                />
              </div>
            </div>

            {/* Botão de Controle Manual da IA no WhatsApp */}
            {aiEnabled !== null && (
              <button
                onClick={handleToggleGlobalAI}
                disabled={isTogglingAi}
                className={cn(
                  "flex items-center gap-2 px-3 sm:px-4 py-2 rounded-2xl text-xs font-bold transition-all shadow-sm active:scale-95 border cursor-pointer",
                  aiEnabled
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 shadow-emerald-100"
                    : "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 shadow-amber-100"
                )}
                title={
                  aiEnabled
                    ? "A IA está ATIVADA e respondendo aos clientes. Clique para pausar e atender manualmente."
                    : "A IA está PAUSADA (Atendimento Humano da Secretária). Clique para ativar a IA."
                }
              >
                {isTogglingAi ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span className={cn(
                    "w-2.5 h-2.5 rounded-full shrink-0",
                    aiEnabled ? "bg-emerald-500 animate-pulse shadow-sm shadow-emerald-400" : "bg-amber-500"
                  )} />
                )}
                <Bot className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {aiEnabled ? "IA Ativa" : "IA Pausada"}
                </span>
              </button>
            )}

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="p-2.5 bg-slate-50 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all flex items-center justify-center"
              title={theme === 'dark' ? 'Mudar para Modo Claro' : 'Mudar para Modo Escuro'}
            >
              {theme === 'dark' ? (
                <Sun className="w-6 h-6 text-amber-500 fill-amber-500/20" />
              ) : (
                <Moon className="w-6 h-6 text-slate-400 hover:text-indigo-600" />
              )}
            </button>

            {/* Notifications */}
            <div className="relative">
                <button 
                    onClick={toggleNotifications}
                    className={cn(
                        "relative p-2.5 rounded-xl transition-all",
                        isNotificationsOpen ? "bg-indigo-50 text-indigo-600" : "bg-slate-50 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                    )}
                >
                    <Bell className="w-6 h-6" />
                    {notifications.length > 0 && (
                      <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 bg-rose-500 border-2 border-white rounded-full animate-pulse" />
                    )}
                </button>
                
                {isNotificationsOpen && (
                    <div className="absolute right-0 top-14 w-80 bg-white rounded-[2rem] shadow-2xl border border-slate-100 p-6 z-50 animate-in fade-in slide-in-from-top-4 duration-200">
                        <div className="flex items-center justify-between mb-4">
                            <h4 className="font-black text-slate-900 flex items-center gap-2">
                                <Bell className="w-5 h-5 text-indigo-600" /> Notificações
                            </h4>
                            {notifications.length > 0 && (
                                <button 
                                    onClick={handleClearNotifications}
                                    className="text-xs font-bold text-slate-400 hover:text-indigo-600 transition-colors"
                                >
                                    Limpar
                                </button>
                            )}
                        </div>
                        <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                            {notifications.length === 0 ? (
                                <p className="text-sm text-slate-400 font-medium text-center py-4">Nenhuma notificação no momento.</p>
                            ) : (
                                notifications.map(notif => (
                                    <div key={notif.id} className="p-4 bg-slate-50 rounded-2xl">
                                        <p className="text-sm font-bold text-slate-700">{notif.title}</p>
                                        <p className="text-xs text-slate-500 mt-1">{notif.description}</p>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>

            <div className="hidden sm:block w-px h-8 bg-slate-200" />

            {/* Profile Dropdown */}
            <div className="relative">
                <div 
                    onClick={toggleProfile}
                    className="flex items-center gap-3 cursor-pointer group"
                >
                    <div className="text-right hidden sm:block">
                        <p className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">{user?.name || 'Clínica Tzion'}</p>
                        <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest flex items-center justify-end gap-1">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" /> Online
                        </p>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-bold group-hover:bg-indigo-600 group-hover:text-white transition-all shadow-sm">
                        {user?.name?.charAt(0) || <User className="w-6 h-6" />}
                    </div>
                </div>

                {isProfileOpen && (
                    <div className="absolute right-0 top-14 w-56 bg-white rounded-[1.5rem] shadow-2xl border border-slate-100 p-2 z-50 animate-in fade-in slide-in-from-top-4 duration-200">
                        <div className="p-4 border-b border-slate-100 mb-2 sm:hidden">
                            <p className="font-bold text-slate-900">{user?.name}</p>
                            <p className="text-xs text-slate-500">{user?.role}</p>
                        </div>
                        <button 
                            onClick={handleOpenProfileModal}
                            className="w-full text-left px-4 py-3 text-sm font-bold text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                        >
                            <User className="w-4 h-4" /> Meu Perfil
                        </button>
                        <button 
                            onClick={() => {
                              setIsProfileOpen(false);
                              navigate('/admin/config');
                            }}
                            className="w-full text-left px-4 py-3 text-sm font-bold text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                        >
                            <Settings className="w-4 h-4" /> Configurações
                        </button>
                        <div className="h-px bg-slate-100 my-2" />
                        <button 
                            onClick={() => {
                              setIsProfileOpen(false);
                              handleLogout();
                            }}
                            className="w-full text-left px-4 py-3 text-sm font-bold text-rose-600 hover:bg-rose-50 rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
                        >
                            <LogOut className="w-4 h-4" /> Sair do Sistema
                        </button>
                    </div>
                )}
            </div>
          </div>
        </header>

        {/* Active Session Notification Bar */}
        {activeSession && location.pathname !== '/admin/sessoes' && (
          <div className="bg-gradient-to-r from-indigo-600 via-indigo-700 to-indigo-800 text-white px-4 lg:px-8 py-2.5 flex items-center justify-between text-xs sm:text-sm font-semibold shadow-inner shrink-0 animate-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5 truncate mr-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping shrink-0" />
              <span className="truncate">
                Atendimento em Andamento: <strong className="font-black text-white">{activeSession.patient}</strong> <span className="opacity-80 hidden sm:inline">({activeSession.therapy})</span>
              </span>
            </div>
            <Link
              to="/admin/sessoes"
              className="px-3.5 py-1.5 bg-white text-indigo-700 hover:bg-indigo-50 rounded-xl font-black text-xs transition-all shadow-sm flex items-center gap-1.5 shrink-0 hover:scale-105 active:scale-95"
            >
              <span>Retomar Atendimento</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* Content Area */}
        <div className={cn(
          "flex-1 min-h-0 min-w-0 w-full max-w-full",
          ['/admin/editor-site', '/admin/atendimento'].includes(location.pathname)
            ? "overflow-hidden flex flex-col"
            : "overflow-y-auto overflow-x-hidden p-4 md:p-6 lg:p-8 xl:p-10"
        )}>
          {(() => {
            // Rotas com versão mobile simplificada
            const mobileViews: Record<string, React.ReactNode> = {
              '/admin': <MobileDashboard />,
              '/admin/pacientes': <MobilePatientList />,
            };

            // Rotas bloqueadas em mobile (sem versão mobile)
            const desktopOnlyPaths = [
              '/admin/relatorios',
              '/admin/insumos',
              '/admin/usuarios',
              '/admin/config',
              '/admin/financeiro',
              '/admin/crm',
              '/admin/campanhas',
              '/admin/editor-site',
            ];

            const mobileView = mobileViews[location.pathname];
            const isDesktopOnly = desktopOnlyPaths.includes(location.pathname);

            // Rota com versão mobile dedicada
            if (mobileView) {
              return (
                <>
                  {/* Mobile: versão simplificada */}
                  <div className="lg:hidden h-full">{mobileView}</div>
                  {/* Desktop: versão completa */}
                  <div className="hidden lg:block h-full">{children}</div>
                </>
              );
            }

            // Rota bloqueada em mobile
            if (isDesktopOnly) {
              return (
                <>
                  <div className="lg:hidden flex flex-col items-center justify-center py-20 px-6 text-center bg-white rounded-[2rem] border border-slate-100 shadow-sm space-y-6 mx-auto my-10 max-w-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center shadow-inner border border-slate-100 shrink-0">
                      <Monitor className="w-8 h-8 text-indigo-600" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="text-xl font-bold text-slate-900 tracking-tight">Disponível apenas no PC</h3>
                      <p className="text-xs text-slate-500 font-medium leading-relaxed">
                        Esta ferramenta administrativa foi otimizada para telas grandes e não está disponível em celulares ou tablets. Por favor, acesse pelo computador.
                      </p>
                    </div>
                  </div>
                  <div className="hidden lg:block h-full">{children}</div>
                </>
              );
            }

            // Demais rotas: render normal (agenda, sessoes, portal-terapeuta, etc.)
            return children;
          })()}
        </div>
      </main>

      {/* Global Internal Chat */}
      <InternalChat />

      {/* MODAL: MEU PERFIL */}
      {showProfileModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-6 animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md shadow-2xl border border-slate-100 overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-indigo-50/50">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-md"><User className="w-5 h-5" /></div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 leading-tight">Meu Perfil</h3>
                  <p className="text-xs text-slate-500 font-medium">Dados cadastrais e senha de acesso</p>
                </div>
              </div>
              <button onClick={() => setShowProfileModal(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-6 space-y-4">
              {profileToast && (
                <div className={cn(
                  "p-3 rounded-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200",
                  profileToast.type === 'success' ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                )}>
                  {profileToast.message}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Nome Completo</label>
                <div className="relative flex items-center">
                  <User className="w-4 h-4 text-slate-400 absolute left-4" />
                  <input
                    type="text"
                    value={profileForm.name}
                    onChange={e => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="w-full pl-11 pr-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-700 text-sm focus:bg-white focus:border-indigo-500 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">E-mail (Login)</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="w-full px-4 py-3.5 bg-slate-100 border border-slate-200 rounded-2xl outline-none font-bold text-slate-400 text-sm cursor-not-allowed"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Telefone / WhatsApp</label>
                <div className="relative flex items-center">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-4" />
                  <input
                    type="text"
                    value={profileForm.phone}
                    onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })}
                    placeholder="(00) 00000-0000"
                    className="w-full pl-11 pr-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-700 text-sm focus:bg-white focus:border-indigo-500 transition-all"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Nova Senha (Opcional)</label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-4" />
                  <input
                    type="password"
                    value={profileForm.password}
                    onChange={e => setProfileForm({ ...profileForm, password: e.target.value })}
                    placeholder="Mínimo de 6 caracteres..."
                    className="w-full pl-11 pr-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-700 text-sm focus:bg-white focus:border-indigo-500 transition-all"
                  />
                </div>
              </div>

              <button
                onClick={handleSaveUserProfile}
                disabled={savingProfile}
                className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-50 text-sm"
              >
                {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar Alterações
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Toast de status da IA */}
      {aiToast && (
        <div className={cn(
          "fixed bottom-8 right-8 z-[200] px-6 py-4 rounded-2xl shadow-2xl text-white font-bold text-sm flex items-center gap-3 animate-in fade-in slide-in-from-bottom-5",
          aiToast.active ? "bg-emerald-600 shadow-emerald-600/30" : "bg-slate-900 shadow-slate-900/30"
        )}>
          <Bot className="w-5 h-5 shrink-0" />
          <span>{aiToast.message}</span>
        </div>
      )}
    </div>
  );
}
