import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldCheck, Lock, Loader2, CheckCircle2, AlertCircle, LogOut, Bot } from 'lucide-react';
import { supabase } from '@/src/lib/supabase';

export default function OAuthAuthorizePage() {
  const [searchParams] = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const state = searchParams.get('state') || '';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') || 'S256';
  const scope = searchParams.get('scope') || 'mcp:tools';

  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [adminProfile, setAdminProfile] = useState<{ name: string; email: string; role: string } | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCurrentSession = async () => {
    setCheckingSession(true);
    setErrorMsg(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token || !session.user) {
        setSessionToken(null);
        setAdminProfile(null);
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('name, role, status')
        .eq('id', session.user.id)
        .maybeSingle();

      if (!profile || profile.role !== 'admin' || profile.status === 'inactive') {
        setSessionToken(null);
        setAdminProfile(null);
        setErrorMsg('A conta logada atualmente não é de Administrador ativo. Entre com uma conta Admin.');
        return;
      }

      setSessionToken(session.access_token);
      setAdminProfile({
        name: profile.name || 'Administrador',
        email: session.user.email || '',
        role: profile.role,
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao verificar sessão.');
    } finally {
      setCheckingSession(false);
    }
  };

  useEffect(() => {
    document.title = 'Autorizar Conector MCP | Tzion Terapias';
    loadCurrentSession();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) throw error;
      await loadCurrentSession();
    } catch (err: any) {
      setErrorMsg(err.message || 'E-mail ou senha inválidos.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    await supabase.auth.signOut();
    setSessionToken(null);
    setAdminProfile(null);
    setErrorMsg(null);
  };

  const handleAuthorize = async () => {
    if (!sessionToken || !redirectUri) return;
    setAuthorizing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          scope,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.redirectTo) {
        throw new Error(data.error || 'Falha ao gerar código de autorização.');
      }
      window.location.href = data.redirectTo;
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao autorizar conexão.');
      setAuthorizing(false);
    }
  };

  const handleCancel = () => {
    if (!redirectUri) return;
    try {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (state) target.searchParams.set('state', state);
      window.location.href = target.toString();
    } catch (_) {
      window.history.back();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-[2.5rem] border border-slate-200 shadow-2xl p-8 space-y-6">
        <div className="text-center space-y-3">
          <img src="/logo.png" alt="Tzion Terapias" className="h-10 mx-auto object-contain" />
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full text-[11px] font-bold uppercase tracking-wider border border-indigo-100">
            <Bot className="w-3.5 h-3.5" /> Conector MCP • OAuth 2.1
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">
            Autorizar Claude na Tzion
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Conecte sua conta de administrador para liberar o acesso ao servidor MCP da clínica.
          </p>
        </div>

        {!redirectUri && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs font-bold text-amber-800 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>Parâmetro redirect_uri não informado. Inicie a conexão pelo painel de Conectores do Claude.</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-bold text-rose-700 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {checkingSession ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
            <p className="text-xs font-bold uppercase tracking-wider">Verificando sessão...</p>
          </div>
        ) : adminProfile && sessionToken ? (
          <div className="space-y-5">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Administrador conectado</p>
                <p className="font-bold text-slate-900 truncate">{adminProfile.name}</p>
                <p className="text-xs text-slate-500 truncate">{adminProfile.email}</p>
              </div>
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors shrink-0"
                title="Trocar de conta"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2 text-xs text-emerald-950">
              <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Permissões solicitadas:
              </p>
              <ul className="space-y-1 text-emerald-800 font-medium pl-5 list-disc">
                <li>Consultar e gerenciar instância WhatsApp (Evolution API)</li>
                <li>Consultar agenda, pacientes, pacotes e contratos</li>
                <li>Verificar filas de disparo e pesquisas NPS</li>
              </ul>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleCancel}
                disabled={authorizing}
                className="flex-1 py-3.5 bg-white border border-slate-200 text-slate-600 rounded-2xl font-bold text-sm hover:bg-slate-50 transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleAuthorize}
                disabled={authorizing || !redirectUri}
                className="flex-1 py-3.5 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {authorizing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Autorizar Claude
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1">E-mail de Administrador</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@tzionterapias.com.br"
                className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider ml-1">Senha</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold text-sm shadow-xl shadow-indigo-100 hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Entrar como Administrador
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
