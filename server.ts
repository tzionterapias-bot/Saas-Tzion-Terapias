import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { formatReminderTemplate, buildAppointmentLocationText } from "./src/utils/templateReplacer.js";
import { fillContractTemplate, DEFAULT_CONTRACT_TEMPLATE } from "./src/lib/contract.js";
import { DEFAULT_ANAMNESIS_FIELDS, extractPart1Responses, pickPatientAnamnesisTemplate } from "./src/utils/anamnesisDefaults.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const supabaseUrl = process.env.VITE_SUPABASE_URL || "";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY !== "your-service-role-key"
  ? process.env.SUPABASE_SERVICE_ROLE_KEY
  : process.env.VITE_SUPABASE_ANON_KEY || "";

const supabase = createClient(supabaseUrl, supabaseKey);

const DEFAULT_EVOLUTION_API_URL = process.env.VITE_EVOLUTION_API_URL || "https://evo2.agenciahigher.com.br";
const DEFAULT_EVOLUTION_GLOBAL_KEY = process.env.VITE_EVOLUTION_GLOBAL_KEY || process.env.VITE_EVOLUTION_API_KEY || "Lumina2026";
const DEFAULT_EVOLUTION_INSTANCE_NAME = process.env.VITE_EVOLUTION_INSTANCE_NAME || "tzion";

async function getEvolutionConfig() {
  try {
    const { data } = await supabase.from('settings').select('key, value').in('key', [
      'evolution_api_url',
      'evolution_global_key',
      'evolution_instance_name',
      'n8n_dashboard_webhook_url'
    ]);
    const configMap: Record<string, string> = {};
    data?.forEach((item: any) => {
      if (item.value) configMap[item.key] = typeof item.value === 'string' ? item.value : String(item.value);
    });

    const apiUrl = (configMap['evolution_api_url'] || process.env.VITE_EVOLUTION_API_URL || DEFAULT_EVOLUTION_API_URL).replace(/\/+$/, '');
    const apiKey = configMap['evolution_global_key'] || process.env.VITE_EVOLUTION_GLOBAL_KEY || process.env.VITE_EVOLUTION_API_KEY || DEFAULT_EVOLUTION_GLOBAL_KEY;
    const instanceName = configMap['evolution_instance_name'] || process.env.VITE_EVOLUTION_INSTANCE_NAME || DEFAULT_EVOLUTION_INSTANCE_NAME;
    const n8nUrl = configMap['n8n_dashboard_webhook_url'] || process.env.VITE_N8N_DASHBOARD_WEBHOOK_URL || "https://n8n2.agenciahigher.com.br/webhook/34ca7f6a-4bf7-4d37-9ea7-059eb36267d8";

    return { apiUrl, apiKey, instanceName, n8nUrl };
  } catch (err) {
    return {
      apiUrl: DEFAULT_EVOLUTION_API_URL,
      apiKey: DEFAULT_EVOLUTION_GLOBAL_KEY,
      instanceName: DEFAULT_EVOLUTION_INSTANCE_NAME,
      n8nUrl: "https://n8n2.agenciahigher.com.br/webhook/34ca7f6a-4bf7-4d37-9ea7-059eb36267d8"
    }
  }
}
const DEFAULT_SYSTEM_URL = "https://app.tzionterapias.com.br";

async function getSystemBaseUrlBackend(req?: any): Promise<string> {
  try {
    const { data } = await supabase
      .from('settings')
      .select('value')
      .eq('key', 'clinic_profile')
      .maybeSingle();

    if (data?.value?.system_url && typeof data.value.system_url === 'string' && data.value.system_url.trim() !== '') {
      const url = data.value.system_url.trim().replace(/\/+$/, '');
      if (!url.includes('localhost')) {
        return url;
      }
    }
  } catch (e) {
    console.error('[SYSTEM_URL] Error fetching clinic_profile system_url:', e);
  }

  if (process.env.APP_URL && !process.env.APP_URL.includes('localhost') && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }

  if (process.env.SITE_URL && !process.env.SITE_URL.includes('localhost')) {
    return process.env.SITE_URL.replace(/\/+$/, '');
  }

  if (req && req.headers && req.headers.host && !req.headers.host.includes('localhost')) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    return `${proto}://${req.headers.host}`.replace(/\/+$/, '');
  }

  return DEFAULT_SYSTEM_URL;
}

export const app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

async function requireStaffAuth(req: any, res: any, next: any) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Cabeçalho de autorização inválido ou ausente." });
      return;
    }

    const token = authHeader.split(" ")[1];
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      res.status(401).json({ error: "Sessão inválida ou expirada." });
      return;
    }

    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .maybeSingle();

    if (profileErr || !profile) {
      if (user.email === 'tzionterapias@gmail.com' || user.email === 'admin@tzion.com.br') {
        (req as any).user = { id: user.id, email: user.email, role: 'admin' };
        return next();
      }
      res.status(403).json({ error: "Perfil de usuário não encontrado no sistema." });
      return;
    }

    if (profile.status === 'inactive') {
      res.status(403).json({ error: "Este usuário está inativo." });
      return;
    }

    if (profile.role === 'paciente') {
      res.status(403).json({ error: "Acesso restrito apenas para a equipe clínica." });
      return;
    }

    (req as any).user = { id: user.id, email: user.email, role: profile.role };
    next();
  } catch (err: any) {
    console.error("[AUTH MIDDLEWARE] Erro interno:", err);
    res.status(500).json({ error: "Erro interno no servidor durante autenticação." });
  }
}

async function requireAuth(req: any, res: any, next: any) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Cabeçalho de autorização inválido ou ausente." });
      return;
    }

    const token = authHeader.split(" ")[1];
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      res.status(401).json({ error: "Sessão inválida ou expirada." });
      return;
    }

    (req as any).user = { id: user.id, email: user.email };
    next();
  } catch (err: any) {
    console.error("[AUTH MIDDLEWARE] Erro interno:", err);
    res.status(500).json({ error: "Erro interno no servidor durante autenticação." });
  }
}

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const root = process.cwd();

  console.log(`Starting server in ${process.env.NODE_ENV || 'development'} mode...`);
  console.log(`Project root: ${root}`);

  // --- API ROUTES ---
  // ... (keeping existing routes)
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", system: "Tzion Terapias" });
  });

  // --- CONSULTA DE AGENDAMENTOS POR CPF (USADO PELA IA / N8N / CRM) ---
  const handleConsultarAgendamentosCpf = async (req: any, res: any) => {
    try {
      const rawCpf = req.body?.cpf_digitos || req.query?.cpf_digitos || req.body?.cpf || req.query?.cpf || '';
      const rawTelefone = req.body?.telefone || req.query?.telefone || req.body?.phone || req.query?.phone || '';
      
      const cpfDigitos = String(rawCpf).replace(/\D/g, '');
      const telefone = String(rawTelefone).replace(/\D/g, '').slice(-8);

      if (!cpfDigitos || cpfDigitos.length < 3) {
        res.status(400).json({
          sucesso: false,
          encontrado: false,
          mensagem: "Por favor, informe pelo menos os 3 últimos dígitos do CPF."
        });
        return;
      }

      // 1. Tenta chamar a RPC consultar_agendamentos_cpf se disponível
      try {
        const { data: rpcData, error: rpcError } = await supabase.rpc('consultar_agendamentos_cpf', {
          p_cpf_digitos: cpfDigitos,
          p_telefone: telefone || null
        });

        if (!rpcError && rpcData) {
          res.json(rpcData);
          return;
        }
      } catch (rpcErr) {
        // Fallback manual caso a RPC não tenha sido criada ainda no banco
        console.warn("[CONSULTA CPF] RPC falhou ou não existe, executando fallback direto via Supabase Client:", rpcErr);
      }

      // 2. Fallback direto via Supabase Client
      const { data: patients, error: patientErr } = await supabase
        .from('patients')
        .select('id, name, cpf, phone')
        .not('cpf', 'is', null);

      if (patientErr || !patients || patients.length === 0) {
        res.status(500).json({
          sucesso: false,
          encontrado: false,
          mensagem: "Erro ao consultar pacientes no banco de dados."
        });
        return;
      }

      let matchedPatients = patients.filter(p => {
        const cleanCpf = (p.cpf || '').replace(/\D/g, '');
        if (cleanCpf.length < 3) return false;
        if (cleanCpf.endsWith(cpfDigitos)) return true;
        if (cpfDigitos.length === 3 && cleanCpf.length >= 9 && cleanCpf.slice(-5, -2) === cpfDigitos) return true;
        return cleanCpf.includes(cpfDigitos);
      });

      // Se informou telefone e houver múltiplos, prioriza quem bate o telefone
      if (telefone && matchedPatients.length > 1) {
        const phoneMatch = matchedPatients.filter(p => (p.phone || '').replace(/\D/g, '').includes(telefone));
        if (phoneMatch.length > 0) {
          matchedPatients = phoneMatch;
        }
      }

      if (matchedPatients.length === 0) {
        res.json({
          sucesso: false,
          encontrado: false,
          mensagem: `Não localizei nenhum paciente com os dígitos de CPF informados (${cpfDigitos}). Por favor, confirme se os dígitos estão corretos.`
        });
        return;
      }

      let patient = matchedPatients[0];
      const nowMinus4Hours = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();

      // Se houver múltiplos pacientes com o mesmo final de CPF, prioriza quem realmente tem agendamentos futuros
      let appointments: any[] = [];
      let foundActive = false;

      for (const p of matchedPatients) {
        const { data: apps, error: appErr } = await supabase
          .from('appointments')
          .select('id, start_time, end_time, status, type, meet_link, therapists(name), services(name)')
          .eq('patient_id', p.id)
          .in('status', ['scheduled', 'confirmed'])
          .gte('start_time', nowMinus4Hours)
          .order('start_time', { ascending: true })
          .limit(5);

        if (!appErr && apps && apps.length > 0) {
          patient = p;
          appointments = apps;
          foundActive = true;
          break;
        }
      }

      if (!foundActive) {
        patient = matchedPatients[0];
        appointments = [];
      }

      const diasSemana = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

      const agendamentosFormatados = (appointments || []).map(a => {
        const dateObj = new Date(a.start_time);
        // Formata para fuso horário de Brasília (UTC-3)
        const dateStr = dateObj.toLocaleDateString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        });
        const timeStr = dateObj.toLocaleTimeString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit',
          minute: '2-digit'
        });
        const diaSemana = diasSemana[new Date(dateObj.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).getDay()];

        const isOnline = (a.type || '').toLowerCase().includes('online');
        const modalidade = isOnline ? 'Online' : 'Presencial';
        const local = isOnline ? 'Online (Videochamada privativa)' : 'Presencial (Clínica Tzion em Araguaína - TO)';

        return {
          id: a.id,
          data_hora_inicio: a.start_time,
          data_formatada: `${dateStr} às ${timeStr}`,
          dia_semana: diaSemana,
          status: a.status === 'scheduled' ? 'Agendado' : a.status === 'confirmed' ? 'Confirmado' : a.status,
          modalidade,
          local,
          terapeuta: (Array.isArray(a.therapists) ? a.therapists[0]?.name : (a.therapists as any)?.name) || 'Equipe Tzion Terapias',
          servico: (Array.isArray(a.services) ? a.services[0]?.name : (a.services as any)?.name) || 'Sessão de Terapia',
          meet_link: a.meet_link || null
        };
      });

      if (agendamentosFormatados.length === 0) {
        res.json({
          sucesso: true,
          encontrado: true,
          paciente_nome: patient.name,
          total_agendamentos: 0,
          agendamentos: [],
          mensagem: `Cadastro de ${patient.name} localizado com sucesso, porém no momento não constam sessões futuras agendadas no sistema.`
        });
        return;
      }

      res.json({
        sucesso: true,
        encontrado: true,
        paciente_nome: patient.name,
        total_agendamentos: agendamentosFormatados.length,
        agendamentos: agendamentosFormatados,
        mensagem: `Agendamento(s) localizado(s) com sucesso para ${patient.name}.`
      });
    } catch (err: any) {
      console.error("[CONSULTA CPF] Erro inesperado:", err);
      res.status(500).json({ sucesso: false, error: err.message });
    }
  };

  app.post("/api/agendamentos/consultar-cpf", handleConsultarAgendamentosCpf);
  app.get("/api/agendamentos/consultar-cpf", handleConsultarAgendamentosCpf);

  // --- SECURE N8N WEBHOOK PROXY ---
  app.post("/api/n8n-proxy", requireAuth, async (req, res) => {
    try {
      const { webhookUrl, payload } = req.body;
      if (!webhookUrl) {
         res.status(400).json({ error: "Missing webhookUrl" });
         return;
      }
      
      console.log(`[N8N PROXY] Forwarding request to: ${webhookUrl}`);
      console.log(`[N8N PROXY] Payload:`, JSON.stringify(payload, null, 2));
      
      const response = await fetch(webhookUrl, {
         method: 'POST',
         headers: {
            'Content-Type': 'application/json'
         },
         body: JSON.stringify(payload)
      });
      
      console.log(`[N8N PROXY] Response status: ${response.status}`);
      const text = await response.text();
      console.log(`[N8N PROXY] Response body:`, text);
      
      let data = {};
      try {
         data = JSON.parse(text);
      } catch (e) {
         data = { text };
      }
      
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("[N8N PROXY] Error forwarding request:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // --- SECURE WHATSAPP PROXY ---
  app.get("/api/whatsapp/instances", requireStaffAuth, async (req, res) => {
    try {
      const config = await getEvolutionConfig();
      const response = await fetch(`${config.apiUrl}/instance/fetchInstances`, {
        headers: { 'apikey': config.apiKey }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error fetching instances:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/setup", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.body;
      const config = await getEvolutionConfig();
      
      console.log(`[PROXY SETUP] URL: ${config.apiUrl}/instance/create`);
      console.log(`[PROXY SETUP] Instance Name: ${instanceName}`);
      console.log(`[PROXY SETUP] Global Key: "${config.apiKey}"`);
      
      const createRes = await fetch(`${config.apiUrl}/instance/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.apiKey
        },
        body: JSON.stringify({
          instanceName: instanceName || config.instanceName,
          qrcode: true,
          integration: 'WHATSAPP-BAILEYS'
        })
      });
      const createData = await createRes.json();
      res.status(createRes.status).json(createData);
    } catch (err: any) {
      console.error("Error setting up instance:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/settings/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      
      const settingsRes = await fetch(`${config.apiUrl}/settings/set/${instanceName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.apiKey
        },
        body: JSON.stringify(req.body)
      });
      const settingsData = await settingsRes.json();
      res.status(settingsRes.status).json(settingsData);
    } catch (err: any) {
      console.error("Error setting settings:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/webhook/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      
      const webhookRes = await fetch(`${config.apiUrl}/webhook/set/${instanceName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.apiKey
        },
        body: JSON.stringify(req.body)
      });
      const webhookData = await webhookRes.json();
      res.status(webhookRes.status).json(webhookData);
    } catch (err: any) {
      console.error("Error setting webhook:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/whatsapp/qrcode/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      
      const response = await fetch(`${config.apiUrl}/instance/connect/${instanceName}`, {
        headers: { 'apikey': config.apiKey }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error getting qrcode:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/whatsapp/status/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      
      const response = await fetch(`${config.apiUrl}/instance/connectionState/${instanceName}`, {
        headers: { 'apikey': config.apiKey }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error checking status:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // --- FAST PATIENTS LIST ENDPOINT ---
  app.get("/api/patients", requireStaffAuth, async (req: any, res) => {
    try {
      const user = (req as any).user;
      let myTId = '';
      if (user.role === 'terapeuta') {
        const { data: tData } = await supabase
          .from('therapists')
          .select('id')
          .eq('user_id', user.id)
          .maybeSingle();
        if (tData?.id) {
          myTId = tData.id;
        } else if (user.email) {
          const { data: tEmail } = await supabase
            .from('therapists')
            .select('id')
            .eq('email', user.email)
            .maybeSingle();
          if (tEmail?.id) myTId = tEmail.id;
        }
      }

      const { data: patients, error } = await supabase
        .from('patients')
        .select(`
          id, name, email, phone, cpf, cep, gender, birth_date, status, created_at,
          address, address_number, neighborhood, city, state, profession, marital_status,
          guardian_name, guardian_cpf, therapist_id,
          patient_anamnesis ( id ),
          patient_contracts ( status )
        `)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }

      let result = patients || [];

      if (user.role === 'terapeuta') {
        if (myTId) {
          const { data: appts } = await supabase
            .from('appointments')
            .select('patient_id')
            .eq('therapist_id', myTId);

          const allowedPatientIds = new Set((appts || []).map((a: any) => a.patient_id).filter(Boolean));

          result = result.filter((p: any) => allowedPatientIds.has(p.id) || p.therapist_id === myTId);
        } else {
          result = [];
        }
      }

      res.json(result);
    } catch (err: any) {
      console.error("[API PATIENTS] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/whatsapp/instance/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const apiKey = process.env.VITE_EVOLUTION_GLOBAL_KEY || DEFAULT_EVOLUTION_GLOBAL_KEY;
      const apiUrl = process.env.VITE_EVOLUTION_API_URL || DEFAULT_EVOLUTION_API_URL;
      
      const response = await fetch(`${apiUrl}/instance/delete/${instanceName}`, {
        method: 'DELETE',
        headers: { 'apikey': apiKey }
      });
      
      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch (e) {
        data = { message: text };
      }
      
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error deleting instance:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/whatsapp/logout/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const apiKey = process.env.VITE_EVOLUTION_GLOBAL_KEY || DEFAULT_EVOLUTION_GLOBAL_KEY;
      const apiUrl = process.env.VITE_EVOLUTION_API_URL || DEFAULT_EVOLUTION_API_URL;
      
      const response = await fetch(`${apiUrl}/instance/logout/${instanceName}`, {
        method: 'DELETE',
        headers: { 'apikey': apiKey }
      });
      
      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch (e) {
        data = { message: text };
      }
      
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error logging out instance:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/restart/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();

      const response = await fetch(`${config.apiUrl}/instance/restart/${instanceName}`, {
        method: 'POST',
        headers: { 'apikey': config.apiKey }
      });

      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch (e) {
        data = { message: text };
      }

      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error restarting instance:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/sendText/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      const targetInstance = instanceName && instanceName !== 'undefined' ? instanceName : config.instanceName;
      
      console.log(`[PROXY SEND_TEXT] Instance: ${targetInstance}, URL: ${config.apiUrl}/message/sendText/${targetInstance}`);
      console.log(`[PROXY SEND_TEXT] Body:`, JSON.stringify(req.body));
      
      const response = await fetch(`${config.apiUrl}/message/sendText/${targetInstance}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.apiKey
        },
        body: JSON.stringify(req.body)
      });
      
      const data = await response.json();
      console.log(`[PROXY SEND_TEXT] Evolution Response Status: ${response.status}`);
      console.log(`[PROXY SEND_TEXT] Evolution Response Data:`, JSON.stringify(data));
      
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("[PROXY SEND_TEXT] Error sending text:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/whatsapp/sendMedia/:instanceName", requireStaffAuth, async (req, res) => {
    try {
      const { instanceName } = req.params;
      const config = await getEvolutionConfig();
      const targetInstance = instanceName && instanceName !== 'undefined' ? instanceName : config.instanceName;
      
      const isAudio = req.body.mediatype === 'audio';
      const endpoint = isAudio 
        ? `${config.apiUrl}/message/sendWhatsAppAudio/${targetInstance}` 
        : `${config.apiUrl}/message/sendMedia/${targetInstance}`;
        
      let bodyPayload = req.body;
      if (isAudio && req.body.media) {
        bodyPayload = {
          number: req.body.number,
          options: req.body.options,
          audio: req.body.media
        };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': config.apiKey
        },
        body: JSON.stringify(bodyPayload)
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      console.error("Error sending media:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/financeiro/calculo-folha", requireStaffAuth, (req, res) => {
    const { salarioBruto } = req.body;
    let inss = 0;
    if (salarioBruto <= 1412) inss = salarioBruto * 0.075;
    else if (salarioBruto <= 2666.68) inss = (salarioBruto - 1412) * 0.09 + 105.9;
    else if (salarioBruto <= 4000.03) inss = (salarioBruto - 2666.68) * 0.12 + 105.9 + 112.92;
    else inss = (salarioBruto - 4000.03) * 0.14 + 105.9 + 112.92 + 160.00;
    const fgts = salarioBruto * 0.08;
    const liquido = salarioBruto - inss;
    res.json({ salarioBruto, inss, fgts, liquido });
  });

  app.post("/api/auth/request-code", async (req, res) => {
    try {
      const { emailOrPhone } = req.body;
      if (!emailOrPhone) {
        return res.status(400).json({ error: "E-mail ou WhatsApp é obrigatório." });
      }

      console.log(`[AUTH] Solicitando código de login para: ${emailOrPhone}`);

      const cleanPhone = emailOrPhone.replace(/\D/g, "");
      
      let query = supabase.from('profiles').select('*');
      if (emailOrPhone.includes('@')) {
        query = query.eq('email', emailOrPhone.trim());
      } else {
        const phoneVariants = [emailOrPhone.trim(), cleanPhone];
        if (cleanPhone.startsWith('55')) {
          phoneVariants.push(cleanPhone.substring(2));
        } else {
          phoneVariants.push(`55${cleanPhone}`);
        }
        query = query.or(`phone.in.(${phoneVariants.map(p => `"${p}"`).join(',')})`);
      }

      const { data: profile, error: fetchError } = await query.maybeSingle();
      if (fetchError || !profile) {
        return res.status(404).json({ error: "Usuário não cadastrado com estes dados." });
      }

      if (!profile.phone) {
        return res.status(400).json({ error: "Este usuário não possui WhatsApp cadastrado para envio do código." });
      }

      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          whatsapp_login_code: code,
          whatsapp_login_code_expires_at: expiresAt
        })
        .eq('id', profile.id);

      if (updateError) {
        console.error("Erro ao salvar código no banco:", updateError);
        return res.status(500).json({ error: "Erro interno ao gerar código." });
      }

      const firstName = profile.name ? profile.name.split(' ')[0] : 'Paciente';
      const appUrl = await getSystemBaseUrlBackend(req);
      const directLink = `${appUrl}/login?email=${encodeURIComponent(profile.email)}&code=${code}`;

      const msg = `[Código de Acesso - Tzion Terapias]\n\nOlá, *${firstName}*! ✨\n\nSeu código de acesso de uso único é: *${code}*\n\nOu acesse diretamente pelo link:\n🔗 ${directLink}\n\n*Nota:* Este código expira em 15 minutos.\n\nQualquer dúvida, estamos à disposição! 💙`;
      
      console.log(`[AUTH] Enviando código via WhatsApp para ${profile.phone}...`);
      await sendWhatsAppBackend(profile.id, profile.phone, msg, 'access_code_requested');

      return res.json({ success: true, message: "Código enviado com sucesso!" });

    } catch (err: any) {
      console.error("[AUTH] Erro ao processar requisição de código:", err);
      return res.status(500).json({ error: "Erro interno no servidor." });
    }
  });

  // --- PASSWORD RECOVERY ENDPOINTS ---
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { emailOrPhone } = req.body;
      if (!emailOrPhone) {
        return res.status(400).json({ error: "E-mail ou WhatsApp é obrigatório para recuperação." });
      }

      console.log(`[AUTH-RECOVERY] Solicitando recuperação de senha para: ${emailOrPhone}`);

      const cleanPhone = emailOrPhone.replace(/\D/g, "");
      
      let query = supabase.from('profiles').select('*');
      if (emailOrPhone.includes('@')) {
        query = query.eq('email', emailOrPhone.trim().toLowerCase());
      } else {
        const phoneVariants = [emailOrPhone.trim(), cleanPhone];
        if (cleanPhone.startsWith('55')) {
          phoneVariants.push(cleanPhone.substring(2));
        } else {
          phoneVariants.push(`55${cleanPhone}`);
        }
        query = query.or(`phone.in.(${phoneVariants.map(p => `"${p}"`).join(',')})`);
      }

      let { data: profile, error: fetchError } = await query.maybeSingle();

      // Fallback para tabela patients se não estiver em profiles
      if (!profile) {
        let patientQuery = supabase.from('patients').select('*');
        if (emailOrPhone.includes('@')) {
          patientQuery = patientQuery.eq('email', emailOrPhone.trim().toLowerCase());
        } else {
          const phoneVariants = [emailOrPhone.trim(), cleanPhone];
          if (cleanPhone.startsWith('55')) {
            phoneVariants.push(cleanPhone.substring(2));
          } else {
            phoneVariants.push(`55${cleanPhone}`);
          }
          patientQuery = patientQuery.or(`phone.in.(${phoneVariants.map(p => `"${p}"`).join(',')})`);
        }
        const { data: patient } = await patientQuery.maybeSingle();
        if (patient) {
          profile = {
            id: patient.id,
            name: patient.name,
            email: patient.email || `${cleanPhone || patient.id}@tzion.temp`,
            phone: patient.phone,
            role: 'paciente'
          };
          // Upsert em profiles
          await supabase.from('profiles').upsert({
            id: profile.id,
            name: profile.name,
            email: profile.email,
            phone: profile.phone,
            role: 'paciente'
          });
        }
      }

      if (!profile) {
        return res.status(404).json({ error: "Nenhum cadastro encontrado com este e-mail ou WhatsApp." });
      }

      if (!profile.phone) {
        return res.status(400).json({ error: "Este usuário não possui um WhatsApp cadastrado para envio do link de recuperação." });
      }

      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          whatsapp_login_code: code,
          whatsapp_login_code_expires_at: expiresAt
        })
        .eq('id', profile.id);

      if (updateError) {
        console.error("[AUTH-RECOVERY] Erro ao salvar token de recuperação:", updateError);
        return res.status(500).json({ error: "Erro interno ao gerar código de recuperação." });
      }

      const firstName = profile.name ? profile.name.split(' ')[0] : 'Usuário';
      const appUrl = await getSystemBaseUrlBackend(req);
      const directLink = `${appUrl}/redefinir-senha?email=${encodeURIComponent(profile.email)}&code=${code}`;

      const msg = `🔐 *Recuperação de Senha - Tzion Terapias*\n\nOlá, *${firstName}*! ✨\n\nRecebemos uma solicitação para redefinir a sua senha de acesso ao portal.\n\n🔑 Seu código de verificação é: *${code}*\n\nOu clique no link direto abaixo para criar sua nova senha agora:\n🔗 ${directLink}\n\n⚠️ *Atenção:* Este link e código expiram em 15 minutos. Se você não solicitou esta alteração, ignore esta mensagem.\n\nQualquer dúvida, estamos à disposição! 💙`;
      
      console.log(`[AUTH-RECOVERY] Enviando link de recuperação via WhatsApp para ${profile.phone}...`);
      await sendWhatsAppBackend(profile.id, profile.phone, msg, 'password_reset_requested');

      return res.json({ 
        success: true, 
        message: "Link e código de recuperação enviados com sucesso para o seu WhatsApp!",
        email: profile.email
      });

    } catch (err: any) {
      console.error("[AUTH-RECOVERY] Erro no endpoint forgot-password:", err);
      return res.status(500).json({ error: "Erro interno no servidor ao processar recuperação." });
    }
  });

  app.post("/api/auth/verify-reset-code", async (req, res) => {
    try {
      const { emailOrPhone, code } = req.body;
      if (!emailOrPhone || !code) {
        return res.status(400).json({ error: "E-mail/WhatsApp e código são obrigatórios." });
      }

      const cleanPhone = emailOrPhone.replace(/\D/g, "");
      let query = supabase.from('profiles').select('*');
      if (emailOrPhone.includes('@')) {
        query = query.eq('email', emailOrPhone.trim().toLowerCase());
      } else {
        const phoneVariants = [emailOrPhone.trim(), cleanPhone];
        if (cleanPhone.startsWith('55')) phoneVariants.push(cleanPhone.substring(2));
        else phoneVariants.push(`55${cleanPhone}`);
        query = query.or(`phone.in.(${phoneVariants.map(p => `"${p}"`).join(',')})`);
      }

      const { data: profile, error: fetchError } = await query.maybeSingle();
      if (fetchError || !profile) {
        return res.status(404).json({ error: "Usuário não encontrado." });
      }

      if (!profile.whatsapp_login_code || profile.whatsapp_login_code !== code.trim()) {
        return res.status(400).json({ error: "Código de recuperação inválido." });
      }

      const expiry = new Date(profile.whatsapp_login_code_expires_at);
      if (expiry.getTime() < Date.now()) {
        return res.status(400).json({ error: "Código de recuperação expirado. Solicite um novo link." });
      }

      return res.json({ 
        valid: true, 
        email: profile.email,
        name: profile.name 
      });

    } catch (err: any) {
      console.error("[AUTH-RECOVERY] Erro ao verificar código:", err);
      return res.status(500).json({ error: "Erro ao validar código." });
    }
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { emailOrPhone, code, newPassword } = req.body;

      if (!emailOrPhone || !code || !newPassword) {
        return res.status(400).json({ error: "Todos os campos são obrigatórios." });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ error: "A nova senha deve ter no mínimo 6 caracteres." });
      }

      const cleanPhone = emailOrPhone.replace(/\D/g, "");
      let query = supabase.from('profiles').select('*');
      if (emailOrPhone.includes('@')) {
        query = query.eq('email', emailOrPhone.trim().toLowerCase());
      } else {
        const phoneVariants = [emailOrPhone.trim(), cleanPhone];
        if (cleanPhone.startsWith('55')) phoneVariants.push(cleanPhone.substring(2));
        else phoneVariants.push(`55${cleanPhone}`);
        query = query.or(`phone.in.(${phoneVariants.map(p => `"${p}"`).join(',')})`);
      }

      const { data: profile, error: fetchError } = await query.maybeSingle();
      if (fetchError || !profile) {
        return res.status(404).json({ error: "Usuário não encontrado." });
      }

      if (!profile.whatsapp_login_code || profile.whatsapp_login_code !== code.trim()) {
        return res.status(400).json({ error: "Código de recuperação inválido." });
      }

      const expiry = new Date(profile.whatsapp_login_code_expires_at);
      if (expiry.getTime() < Date.now()) {
        return res.status(400).json({ error: "Código expirado. Por favor, solicite um novo link de recuperação." });
      }

      console.log(`[AUTH-RECOVERY] Atualizando senha do usuário ${profile.id} (${profile.email})...`);

      // 1. Atualiza no Supabase Auth Admin
      try {
        const { error: adminAuthError } = await supabase.auth.admin.updateUserById(profile.id, {
          password: newPassword
        });

        if (adminAuthError) {
          console.warn("[AUTH-RECOVERY] Aviso ao atualizar no auth.users:", adminAuthError.message);
          // Se o usuário ainda não existia em auth.users, tenta criar
          if (adminAuthError.message.toLowerCase().includes("not found") || adminAuthError.message.toLowerCase().includes("user not found")) {
            await supabase.auth.admin.createUser({
              email: profile.email,
              password: newPassword,
              email_confirm: true,
              user_metadata: { name: profile.name, role: profile.role }
            });
          }
        }
      } catch (authEx: any) {
        console.error("[AUTH-RECOVERY] Exceção no supabase.auth.admin:", authEx);
      }

      // 2. Atualizar em system_users se existir para compatibilidade
      try {
        await supabase
          .from('system_users')
          .update({ password_hash: newPassword })
          .eq('email', profile.email);
      } catch {}

      // 3. Limpar código de recuperação utilizado
      await supabase
        .from('profiles')
        .update({
          whatsapp_login_code: null,
          whatsapp_login_code_expires_at: null
        })
        .eq('id', profile.id);

      // 4. Enviar mensagem de confirmação de segurança via WhatsApp
      if (profile.phone) {
        const confirmMsg = `✅ *Senha Alterada com Sucesso - Tzion Terapias*\n\nOlá, *${profile.name?.split(' ')[0] || 'Usuário'}*!\n\nA sua senha de acesso foi atualizada com sucesso. Caso não tenha sido você quem realizou essa alteração, entre em contato imediatamente com o nosso suporte. 🛡️`;
        sendWhatsAppBackend(profile.id, profile.phone, confirmMsg, 'password_reset_success').catch(console.error);
      }

      return res.json({ 
        success: true, 
        message: "Senha alterada com sucesso! Você já pode fazer login com sua nova senha." 
      });

    } catch (err: any) {
      console.error("[AUTH-RECOVERY] Erro ao redefinir senha:", err);
      return res.status(500).json({ error: "Erro interno ao redefinir senha." });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Enviar senha provisória via WhatsApp (para admin usar na gestão de usuários)
  // ─────────────────────────────────────────────────────────────────────────────
  app.post("/api/auth/send-provisional-password", requireStaffAuth, async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) {
        return res.status(400).json({ error: "userId é obrigatório." });
      }

      // 1. Buscar perfil do usuário
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, name, email, phone, role')
        .eq('id', userId)
        .maybeSingle();

      if (profileErr || !profile) {
        return res.status(404).json({ error: "Usuário não encontrado." });
      }

      if (!profile.phone) {
        return res.status(400).json({ error: "Este usuário não possui WhatsApp cadastrado. Peça para ele cadastrar o telefone no perfil." });
      }

      // 2. Gerar senha provisória legível (ex: Tzion@7423)
      const adjectives = ['Azul', 'Verde', 'Solar', 'Luna', 'Forte', 'Novo', 'Belo', 'Livre'];
      const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
      const num = Math.floor(1000 + Math.random() * 9000);
      const provisionalPassword = `Tzion${adj}${num}`;

      console.log(`[PROVISIONAL-PWD] Gerando senha provisória para ${profile.email} (${profile.id})...`);

      // 3. Atualizar a senha no Supabase Auth
      const { error: authErr } = await supabase.auth.admin.updateUserById(profile.id, {
        password: provisionalPassword
      });

      if (authErr) {
        console.error("[PROVISIONAL-PWD] Erro ao atualizar senha:", authErr.message);
        // Se não existe no auth, tenta criar
        if (authErr.message.toLowerCase().includes("not found") || authErr.message.toLowerCase().includes("user not found")) {
          await supabase.auth.admin.createUser({
            email: profile.email,
            password: provisionalPassword,
            email_confirm: true,
            user_metadata: { name: profile.name, role: profile.role }
          });
        } else {
          return res.status(500).json({ error: "Erro ao atualizar a senha no sistema: " + authErr.message });
        }
      }

      // 4. Enviar via WhatsApp
      const firstName = profile.name ? profile.name.split(' ')[0] : 'Usuário';
      const appUrl = await getSystemBaseUrlBackend(req);
      const msg = `🔑 *Acesso Provisório - Tzion Terapias*\n\nOlá, *${firstName}*! ✨\n\nO administrador gerou um acesso provisório para sua conta.\n\n📧 *E-mail:* ${profile.email}\n🔐 *Senha provisória:* \`${provisionalPassword}\`\n\n🔗 Acesse agora: ${appUrl}/login\n\n⚠️ Por segurança, recomendamos que você altere sua senha após o primeiro acesso em *Meu Perfil* → *Nova Senha*.\n\nQualquer dúvida, fale conosco! 💙`;

      await sendWhatsAppBackend(profile.id, profile.phone, msg, 'provisional_password_sent');

      console.log(`[PROVISIONAL-PWD] Senha provisória enviada para ${profile.phone} com sucesso.`);

      return res.json({ success: true, message: "Senha provisória gerada e enviada via WhatsApp com sucesso!" });

    } catch (err: any) {
      console.error("[PROVISIONAL-PWD] Erro:", err);
      return res.status(500).json({ error: "Erro interno ao enviar senha provisória." });
    }
  });

  app.post("/api/agenda/gerar-link-meet", requireStaffAuth, (req, res) => {
    const meetingId = Math.random().toString(36).substring(7);
    res.json({ link: `https://meet.google.com/tzion-${meetingId}` });
  });

  // ROTAS DO ASAAS MIGRADAS PARA SUPABASE EDGE FUNCTIONS:
  // - app.post("/api/financeiro/criar-cobranca", ...)
  // - app.get("/api/financeiro/obter-pix-qrcode/:paymentId", ...)
  // - app.post("/api/webhooks/asaas", ...)
  // Consulte supabase/functions/asaas-integration/index.ts

  app.post("/api/financeiro/sincronizar", requireStaffAuth, async (req, res) => {
    try {
      const result = await executeFinancialSync();
      res.json(result);
    } catch (err: any) {
      console.error("Erro geral na sincronização:", err);
      res.status(500).json({ error: "Erro interno no servidor ao sincronizar." });
    }
  });

  // --- PUBLIC SECURE ANAMNESIS ENDPOINTS ---
  app.get("/api/public/anamnese/:token", async (req, res) => {
    try {
      const { token } = req.params;
      if (!token) {
        return res.status(400).json({ error: "Token é obrigatório." });
      }

      // 1. Obter paciente pelo token (ou ID como fallback)
      let patient = null;
      const { data: pByToken } = await supabase
        .from('patients')
        .select('id, name')
        .eq('anamnesis_token', token)
        .maybeSingle();

      if (pByToken) {
        patient = pByToken;
      } else {
        const { data: pById } = await supabase
          .from('patients')
          .select('id, name')
          .eq('id', token)
          .maybeSingle();
        if (pById) patient = pById;
      }

      if (!patient) {
        return res.status(404).json({ error: "Paciente não encontrado ou link inválido." });
      }

      // 2. Obter template ativo de anamnese (Parte 1 - Paciente)
      const { data: templates } = await supabase
        .from('clinical_templates')
        .select('*')
        .eq('category', 'anamnesis')
        .eq('active', true)
        .order('created_at', { ascending: false });

      let selectedTemplate = pickPatientAnamnesisTemplate(templates);

      // 3. Buscar anamnese existente se houver
      const { data: ana } = await supabase
        .from('patient_anamnesis')
        .select('*')
        .eq('patient_id', patient.id)
        .maybeSingle();

      if (ana && ana.template_id) {
        const { data: specTemplate } = await supabase
          .from('clinical_templates')
          .select('*')
          .eq('id', ana.template_id)
          .maybeSingle();
        if (specTemplate && pickPatientAnamnesisTemplate([specTemplate, ...(templates || [])])?.id === specTemplate.id) {
          selectedTemplate = specTemplate;
        }
      }

      // Garante fallback para os campos padrão caso nenhum template esteja cadastrado
      if (!selectedTemplate || !Array.isArray(selectedTemplate.fields) || selectedTemplate.fields.length === 0) {
        selectedTemplate = {
          id: selectedTemplate?.id || null,
          title: selectedTemplate?.title || 'Anamnese Inicial Padrão',
          category: 'anamnesis',
          fields: DEFAULT_ANAMNESIS_FIELDS
        };
      }

      return res.json({
        patientName: patient.name,
        patientId: patient.id,
        template: selectedTemplate,
        responses: extractPart1Responses(ana?.responses),
        complaint: ana?.complaint || '',
        familyHistory: ana?.family_history || '',
        lifestyle: ana?.lifestyle || ''
      });
    } catch (err: any) {
      console.error("[PUBLIC ANAMNESE GET] Erro:", err);
      return res.status(500).json({ error: "Erro interno ao carregar a anamnese." });
    }
  });

  app.post("/api/public/anamnese/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const { templateId, responses, complaint, familyHistory, lifestyle } = req.body;

      if (!token) {
        return res.status(400).json({ error: "Token é obrigatório." });
      }

      // 1. Obter paciente pelo token (ou ID como fallback)
      let patient = null;
      const { data: pByToken } = await supabase
        .from('patients')
        .select('id')
        .eq('anamnesis_token', token)
        .maybeSingle();

      if (pByToken) {
        patient = pByToken;
      } else {
        const { data: pById } = await supabase
          .from('patients')
          .select('id')
          .eq('id', token)
          .maybeSingle();
        if (pById) patient = pById;
      }

      if (!patient) {
        return res.status(404).json({ error: "Paciente não encontrado ou link inválido." });
      }

      // 2. Verificar se já existe registro de anamnese e preservar Parte 2 (avaliação do terapeuta)
      const { data: existing } = await supabase
        .from('patient_anamnesis')
        .select('id, responses, complaint, family_history, lifestyle, template_id')
        .eq('patient_id', patient.id)
        .maybeSingle();

      const part1Responses = extractPart1Responses(responses);
      const mergedResponses = {
        ...(existing?.responses && typeof existing.responses === 'object' ? existing.responses : {}),
        ...part1Responses,
        part1_submitted_at: new Date().toISOString(),
      };

      const payload = {
        patient_id: patient.id,
        template_id: templateId || existing?.template_id || null,
        responses: mergedResponses,
        complaint: complaint || existing?.complaint || '',
        family_history: familyHistory || existing?.family_history || '',
        lifestyle: lifestyle || existing?.lifestyle || '',
        updated_at: new Date().toISOString(),
      };

      let dbError;
      if (existing?.id) {
        const { error: err } = await supabase
          .from('patient_anamnesis')
          .update(payload)
          .eq('id', existing.id);
        dbError = err;
      } else {
        const { error: err } = await supabase
          .from('patient_anamnesis')
          .insert([payload]);
        dbError = err;
      }

      if (dbError) {
        throw dbError;
      }

      return res.json({ success: true });
    } catch (err: any) {
      console.error("[PUBLIC ANAMNESE POST] Erro:", err);
      return res.status(500).json({ error: "Erro interno ao salvar a anamnese." });
    }
  });

  // --- PUBLIC SECURE CONTRACT ENDPOINTS (RLS-independent fallback) ---
  app.get("/api/public/contracts/:id", async (req, res) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json({ error: "ID do contrato é obrigatório." });
      }

      const { data: contract, error } = await supabase
        .from('patient_contracts')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        console.error("[PUBLIC CONTRACT GET] DB Error:", error);
        return res.status(500).json({ error: "Erro ao consultar contrato." });
      }

      if (!contract) {
        return res.status(404).json({ error: "Contrato não encontrado ou expirado." });
      }

      return res.json(contract);
    } catch (err: any) {
      console.error("[PUBLIC CONTRACT GET] Erro:", err);
      return res.status(500).json({ error: "Erro interno ao carregar contrato." });
    }
  });

  app.post("/api/public/contracts/:id/sign", async (req, res) => {
    try {
      const { id } = req.params;
      if (!id) {
        return res.status(400).json({ error: "ID do contrato é obrigatório." });
      }

      const { ip } = req.body || {};
      const clientIp = ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'Desconhecido';

      const { data: existingContract, error: fetchErr } = await supabase
        .from('patient_contracts')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr) {
        console.error("[PUBLIC CONTRACT SIGN] DB Fetch Error:", fetchErr);
        return res.status(500).json({ error: "Erro ao consultar contrato." });
      }
      if (!existingContract) {
        return res.status(404).json({ error: "Contrato não encontrado." });
      }
      if (existingContract.status === 'signed') {
        return res.json({ success: true, contract: existingContract, alreadySigned: true });
      }

      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('patient_contracts')
        .update({
          status: 'signed',
          signed_at: now,
          signature_ip: String(clientIp)
        })
        .eq('id', id)
        .neq('status', 'signed')
        .select()
        .maybeSingle();

      if (error) {
        console.error("[PUBLIC CONTRACT SIGN] DB Error:", error);
        return res.status(500).json({ error: "Erro ao registrar assinatura." });
      }

      return res.json({ success: true, contract: data });
    } catch (err: any) {
      console.error("[PUBLIC CONTRACT SIGN] Erro:", err);
      return res.status(500).json({ error: "Erro interno ao assinar contrato." });
    }
  });

  // --- REMOTE MCP ENDPOINT (CLAUDE / AI CONNECTORS) ---
  const MCP_REMOTE_TOOLS = [
    {
      name: 'whatsapp_instance_status',
      description: 'Verifica o estado de conexão da instância WhatsApp na Evolution API e o motivo da última desconexão.',
      inputSchema: {
        type: 'object',
        properties: {
          instanceName: { type: 'string', description: 'Nome da instância (padrão: tzion)' }
        }
      }
    },
    {
      name: 'whatsapp_get_qrcode',
      description: 'Solicita um novo QR Code / pairingCode na Evolution API para reconectar a instância do WhatsApp.',
      inputSchema: {
        type: 'object',
        properties: {
          instanceName: { type: 'string', description: 'Nome da instância (padrão: tzion)' }
        }
      }
    },
    {
      name: 'whatsapp_restart_instance',
      description: 'Reinicia apenas a instância especificada na Evolution API (sem afetar outras instâncias do servidor).',
      inputSchema: {
        type: 'object',
        properties: {
          instanceName: { type: 'string', description: 'Nome da instância (padrão: tzion)' }
        }
      }
    },
    {
      name: 'whatsapp_send_message',
      description: 'Envia uma mensagem de texto pelo WhatsApp através da Evolution API.',
      inputSchema: {
        type: 'object',
        properties: {
          phone: { type: 'string', description: 'Telefone com DDD (ex: 63999999999)' },
          message: { type: 'string', description: 'Texto da mensagem' },
          instanceName: { type: 'string', description: 'Nome da instância (padrão: tzion)' }
        },
        required: ['phone', 'message']
      }
    },
    {
      name: 'tzion_list_appointments',
      description: 'Lista agendamentos e locações de sala do sistema Tzion por data ou intervalo de datas.',
      inputSchema: {
        type: 'object',
        properties: {
          start_date: { type: 'string', description: 'Data inicial YYYY-MM-DD' },
          end_date: { type: 'string', description: 'Data final YYYY-MM-DD (opcional)' },
          status: { type: 'string', description: 'scheduled, arrived, completed ou cancelled' }
        },
        required: ['start_date']
      }
    },
    {
      name: 'tzion_search_patients',
      description: 'Busca pacientes por nome ou telefone no Supabase e retorna seus pacotes ativos.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Nome ou telefone parcial do paciente' },
          limit: { type: 'integer', description: 'Máximo de resultados (padrão: 10)' }
        },
        required: ['query']
      }
    },
    {
      name: 'tzion_list_contracts',
      description: 'Lista contratos de pacientes (pendentes ou assinados).',
      inputSchema: {
        type: 'object',
        properties: {
          patient_id: { type: 'string', description: 'UUID do paciente (opcional)' },
          status: { type: 'string', enum: ['pending', 'signed'], description: 'Filtrar por status' },
          limit: { type: 'integer', description: 'Limite (padrão: 20)' }
        }
      }
    },
    {
      name: 'tzion_check_whatsapp_queues',
      description: 'Verifica campanhas em execução/agendadas, logs pendentes e pesquisas NPS pendentes.',
      inputSchema: {
        type: 'object',
        properties: {}
      }
    }
  ];

  function getRequestOrigin(req: any): string {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'app.tzionterapias.com.br').split(',')[0].trim();
    return `${proto}://${host}`;
  }

  function getMcpOAuthSecret(): string {
    return (
      process.env.MCP_OAUTH_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      'tzion-mcp-oauth-fallback-secret-2026'
    );
  }

  function signMcpJwt(payload: Record<string, any>): string {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', getMcpOAuthSecret()).update(data).digest('base64url');
    return `${data}.${sig}`;
  }

  function verifyMcpJwt(token: string): Record<string, any> | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expected = crypto.createHmac('sha256', getMcpOAuthSecret()).update(data).digest('base64url');
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8'));
      if (parsed.exp && Date.now() > parsed.exp) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  async function verifyMcpToken(req: any): Promise<boolean> {
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const customToken = String(req.headers['x-mcp-token'] || '').trim();
    const provided = bearer || customToken;
    if (!provided) return false;

    if (process.env.MCP_API_TOKEN && provided === process.env.MCP_API_TOKEN) {
      return true;
    }

    let cfg: any = null;
    try {
      const { data } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'mcp_config')
        .maybeSingle();
      cfg = data?.value;
    } catch (_) {}

    if (cfg && cfg.enabled === false) {
      return false;
    }

    // 1. Token OAuth assinado (emitido pelo fluxo OAuth 2.1 + PKCE para o Claude)
    const oauthPayload = verifyMcpJwt(provided);
    if (oauthPayload && oauthPayload.typ === 'mcp_access') {
      return true;
    }

    // 2. Token estático configurado no painel
    if (cfg && cfg.token && cfg.token === provided) {
      return true;
    }

    return false;
  }

  async function executeMcpTool(name: string, args: Record<string, any>) {
    const jsonRes = (obj: any) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
    const errRes = (msg: string) => ({ content: [{ type: 'text', text: `Erro: ${msg}` }], isError: true });

    try {
      if (name === 'whatsapp_instance_status') {
        const cfg = await getEvolutionConfig();
        const instName = args.instanceName || cfg.instanceName || 'tzion';
        const [stateRes, infoRes] = await Promise.all([
          fetch(`${cfg.apiUrl}/instance/connectionState/${instName}`, { headers: { apikey: cfg.apiKey } }),
          fetch(`${cfg.apiUrl}/instance/fetchInstances?instanceName=${encodeURIComponent(instName)}`, { headers: { apikey: cfg.apiKey } })
        ]);
        const stateData = await stateRes.json().catch(() => ({}));
        const infoList = await infoRes.json().catch(() => []);
        const inst = Array.isArray(infoList) ? infoList[0] : infoList;
        return jsonRes({
          instance: instName,
          connectionState: stateData?.instance?.state || inst?.connectionStatus || 'unknown',
          ownerJid: inst?.ownerJid || null,
          profileName: inst?.profileName || null,
          disconnectionReasonCode: inst?.disconnectionReasonCode || null,
          disconnectionAt: inst?.disconnectionAt || null,
          disconnectionObject: inst?.disconnectionObject || null,
          counts: inst?._count || null
        });
      }

      if (name === 'whatsapp_get_qrcode') {
        const cfg = await getEvolutionConfig();
        const instName = args.instanceName || cfg.instanceName || 'tzion';
        const res = await fetch(`${cfg.apiUrl}/instance/connect/${instName}`, { headers: { apikey: cfg.apiKey } });
        const data = await res.json().catch(() => ({}));
        return jsonRes({ status: res.status, instance: instName, data });
      }

      if (name === 'whatsapp_restart_instance') {
        const cfg = await getEvolutionConfig();
        const instName = args.instanceName || cfg.instanceName || 'tzion';
        const res = await fetch(`${cfg.apiUrl}/instance/restart/${instName}`, {
          method: 'POST',
          headers: { apikey: cfg.apiKey }
        });
        const data = await res.json().catch(() => ({}));
        return jsonRes({ status: res.status, instance: instName, data });
      }

      if (name === 'whatsapp_send_message') {
        const cfg = await getEvolutionConfig();
        const instName = args.instanceName || cfg.instanceName || 'tzion';
        const clean = String(args.phone || '').replace(/\D/g, '').replace(/^0+/, '');
        if (!clean || !args.message) return errRes('phone e message são obrigatórios.');
        const waNumber = clean.startsWith('55') ? clean : `55${clean}`;
        const res = await fetch(`${cfg.apiUrl}/message/sendText/${instName}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: cfg.apiKey },
          body: JSON.stringify({ number: waNumber, text: String(args.message) })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return errRes(`Evolution API ${res.status}: ${JSON.stringify(data)}`);
        return jsonRes({ sent: true, to: waNumber, instance: instName, response: data });
      }

      if (name === 'tzion_list_appointments') {
        const startDate = String(args.start_date || '').trim();
        if (!startDate) return errRes('start_date é obrigatório.');
        const endDate = String(args.end_date || startDate).trim();
        let query = supabase
          .from('appointments')
          .select('id, start_time, end_time, type, status, session_category, session_number, is_room_rental, renter_name, renter_phone, package_id, patients(id, name, phone), therapists(id, name), rooms(id, name)')
          .gte('start_time', `${startDate}T00:00:00-03:00`)
          .lte('start_time', `${endDate}T23:59:59-03:00`)
          .order('start_time', { ascending: true });
        if (args.status) query = query.eq('status', String(args.status));
        const { data, error } = await query;
        if (error) return errRes(error.message);
        return jsonRes({ count: (data || []).length, appointments: data || [] });
      }

      if (name === 'tzion_search_patients') {
        const term = String(args.query || '').trim();
        if (!term) return errRes('query é obrigatório.');
        const limit = Math.min(30, Math.max(1, Number(args.limit) || 10));
        const { data, error } = await supabase
          .from('patients')
          .select('id, name, phone, cpf, status, therapist_id, patient_packages(id, status, total_sessions, used_sessions, services(name))')
          .or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (error) return errRes(error.message);
        return jsonRes({ count: (data || []).length, patients: data || [] });
      }

      if (name === 'tzion_list_contracts') {
        const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
        let query = supabase
          .from('patient_contracts')
          .select('id, patient_id, status, created_at, signed_at, signature_ip, patients(name, phone)')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (args.patient_id) query = query.eq('patient_id', String(args.patient_id));
        if (args.status) query = query.eq('status', String(args.status));
        const { data, error } = await query;
        if (error) return errRes(error.message);
        return jsonRes({ count: (data || []).length, contracts: data || [] });
      }

      if (name === 'tzion_check_whatsapp_queues') {
        const [campaignsRes, pendingLogsRes, npsRes] = await Promise.all([
          supabase
            .from('campaigns')
            .select('id, name, status, is_locked, scheduled_at, created_at')
            .or('status.in.(running,scheduled),is_locked.eq.true'),
          supabase.from('campaign_logs').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'completed').eq('nps_sent', false)
        ]);
        return jsonRes({
          active_or_locked_campaigns: campaignsRes.data || [],
          pending_campaign_logs_count: pendingLogsRes.count ?? 0,
          pending_nps_surveys_count: npsRes.count ?? 0
        });
      }

      return errRes(`Ferramenta desconhecida: ${name}`);
    } catch (err: any) {
      return errRes(err.message || 'Erro interno ao executar ferramenta MCP.');
    }
  }

  // --- OAUTH 2.1 / PKCE / DCR PARA CONECTOR PERSONALIZADO DO CLAUDE ---
  app.get(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/api/mcp"], (req, res) => {
    const origin = getRequestOrigin(req);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp:tools']
    });
  });

  app.get("/.well-known/oauth-authorization-server", (req, res) => {
    const origin = getRequestOrigin(req);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: ['mcp:tools']
    });
  });

  app.options(["/api/oauth/register", "/api/oauth/token", "/api/oauth/authorize"], (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
  });

  app.post("/api/oauth/register", (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const body = req.body || {};
    const clientId = `tzion_client_${crypto.randomBytes(12).toString('hex')}`;
    res.status(201).json({
      client_id: clientId,
      client_name: body.client_name || 'Claude Connector',
      redirect_uris: Array.isArray(body.redirect_uris) ? body.redirect_uris : [],
      grant_types: body.grant_types || ['authorization_code', 'refresh_token'],
      response_types: body.response_types || ['code'],
      token_endpoint_auth_method: 'none'
    });
  });

  app.post("/api/oauth/authorize", async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const authHeader = String(req.headers.authorization || '');
      const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!jwt) {
        return res.status(401).json({ error: 'Sessão de administrador não informada.' });
      }

      const { data: userRes, error: userErr } = await supabase.auth.getUser(jwt);
      if (userErr || !userRes?.user) {
        return res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, status, name')
        .eq('id', userRes.user.id)
        .maybeSingle();

      if (!profile || profile.role !== 'admin' || profile.status === 'inactive') {
        return res.status(403).json({ error: 'Apenas administradores ativos podem autorizar a conexão MCP.' });
      }

      const { client_id, redirect_uri, state, code_challenge, code_challenge_method, scope } = req.body || {};
      if (!redirect_uri) {
        return res.status(400).json({ error: 'redirect_uri é obrigatório.' });
      }

      const code = signMcpJwt({
        typ: 'mcp_code',
        client_id: client_id || '',
        redirect_uri,
        code_challenge: code_challenge || '',
        code_challenge_method: code_challenge_method || 'S256',
        scope: scope || 'mcp:tools',
        sub: userRes.user.id,
        email: userRes.user.email || '',
        exp: Date.now() + 5 * 60 * 1000
      });

      const target = new URL(redirect_uri);
      target.searchParams.set('code', code);
      if (state) target.searchParams.set('state', String(state));

      return res.json({ redirectTo: target.toString() });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Erro ao autorizar OAuth.' });
    }
  });

  app.post("/api/oauth/token", (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const body = req.body || {};
    const grantType = String(body.grant_type || '');

    if (grantType === 'authorization_code') {
      const codePayload = verifyMcpJwt(String(body.code || ''));
      if (!codePayload || codePayload.typ !== 'mcp_code') {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code inválido ou expirado.' });
      }

      if (codePayload.redirect_uri && body.redirect_uri && codePayload.redirect_uri !== body.redirect_uri) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'redirect_uri não confere.' });
      }

      if (codePayload.code_challenge) {
        const verifier = String(body.code_verifier || '');
        if (!verifier) {
          return res.status(400).json({ error: 'invalid_grant', error_description: 'code_verifier ausente.' });
        }
        const computed = crypto.createHash('sha256').update(verifier).digest('base64url');
        if (computed !== codePayload.code_challenge) {
          return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE code_verifier inválido.' });
        }
      }

      const accessToken = signMcpJwt({
        typ: 'mcp_access',
        sub: codePayload.sub,
        email: codePayload.email,
        scope: codePayload.scope || 'mcp:tools',
        exp: Date.now() + 24 * 60 * 60 * 1000
      });
      const refreshToken = signMcpJwt({
        typ: 'mcp_refresh',
        sub: codePayload.sub,
        email: codePayload.email,
        scope: codePayload.scope || 'mcp:tools',
        exp: Date.now() + 30 * 24 * 60 * 60 * 1000
      });

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 86400,
        refresh_token: refreshToken,
        scope: codePayload.scope || 'mcp:tools'
      });
    }

    if (grantType === 'refresh_token') {
      const refPayload = verifyMcpJwt(String(body.refresh_token || ''));
      if (!refPayload || refPayload.typ !== 'mcp_refresh') {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token inválido ou expirado.' });
      }

      const accessToken = signMcpJwt({
        typ: 'mcp_access',
        sub: refPayload.sub,
        email: refPayload.email,
        scope: refPayload.scope || 'mcp:tools',
        exp: Date.now() + 24 * 60 * 60 * 1000
      });

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 86400,
        refresh_token: body.refresh_token,
        scope: refPayload.scope || 'mcp:tools'
      });
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  });

  app.options("/api/mcp", (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-mcp-token, mcp-protocol-version');
    res.status(204).end();
  });

  app.get("/api/mcp", async (req, res) => {
    const origin = getRequestOrigin(req);
    res.setHeader('Access-Control-Allow-Origin', '*');
    const authorized = await verifyMcpToken(req);
    if (!authorized) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`);
      return res.status(401).json({
        error: 'unauthorized',
        message: 'OAuth 2.1 ou Bearer token obrigatório.',
        resource_metadata: `${origin}/.well-known/oauth-protected-resource`
      });
    }
    res.json({
      name: 'tzion-terapias-remote',
      version: '1.0.0',
      protocol: 'mcp-jsonrpc-2.0',
      status: 'ready',
      auth: 'OAuth 2.1 + PKCE / Bearer token'
    });
  });

  app.post("/api/mcp", async (req, res) => {
    const origin = getRequestOrigin(req);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-mcp-token, mcp-protocol-version');

    const authorized = await verifyMcpToken(req);
    if (!authorized) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`);
      return res.status(401).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32001, message: 'Unauthorized: Autenticação OAuth ou Token MCP necessário.' }
      });
    }

    const { id = null, method, params = {} } = req.body || {};

    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'tzion-terapias-remote', version: '1.0.0' }
        }
      });
    }

    if (method === 'notifications/initialized') {
      return res.status(202).end();
    }

    if (method === 'ping') {
      return res.json({ jsonrpc: '2.0', id, result: {} });
    }

    if (method === 'tools/list') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_REMOTE_TOOLS }
      });
    }

    if (method === 'tools/call') {
      const result = await executeMcpTool(String(params.name || ''), params.arguments || {});
      return res.json({ jsonrpc: '2.0', id, result });
    }

    return res.status(400).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    });
  });

  // --- SECURE CRON ENDPOINTS FOR SERVERLESS DEPLOYMENTS ---
  const isAuthorizedCron = (req: any): boolean => {
    const isVercelCron = req.headers['x-vercel-cron'] === '1' || req.headers['user-agent'] === 'vercel-cron/1.0';
    if (isVercelCron) return true;
    const authHeader = req.headers.authorization;
    const cronKey = req.query.key || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
    const expectedKey = process.env.CRON_SECRET || process.env.VITE_EVOLUTION_GLOBAL_KEY || "tzion-cron-secret";
    return Boolean(cronKey && cronKey === expectedKey);
  };

  app.get("/api/cron/campaigns", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Campaigns cycle triggered.");
      const limitMs = Number(req.query.limit) || 8000;
      const result = await runCampaignCycleSingle(limitMs);
      res.json(result);
    } catch (err: any) {
      console.error("[CRON] Error in campaigns route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/reminders", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Daily Reminders / Birthdays triggered.");
      await runDailyRemindersBackend();
      await runDailyBirthdaysBackend();
      res.json({ success: true, message: "Reminders and Birthdays executed." });
    } catch (err: any) {
      console.error("[CRON] Error in reminders route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/retention", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Daily Retention check triggered.");
      await runDailyRetentionBackend();
      res.json({ success: true, message: "Retention check executed." });
    } catch (err: any) {
      console.error("[CRON] Error in retention route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/nps", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] NPS surveys dispatch triggered.");
      await runNpsSurveyBackend();
      res.json({ success: true, message: "NPS surveys execution complete." });
    } catch (err: any) {
      console.error("[CRON] Error in NPS route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/finance", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Financial sync triggered.");
      const result = await executeFinancialSync();
      res.json({ success: true, result });
    } catch (err: any) {
      console.error("[CRON] Error in financial sync route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/tickets", async (req, res) => {
    try {
      if (!isAuthorizedCron(req)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Ticket Cleanup triggered.");
      await runTicketCleanupBackend();
      res.json({ success: true, message: "Ticket cleanup executed." });
    } catch (err: any) {
      console.error("[CRON] Error in tickets cleanup route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/cron/all", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const cronKey = req.query.key || (authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : null);
      const expectedKey = process.env.CRON_SECRET || process.env.VITE_EVOLUTION_GLOBAL_KEY || "tzion-cron-secret";
      
      if (!cronKey || cronKey !== expectedKey) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      console.log("[CRON] Running all workers in sequence...");
      const campaignRes = await runCampaignCycleSingle(8000);
      
      await runNpsSurveyBackend();
      await runTicketCleanupBackend();
      const financeRes = await executeFinancialSync();

      const now = new Date();
      // Obter a hora atual em Brasília (America/Sao_Paulo) para evitar problemas com fuso horário do servidor
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        hour: 'numeric',
        hour12: false
      });
      const currentHour = Number(formatter.format(now));
      let remindersRan = false;
      let retentionRan = false;

      if (currentHour >= 9 && currentHour < 10) {
        const state = getReminderState();
        const todayStr = now.toDateString();

        if (state.last_reminder_run !== todayStr) {
          await runDailyRemindersBackend();
          state.last_reminder_run = todayStr;
          remindersRan = true;
        }
        if (state.last_birthday_run !== todayStr) {
          await runDailyBirthdaysBackend();
          state.last_birthday_run = todayStr;
          remindersRan = true;
        }
        if (state.last_retention_run !== todayStr) {
          await runDailyRetentionBackend();
          state.last_retention_run = todayStr;
          retentionRan = true;
        }
        
        if (remindersRan || retentionRan) {
          saveReminderState(state);
        }
      }

      res.json({
        success: true,
        campaigns: campaignRes,
        finance: financeRes,
        remindersExecuted: remindersRan,
        retentionExecuted: retentionRan
      });
    } catch (err: any) {
      console.error("[CRON] Error in cron all route:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // --- VITE MIDDLEWARE ---
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: ".", // Use relative root
      server: { middlewareMode: true },
      appType: "custom",
    });
    
    app.use(vite.middlewares);

    app.get("*", async (req, res, next) => {
      const url = req.originalUrl;
      
      // Skip API and files with extensions
      if (url.startsWith('/api') || url.includes('.')) {
        return next();
      }

      try {
        // Use relative path for template
        let template = fs.readFileSync("./index.html", "utf-8");
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(root, "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Start the background workers and listen only when not running on Vercel
  if (!process.env.VERCEL) {
    startCampaignWorker();
    startRemindersWorker();
    startNpsWorker();
    startFinancialSyncWorker();
    startTicketCleanupWorker();
    startRetentionWorker();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  }
}

export async function runCampaignCycleSingle(limitMs: number = 8000) {
  const isProduction = true;
  const apiKey = process.env.VITE_EVOLUTION_GLOBAL_KEY || DEFAULT_EVOLUTION_GLOBAL_KEY;
  const apiUrl = process.env.VITE_EVOLUTION_API_URL || DEFAULT_EVOLUTION_API_URL;
  const instance = process.env.VITE_EVOLUTION_INSTANCE_NAME || DEFAULT_EVOLUTION_INSTANCE_NAME;

  const startTime = Date.now();
  let processedCount = 0;

  try {
    // 1. Fetch campaigns that are in 'running' or 'scheduled' status
    const { data: activeCampaigns, error: campaignsErr } = await supabase
      .from('campaigns')
      .select('*')
      .in('status', ['running', 'scheduled']);

    if (campaignsErr) {
      console.error("[WORKER] Error fetching active campaigns:", campaignsErr);
      return { success: false, error: campaignsErr.message, processed: 0 };
    }

    if (!activeCampaigns || activeCampaigns.length === 0) {
      return { success: true, processed: 0 };
    }

    for (const campaign of activeCampaigns) {
      // If scheduled, check if it's time to run
      if (campaign.status === 'scheduled') {
        if (!campaign.scheduled_at) continue;
        const scheduledTime = new Date(campaign.scheduled_at).getTime();
        if (Date.now() < scheduledTime) {
          continue; // Not time yet
        }
        // Promote scheduled to running
        await supabase
          .from('campaigns')
          .update({ status: 'running', scheduled_at: null })
          .eq('id', campaign.id);
        campaign.status = 'running';
      }

      while (Date.now() - startTime < limitMs) {
        // Acquire lock to prevent double dispatch / concurrency race condition
        const { data: lockedCampaigns } = await supabase
          .from('campaigns')
          .update({ is_locked: true })
          .eq('id', campaign.id)
          .eq('is_locked', false)
          .select();

        if (!lockedCampaigns || lockedCampaigns.length === 0) {
          // Already locked by another worker instance or processing cycle
          break;
        }

        let hasPendingContacts = true;

        try {
          // 2. Check delay constraints by querying the last sent campaign log
          const { data: lastLog, error: lastLogErr } = await supabase
            .from('campaign_logs')
            .select('sent_at')
            .eq('campaign_id', campaign.id)
            .neq('status', 'pending')
            .order('sent_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (lastLogErr) {
            console.error(`[WORKER] Error querying last log for campaign ${campaign.id}:`, lastLogErr);
            break;
          }

          if (lastLog && lastLog.sent_at) {
            const lastSentTime = new Date(lastLog.sent_at).getTime();
            const nextAllowedTime = lastSentTime + (campaign.delay_seconds * 1000);
            if (Date.now() < nextAllowedTime) {
              break; // Not enough time has passed yet, stop processing this campaign for now
            }
          }

          // 3. Fetch the next pending contact log
          const { data: nextLog, error: nextLogErr } = await supabase
            .from('campaign_logs')
            .select('id, patient_id, patient_phone')
            .eq('campaign_id', campaign.id)
            .eq('status', 'pending')
            .order('created_at', { ascending: true }) // First-In-First-Out
            .limit(1)
            .maybeSingle();

          if (nextLogErr) {
            console.error(`[WORKER] Error querying next log for campaign ${campaign.id}:`, nextLogErr);
            break;
          }

          if (!nextLog) {
            // All contacts sent! Mark campaign as completed.
            console.log(`[WORKER] Campaign "${campaign.name}" has completed sending to all contacts.`);
            await supabase
              .from('campaigns')
              .update({ status: 'completed' })
              .eq('id', campaign.id);
            hasPendingContacts = false;
            break;
          }

          console.log(`[WORKER] Preparing to send message to ${nextLog.patient_phone} for campaign "${campaign.name}"`);

          // 4. Download attachment media if available
          let mediaAttachment: { base64: string; mimeType: string; fileName: string } | null = null;
          if (campaign.attachment_url) {
            try {
              console.log(`[WORKER] Downloading attachment from URL: ${campaign.attachment_url}`);
              const fileRes = await fetch(campaign.attachment_url);
              if (fileRes.ok) {
                const contentType = fileRes.headers.get('content-type') || 'application/octet-stream';
                const fileBuffer = await fileRes.arrayBuffer();
                const base64Data = Buffer.from(fileBuffer).toString('base64');
                const fileName = campaign.attachment_url.split('/').pop() || 'anexo';
                
                mediaAttachment = {
                  base64: base64Data,
                  mimeType: contentType,
                  fileName: fileName
                };
                console.log(`[WORKER] Downloaded attachment successfully. Size: ${fileBuffer.byteLength} bytes.`);
              } else {
                console.error(`[WORKER] Failed to download attachment: status ${fileRes.status}`);
              }
            } catch (fileErr) {
              console.error("[WORKER] Error downloading/converting attachment:", fileErr);
            }
          }

          // 5. Send message using the Evolution API (similar to src/lib/whatsapp.ts)
          let success = false;
          let finalStatus = 'failed';
          let errorMessage: string | null = null;

          if (isProduction && nextLog.patient_phone) {
            const cleanPhone = String(nextLog.patient_phone).replace(/\D/g, '');
            const waNumber = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;

            try {
              let endpoint = `${apiUrl}/message/sendText/${instance}`;
              let body: any = {
                number: waNumber,
                text: campaign.message,
                options: { delay: 1200, presence: 'composing' }
              };

              if (mediaAttachment) {
                endpoint = `${apiUrl}/message/sendMedia/${instance}`;
                let mediaType = 'document';
                if (mediaAttachment.mimeType.startsWith('image/')) mediaType = 'image';
                else if (mediaAttachment.mimeType.startsWith('video/')) mediaType = 'video';
                else if (mediaAttachment.mimeType.startsWith('audio/')) mediaType = 'audio';

                body = {
                  number: waNumber,
                  options: { delay: 1200, presence: 'composing' },
                  mediatype: mediaType,
                  mimetype: mediaAttachment.mimeType,
                  caption: campaign.message,
                  media: mediaAttachment.base64,
                  fileName: mediaAttachment.fileName
                };
              }

              const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'apikey': apiKey
                },
                body: JSON.stringify(body)
              });

              if (response.ok) {
                success = true;
                finalStatus = 'sent';
                console.log(`[WORKER] Successfully sent to ${waNumber}.`);
              } else {
                const errBody = await response.text();
                console.error(`[WORKER] Failed to send message to ${waNumber}. Status: ${response.status}. Error:`, errBody);
                errorMessage = `Status ${response.status}: ${errBody.substring(0, 150)}`;
              }
            } catch (err: any) {
              console.error(`[WORKER] Network error sending message to ${waNumber}:`, err);
              errorMessage = err.message || 'Network connection error';
            }
          } else {
            // Dev mock environment
            console.log(`[WORKER][MOCK] Sent message to ${nextLog.patient_phone}. Msg: "${campaign.message}"`);
            success = true;
            finalStatus = 'test_sent';
          }

          // 6. Update campaign log status
          await supabase
            .from('campaign_logs')
            .update({
              status: success ? 'sent' : 'failed',
              error_message: errorMessage,
              sent_at: new Date().toISOString()
            })
            .eq('id', nextLog.id);

          // 7. Insert entry into communications_log
          await supabase.from('communications_log').insert([{
            patient_id: nextLog.patient_id,
            type: 'whatsapp',
            trigger_event: 'marketing_campaign',
            status: finalStatus,
            content: campaign.attachment_url ? `[Anexo Enviado] ${campaign.message}` : campaign.message
          }]);

          // 8. Recalculate campaign sent_contacts count
          const { data: sentCountRes } = await supabase
            .from('campaign_logs')
            .select('id')
            .eq('campaign_id', campaign.id)
            .eq('status', 'sent');

          const totalSent = sentCountRes?.length || 0;
          await supabase
            .from('campaigns')
            .update({ sent_contacts: totalSent })
            .eq('id', campaign.id);

          processedCount++;
        } finally {
          // Always release lock when this campaign iteration finishes
          await supabase
            .from('campaigns')
            .update({ is_locked: false })
            .eq('id', campaign.id);
        }

        if (hasPendingContacts) {
          const elapsed = Date.now() - startTime;
          const delayMs = campaign.delay_seconds * 1000;
          if (elapsed + delayMs > limitMs) {
            break; // Not enough time left in this run for the delay
          }
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      }
    }
    return { success: true, processed: processedCount };
  } catch (err: any) {
    console.error("[WORKER] Fatal error in campaign worker processing cycle:", err);
    return { success: false, error: err.message, processed: processedCount };
  }
}

async function startCampaignWorker() {
  console.log("[WORKER] Campaign Worker initialized.");

  setInterval(async () => {
    try {
      await runCampaignCycleSingle(4000);
    } catch (err) {
      console.error("[WORKER] Error in campaign worker interval:", err);
    }
  }, 5000);
}

function getReminderState() {
  const scratchDir = path.join(process.cwd(), 'scratch');
  if (!fs.existsSync(scratchDir)) {
    try {
      fs.mkdirSync(scratchDir, { recursive: true });
    } catch (e) {
      console.error("[REMINDERS] Failed to create scratch folder:", e);
    }
  }
  const filePath = path.join(scratchDir, 'reminders_state.json');
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (e) {
    console.error("[REMINDERS] Error reading reminder state:", e);
  }
  return { last_reminder_run: "", last_birthday_run: "", last_retention_run: "" };
}

function saveReminderState(state: any) {
  const scratchDir = path.join(process.cwd(), 'scratch');
  const filePath = path.join(scratchDir, 'reminders_state.json');
  try {
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error("[REMINDERS] Error saving reminder state:", e);
  }
}

async function startRemindersWorker() {
  console.log("[WORKER][REMINDERS] Reminders Worker initialized.");

  setInterval(async () => {
    try {
      const now = new Date();
      // Obter a hora atual em Brasília (America/Sao_Paulo)
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        hour: 'numeric',
        hour12: false
      });
      const currentHour = Number(formatter.format(now));

      // Envia os lembretes entre as 9h e 10h da manhã (Horário de Brasília)
      if (currentHour >= 9 && currentHour < 10) {
        const state = getReminderState();
        const todayStr = now.toDateString();

        if (state.last_reminder_run !== todayStr) {
          console.log("[WORKER][REMINDERS] Running daily appointment reminders...");
          await runDailyRemindersBackend();
          state.last_reminder_run = todayStr;
          saveReminderState(state);
        }

        if (state.last_birthday_run !== todayStr) {
          console.log("[WORKER][REMINDERS] Running daily birthdays...");
          await runDailyBirthdaysBackend();
          state.last_birthday_run = todayStr;
          saveReminderState(state);
        }
      }
    } catch (err) {
      console.error("[WORKER][REMINDERS] Error in reminders worker interval:", err);
    }
  }, 15 * 60 * 1000);
}

async function runDailyRemindersBackend() {
  try {
    const { data: setts } = await supabase.from('settings').select('value').eq('key', 'notifications').maybeSingle();
    const config = setts?.value || {};

    if (config.sessionReminders === false) {
      console.log('[WORKER][REMINDERS] Lembretes de sessão desativados nas configurações globais. Abortando execução.');
      return;
    }

    // Buscar agendamentos para o dia seguinte considerando o fuso horário de Brasília (America/Sao_Paulo)
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    // Obtém a data de amanhã em Brasília
    const tomorrowDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowStr = formatter.format(tomorrowDate);

    // Obtém o dia seguinte a amanhã em Brasília
    const dayAfterDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    const dayAfterStr = formatter.format(dayAfterDate);

    // Meia-noite de amanhã e do dia seguinte em Brasília (UTC-3 -> 03:00 UTC)
    const startOfTomorrow = `${tomorrowStr}T03:00:00.000Z`;
    const startOfDayAfter = `${dayAfterStr}T03:00:00.000Z`;

    // Início de hoje em Brasília (para deduplicação estrita de envios)
    const todayBRT = formatter.format(now);
    const startOfTodayUTC = `${todayBRT}T03:00:00.000Z`;

    const { data: appointments, error } = await supabase
      .from('appointments')
      .select('*, patients(id, phone, name), therapists(name, phone), rooms(name)')
      .gte('start_time', startOfTomorrow)
      .lt('start_time', startOfDayAfter)
      .eq('status', 'scheduled');

    if (error) {
      console.error('[WORKER][REMINDERS] Error fetching appointments:', error);
      return;
    }

    const reminderTpl = config.sessionReminderMessage || 'Olá, {{nome}}! 🌟\n\nPassando para lembrar do seu agendamento:\n📅 *Data:* {{data}}\n⏰ *Horário:* {{horario}}\n👤 *Terapeuta:* {{terapeuta}}\n📍 *Modalidade:* {{modalidade}}\n📍 *Local:* {{local}}\n\nConfirma sua presença? Responda com SIM ou NÃO.';

    let clinicAddress = 'Av. Marginal Neblina, Neblina Shopping, 2º andar';
    try {
      const { data: clinicProfileSett } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'clinic_profile')
        .maybeSingle();
      if (clinicProfileSett?.value?.address && clinicProfileSett.value.address.trim() !== '') {
        clinicAddress = clinicProfileSett.value.address.trim();
      }
    } catch (err) {
      console.error('[WORKER][REMINDERS] Erro ao buscar endereço da clínica:', err);
    }

    if (appointments && appointments.length > 0) {
      console.log(`[WORKER][REMINDERS] Found ${appointments.length} appointments for tomorrow.`);
      for (const app of appointments) {
        const time = new Date(app.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
        const date = new Date(app.start_time).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
        const modality = app.type || 'Presencial';
        const roomName = app.rooms?.name || '';
        const local = buildAppointmentLocationText(modality, clinicAddress, roomName, app.meet_link);

        // Lembrete para Locação de Sala (Terceiro)
        if (app.is_room_rental && app.renter_phone) {
          const renterName = app.renter_name || 'Cliente';
          const { data: existingRentalLog } = await supabase
            .from('communications_log')
            .select('id')
            .eq('trigger_event', 'room_rental_reminder')
            .ilike('content', `%${renterName}%`)
            .gte('created_at', startOfTodayUTC)
            .limit(1);

          if (!existingRentalLog || existingRentalLog.length === 0) {
            const msgRental = `Olá, *${renterName.split(' ')[0]}*! 🔑\n\nLembrete da sua locação de sala na *Clínica Tzion Terapias*:\n\n📅 *Data:* ${date}\n⏰ *Horário:* ${time}\n📍 *Local:* ${local}\n\nTe esperamos! 💙`;
            await sendWhatsAppBackend(null, app.renter_phone, msgRental, 'room_rental_reminder');
          }
          continue;
        }

        const patientName = app.patients?.name || 'Paciente';
        const therapistName = app.therapists?.name || 'seu terapeuta';

        // Lembrete para o Paciente com deduplicação
        if (app.patients?.phone && app.patients.id) {
          const { data: existingPatientLog } = await supabase
            .from('communications_log')
            .select('id')
            .eq('patient_id', app.patients.id)
            .eq('trigger_event', 'appointment_reminder')
            .gte('created_at', startOfTodayUTC)
            .limit(1);

          if (!existingPatientLog || existingPatientLog.length === 0) {
            const msgPatient = formatReminderTemplate(reminderTpl, {
              nome: patientName,
              data: date,
              horario: time,
              modalidade: modality,
              terapeuta: therapistName,
              local: local,
              sala: roomName,
              link: app.meet_link
            });

            await sendWhatsAppBackend(app.patients.id, app.patients.phone, msgPatient, 'appointment_reminder');
          } else {
            console.log(`[WORKER][REMINDERS] Lembrete já enviado hoje para o paciente ${app.patients.name}. Pulando.`);
          }
        }

        // Lembrete para o Terapeuta com deduplicação
        if (app.therapists?.phone && app.patients?.name) {
          const { data: existingTherapistLog } = await supabase
            .from('communications_log')
            .select('id')
            .eq('trigger_event', 'appointment_reminder_therapist')
            .ilike('content', `%${app.patients.name}%`)
            .gte('created_at', startOfTodayUTC)
            .limit(1);

          if (!existingTherapistLog || existingTherapistLog.length === 0) {
            const defaultTherapistTpl = 'Olá, {{terapeuta}}! 📅\n\nLembrete de Agenda na *Clínica Tzion Terapias*:\n👤 *Paciente:* {{nome}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{horario}}\n📍 *Modalidade:* {{modalidade}}\n📍 *Local:* {{local}}\n\nBom atendimento! 💙';
            const therapistTpl = config.sessionReminderMessageTherapist || defaultTherapistTpl;
            const msgTherapist = formatReminderTemplate(therapistTpl, {
              nome: patientName,
              data: date,
              horario: time,
              modalidade: modality,
              terapeuta: therapistName,
              local: local,
              sala: roomName,
              link: app.meet_link
            });
            await sendWhatsAppBackend(null, app.therapists.phone, msgTherapist, 'appointment_reminder_therapist');
          } else {
            console.log(`[WORKER][REMINDERS] Lembrete para terapeuta sobre paciente ${app.patients.name} já enviado hoje. Pulando.`);
          }
        }
      }
    }
  } catch (err) {
    console.error('[WORKER][REMINDERS] Error running daily reminders:', err);
  }
}

async function runDailyBirthdaysBackend() {
  try {
    const { data: setts } = await supabase.from('settings').select('value').eq('key', 'notifications').maybeSingle();
    const config = setts?.value || { 
      birthdayReminder: true, 
      birthdayMessage: 'Olá, {{nome}}! 🎂✨\nA equipe da Tzion Terapias deseja um feliz aniversário! Que este novo ano seja repleto de evolução, paz e conquistas. Parabéns!' 
    };

    if (config.birthdayReminder === false) {
      console.log('[WORKER][REMINDERS] Lembretes de aniversário desativados nas configurações globais.');
      return;
    }

    const { data: patients, error } = await supabase
      .from('patients')
      .select('id, name, phone, birth_date')
      .eq('status', 'Ativo')
      .not('birth_date', 'is', null);

    if (error) {
      console.error('[WORKER][REMINDERS] Error fetching birthdays:', error);
      return;
    }

    const todayBRT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const startOfTodayUTC = `${todayBRT}T03:00:00.000Z`;
    const [, currentMonth, currentDay] = todayBRT.split('-').map(Number);

    if (patients && patients.length > 0) {
      for (const p of patients) {
        if (!p.birth_date) continue;
        const [, birthMonth, birthDay] = p.birth_date.split('-').map(Number);
        
        if (birthMonth === currentMonth && birthDay === currentDay) {
          if (p.phone) {
            // Deduplicação no banco: verifica se já enviou parabéns hoje
            const { data: existingBday } = await supabase
              .from('communications_log')
              .select('id')
              .eq('patient_id', p.id)
              .eq('trigger_event', 'birthday_wishes')
              .gte('created_at', startOfTodayUTC)
              .limit(1);

            if (!existingBday || existingBday.length === 0) {
              const msg = (config.birthdayMessage || 'Olá, {{nome}}! 🎂✨\nA equipe da Tzion Terapias deseja um feliz aniversário! Que este novo ano seja repleto de evolução, paz e conquistas. Parabéns!')
                .replace(/\{\{\s*(nome|nome_paciente|paciente)\s*\}\}/gi, p.name || 'Paciente');
              await sendWhatsAppBackend(p.id, p.phone, msg, 'birthday_wishes');
            } else {
              console.log(`[WORKER][REMINDERS] Aniversário já enviado hoje para o paciente ${p.name}. Pulando.`);
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('[WORKER][REMINDERS] Error running daily birthdays:', err);
  }
}

async function runDailyRetentionBackend() {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const dateStart = new Date(thirtyDaysAgo);
    dateStart.setHours(0, 0, 0, 0);
    const dateEnd = new Date(thirtyDaysAgo);
    dateEnd.setHours(23, 59, 59, 999);

    // 1. Buscar todos os pacientes ativos
    const { data: patients, error: patientErr } = await supabase
      .from('patients')
      .select('id, name, phone')
      .eq('status', 'Ativo');

    if (patientErr || !patients) {
      console.error('[WORKER][RETENTION] Error fetching active patients:', patientErr);
      return;
    }

    const nowIso = new Date().toISOString();

    for (const patient of patients) {
      // 2. Verificar se tem consultas futuras agendadas
      const { data: futureAppts, error: futureErr } = await supabase
        .from('appointments')
        .select('id')
        .eq('patient_id', patient.id)
        .neq('status', 'cancelled')
        .gt('start_time', nowIso)
        .limit(1);

      if (futureErr || (futureAppts && futureAppts.length > 0)) {
        continue; // Tem consulta agendada no futuro, não está inativo
      }

      // 3. Verificar se a última consulta finalizada/realizada foi há exatamente 30 dias
      const { data: lastAppt, error: lastErr } = await supabase
        .from('appointments')
        .select('start_time')
        .eq('patient_id', patient.id)
        .eq('status', 'completed')
        .order('start_time', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastErr) continue;

      let isInactive30Days = false;

      if (lastAppt && lastAppt.start_time) {
        const apptDate = new Date(lastAppt.start_time);
        if (apptDate >= dateStart && apptDate <= dateEnd) {
          isInactive30Days = true;
        }
      } else {
        // Se nunca teve consulta, verificar se o último pacote terminou há 30 dias (usados == totais)
        const { data: lastPackage, error: pkgErr } = await supabase
          .from('patient_packages')
          .select('updated_at')
          .eq('patient_id', patient.id)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!pkgErr && lastPackage && lastPackage.updated_at) {
          const pkgDate = new Date(lastPackage.updated_at);
          if (pkgDate >= dateStart && pkgDate <= dateEnd) {
            isInactive30Days = true;
          }
        }
      }

      if (isInactive30Days && patient.phone) {
        // Deduplicação: não reenviar retenção se já foi enviada nos últimos 25 dias
        const twentyFiveDaysAgo = new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString();
        const { data: existingRetention } = await supabase
          .from('communications_log')
          .select('id')
          .eq('patient_id', patient.id)
          .eq('trigger_event', 'retention_reminder')
          .gte('created_at', twentyFiveDaysAgo)
          .limit(1);

        if (existingRetention && existingRetention.length > 0) {
          continue;
        }

        const firstName = patient.name.split(' ')[0];
        const msg = `Olá, *${firstName}*! ✨\n\nHá algum tempo não nos vemos na Tzion Terapias. Como você está se sentindo?\n\nPassando para lembrar da importância de manter a constância no seu processo terapêutico e autocuidado. Que tal agendar a sua próxima sessão de retorno?\n\nEntre em contato conosco para escolher um horário. Esperamos você! 💙`;
        console.log(`[WORKER][RETENTION] Sending retention message to patient ${patient.name} (${patient.phone})`);
        await sendWhatsAppBackend(patient.id, patient.phone, msg, 'retention_reminder');
      }
    }
  } catch (err) {
    console.error('[WORKER][RETENTION] Error running daily retention worker:', err);
  }
}

async function startRetentionWorker() {
  console.log("[WORKER][RETENTION] Retention Worker initialized.");

  setInterval(async () => {
    try {
      const now = new Date();
      // Obter a hora atual em Brasília (America/Sao_Paulo)
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        hour: 'numeric',
        hour12: false
      });
      const currentHour = Number(formatter.format(now));

      // Envia os lembretes de retenção entre as 9h e 10h da manhã (Horário de Brasília)
      if (currentHour >= 9 && currentHour < 10) {
        const state = getReminderState();
        const todayStr = now.toDateString();

        if (state.last_retention_run !== todayStr) {
          console.log("[WORKER][RETENTION] Running daily retention check...");
          await runDailyRetentionBackend();
          state.last_retention_run = todayStr;
          saveReminderState(state);
        }
      }
    } catch (err) {
      console.error("[WORKER][RETENTION] Error in retention worker interval:", err);
    }
  }, 15 * 60 * 1000);
}

async function sendWhatsAppBackend(patientId: string | null, phone: string, message: string, triggerEvent: string) {
  const isProduction = true;
  const config = await getEvolutionConfig();
  const apiKey = config.apiKey;
  const apiUrl = config.apiUrl;
  const instance = config.instanceName;

  let status = 'failed';

  if (isProduction && phone) {
    let cleanPhone = String(phone).replace(/\D/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = cleanPhone.replace(/^0+/, '');
    }
    const waNumber = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;

    try {
      const response = await fetch(`${apiUrl}/message/sendText/${instance}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': apiKey
        },
        body: JSON.stringify({
          number: waNumber,
          text: message,
          options: { delay: 1200, presence: 'composing' }
        })
      });

      if (response.ok) {
        status = 'sent';
      }
    } catch (err) {
      console.error('[WORKER][REMINDERS] Error sending WhatsApp:', err);
    }
  } else {
    console.log(`[WORKER][REMINDERS][MOCK] To: ${phone} | Msg: ${message}`);
    status = 'test_sent';
  }

  await supabase.from('communications_log').insert([{
    patient_id: patientId,
    type: 'whatsapp',
    trigger_event: triggerEvent,
    status: status,
    recipient_phone: phone,
    content: message
  }]);
}

async function activatePendingPackagesForPatient(patientId: string) {
  console.log(`[ACTIVATION] Activating pending packages for patient ${patientId}...`);
  
  const { data: activatedPackages, error: pkgError } = await supabase
    .from('patient_packages')
    .update({ status: 'active' })
    .eq('patient_id', patientId)
    .eq('status', 'pending')
    .select();

  if (pkgError) {
    console.error(`[ACTIVATION] Error activating packages for patient ${patientId}:`, pkgError);
    return;
  }

  if (!activatedPackages || activatedPackages.length === 0) {
    console.log(`[ACTIVATION] No pending packages activated for patient ${patientId}.`);
    return;
  }

  console.log(`[ACTIVATION] Activated ${activatedPackages.length} package(s) for patient ${patientId}.`);

  const { data: patient, error: patientErr } = await supabase
    .from('patients')
    .select('*')
    .eq('id', patientId)
    .single();

  if (patientErr || !patient) {
    console.error(`[ACTIVATION] Patient ${patientId} not found to generate contract.`);
    return;
  }

  for (const pkg of activatedPackages) {
    const { data: service, error: serviceErr } = await supabase
      .from('services')
      .select('*')
      .eq('id', pkg.service_id)
      .single();

    if (serviceErr || !service) {
      console.error(`[ACTIVATION] Service ${pkg.service_id} not found for package.`);
      continue;
    }

    if (service.type === 'pacote') {
      try {
        console.log(`[ACTIVATION] Service is 'pacote'. Creating contract for patient ${patient.name}...`);
        
        const { data: setts } = await supabase
          .from('settings')
          .select('value')
          .eq('key', 'contract_template')
          .maybeSingle();

        const rawTpl = setts?.value || DEFAULT_CONTRACT_TEMPLATE;

        let therapistData: any = null;
        if (patient.therapist_id) {
          const { data: th } = await supabase
            .from('therapists')
            .select('name, professional_registration')
            .eq('id', patient.therapist_id)
            .maybeSingle();
          if (th) therapistData = th;
        }

        const filledContent = fillContractTemplate(rawTpl, {
          patient,
          package: {
            ...pkg,
            total_sessions: service.sessions || pkg.total_sessions || 8,
            price: pkg.price || service.price || 0,
            service_name: service.name || 'Pacote de Sessões Terapêuticas'
          },
          therapist: therapistData || {
            name: 'Marcos Dany Teixeira Magalhães',
            professional_registration: 'CRTH-BR 6793'
          }
        });

        const { data: contract, error: contractErr } = await supabase
          .from('patient_contracts')
          .insert({
            patient_id: patient.id,
            content: filledContent,
            status: 'pending',
          })
          .select()
          .single();

        if (contractErr) {
          console.error(`[ACTIVATION] Error inserting contract for patient ${patient.id}:`, contractErr);
          continue;
        }

        if (contract && patient.phone) {
          const firstName = patient.name.split(' ')[0];
          const siteUrl = await getSystemBaseUrlBackend();
          const link = `${siteUrl}/contrato/${contract.id}`;
          const msg = `Olá, *${firstName}*! ✨\n\nSeu pacote foi iniciado! Por favor, assine o termo de serviço:\n\n🔗 ${link}\n\nQualquer dúvida, estamos à disposição! 💙`;
          
          console.log(`[ACTIVATION] Sending contract WhatsApp message to ${patient.phone}...`);
          await sendWhatsAppBackend(patient.id, patient.phone, msg, 'contract_sent');
        }
      } catch (err) {
        console.error('[ACTIVATION] Error in contract generation / sending:', err);
      }
    }
  }
}

async function executeFinancialSync() {
  const syncLog: string[] = [];
  let updatedPaymentsCount = 0;
  let createdPayouts = 0;
  let updatedPayouts = 0;

  console.log("Iniciando sincronização geral...");

  // 1. Sincronizar cobranças Asaas Pendentes
  const { data: pendingAsaasPayments, error: pErr } = await supabase
    .from("payments")
    .select("*")
    .eq("status", "pending")
    .not("asaas_id", "is", null);

  if (pErr) {
    console.error("Erro ao buscar pagamentos pendentes:", pErr);
    throw pErr;
  }

  let apiKey = process.env.ASAAS_API_KEY;
  if (!apiKey || apiKey === "your-asaas-key") {
    try {
      const { data: dbKey } = await supabase.rpc('get_asaas_key');
      if (dbKey) apiKey = dbKey;
    } catch (err) {}

    if (!apiKey || apiKey === "your-asaas-key") {
      const { data: setts } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'integrations')
        .maybeSingle();
      if (setts?.value?.asaas_token) {
        apiKey = setts.value.asaas_token;
      }
    }
  }
  const isMock = !apiKey || apiKey === "your-asaas-key";
  const isProduction = (apiKey && apiKey.startsWith('$aact_prod_')) ? true : process.env.ASAAS_ENV === "production";
  const asaasBaseUrl = isProduction ? "https://api.asaas.com/v3" : "https://sandbox.asaas.com/api/v3";

  for (const pay of (pendingAsaasPayments || [])) {
    let asaasStatus = "PENDING";
    if (isMock) {
      asaasStatus = Math.random() > 0.5 ? "RECEIVED" : "PENDING";
    } else {
      try {
        const getRes = await fetch(`${asaasBaseUrl}/payments/${pay.asaas_id}`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "access_token": apiKey
          }
        });
        if (getRes.ok) {
          const resData: any = await getRes.json();
          asaasStatus = resData.status;
        }
      } catch (err) {
        console.error(`Erro ao consultar Asaas para pagamento ${pay.id}:`, err);
      }
    }

    if (asaasStatus === "RECEIVED" || asaasStatus === "CONFIRMED") {
      const { error: updErr } = await supabase
        .from("payments")
        .update({ status: "paid" })
        .eq("id", pay.id);

      if (!updErr) {
        updatedPaymentsCount++;
        if (pay.patient_id && pay.type === 'income') {
          await activatePendingPackagesForPatient(pay.patient_id);
        }
      }
    }
  }
  syncLog.push(`Sincronização Asaas: ${updatedPaymentsCount} cobrança(s) pendente(s) confirmada(s).`);

  // 2. Recalcular e Atualizar Repasses/Comissões (commission_payouts)
  const now = new Date();
  const periods: { month: number; year: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    periods.push({ month: d.getMonth() + 1, year: d.getFullYear() });
  }

  const { data: therapistsList } = await supabase.from("therapists").select("*");

  if (therapistsList && therapistsList.length > 0) {
    for (const period of periods) {
      const startOfMonth = new Date(period.year, period.month - 1, 1).toISOString();
      const endOfMonth = new Date(period.year, period.month, 0, 23, 59, 59).toISOString();

      const { data: periodPayments } = await supabase
        .from("payments")
        .select("*")
        .eq("status", "paid")
        .eq("type", "income")
        .not("therapist_id", "is", null)
        .gte("created_at", startOfMonth)
        .lte("created_at", endOfMonth);

      const { data: existingPayouts } = await supabase
        .from("commission_payouts")
        .select("*")
        .eq("month", period.month)
        .eq("year", period.year);

      for (const therapist of therapistsList) {
        const therapistPayments = (periodPayments || []).filter(p => p.therapist_id === therapist.id);
        if (therapistPayments.length === 0) continue;

        const rate_clinic = therapist.commission_rate_clinic ?? 50;
        const rate_self = therapist.commission_rate_self ?? 25;

        let grossTotal = 0;
        let totalClinicShare = 0;

        for (const p of therapistPayments) {
          const base = Math.abs(p.amount);
          const referral = p.referral_source || 'therapist';
          const rate = referral === 'clinic' ? rate_clinic : rate_self;
          
          grossTotal += base;
          totalClinicShare += base * (rate / 100);
        }

        const therapistNet = grossTotal - totalClinicShare;
        const existing = (existingPayouts || []).find(po => po.therapist_id === therapist.id);

        if (existing) {
          if (existing.status === 'pending') {
            if (
              Math.abs(Number(existing.gross_total) - grossTotal) > 0.01 ||
              Math.abs(Number(existing.clinic_share) - totalClinicShare) > 0.01
            ) {
              await supabase
                .from("commission_payouts")
                .update({
                  gross_total: grossTotal,
                  clinic_share: totalClinicShare,
                  therapist_net: therapistNet
                })
                .eq("id", existing.id);
              updatedPayouts++;
            }
          }
        } else {
          await supabase
            .from("commission_payouts")
            .insert({
              therapist_id: therapist.id,
              month: period.month,
              year: period.year,
              gross_total: grossTotal,
              clinic_share: totalClinicShare,
              therapist_net: therapistNet,
              status: 'pending'
            });
          createdPayouts++;
        }
      }
    }
  }

  syncLog.push(`Repasses calculados: ${createdPayouts} criado(s) pendente(s), ${updatedPayouts} atualizado(s).`);

  return {
    success: true,
    log: syncLog,
    updatedPayments: updatedPaymentsCount,
    createdPayouts,
    updatedPayouts
  };
}

async function runNpsSurveyBackend() {
  try {
    const { data: setts } = await supabase.from('settings').select('value').eq('key', 'nps_settings').maybeSingle();
    const npsSettings = setts?.value;
    if (!npsSettings) return;

    const delayMinutes = npsSettings.delay_minutes || 30;
    const messageTemplate = npsSettings.message;

    const cutoffTime = new Date(Date.now() - delayMinutes * 60 * 1000).toISOString();

    const { data: pendingAppointments, error } = await supabase
      .from('appointments')
      .select('id, patient_id, therapist_id, completed_at, patients(name, phone)')
      .eq('status', 'completed')
      .eq('nps_sent', false)
      .lte('completed_at', cutoffTime);

    if (error) {
      console.error('[WORKER][NPS] Error fetching pending NPS appointments:', error);
      return;
    }

    if (pendingAppointments && pendingAppointments.length > 0) {
      console.log(`[WORKER][NPS] Found ${pendingAppointments.length} pending NPS surveys to send.`);
      for (const app of pendingAppointments) {
        const patientData = app.patients as any;
        if (patientData && patientData.phone) {
          const firstName = patientData.name.split(' ')[0];
          
          const baseUrl = await getSystemBaseUrlBackend();
          const npsLink = `${baseUrl}/avaliacao/${app.id}`;
          let finalMessage = messageTemplate.replace('{{nome}}', firstName);
          finalMessage += `\n\nAcesse o link para avaliar: ${npsLink}`;

          try {
            await sendWhatsAppBackend(app.patient_id, patientData.phone, finalMessage, 'nps_survey');
            await supabase.from('appointments').update({ nps_sent: true }).eq('id', app.id);
            console.log(`[WORKER][NPS] NPS sent successfully to ${patientData.name}`);
          } catch (e) {
            console.error(`[WORKER][NPS] Error sending NPS to ${patientData.name}:`, e);
          }
        } else {
          await supabase.from('appointments').update({ nps_sent: true }).eq('id', app.id);
        }
      }
    }
  } catch (err) {
    console.error('[WORKER][NPS] General error in NPS worker cycle:', err);
  }
}

async function startNpsWorker() {
  console.log("[WORKER][NPS] NPS Worker initialized.");
  setInterval(async () => {
    try {
      await runNpsSurveyBackend();
    } catch (e) {
      console.error('[WORKER][NPS] Error in NPS worker interval:', e);
    }
  }, 60 * 1000);
}

async function startFinancialSyncWorker() {
  console.log("[WORKER][FINANCE] Financial Sync Worker initialized.");
  setInterval(async () => {
    try {
      console.log("[WORKER][FINANCE] Starting automatic financial sync...");
      const result = await executeFinancialSync();
      console.log("[WORKER][FINANCE] Sync complete. Result:", JSON.stringify(result.log));
    } catch (err) {
      console.error("[WORKER][FINANCE] Error in automatic financial sync:", err);
    }
  }, 30 * 60 * 1000);
}

async function runTicketCleanupBackend() {
  try {
    const { data: setts } = await supabase.from('settings').select('value').eq('key', 'ticket_automation').maybeSingle();
    const ticketSettings = setts?.value || { autoCloseHours: 24, closeMessage: 'Seu atendimento foi encerrado devido à falta de interação nas últimas 24 horas. Caso precise de ajuda, envie uma nova mensagem!' };

    if (!ticketSettings.autoCloseHours) return;

    const limitHours = ticketSettings.autoCloseHours;
    const cutoffTime = new Date(Date.now() - limitHours * 60 * 60 * 1000).toISOString();

    const { data: openTickets, error } = await supabase
      .from('service_tickets')
      .select('id, customer_phone, created_at')
      .in('status', ['open', 'in_progress']);

    if (error) {
      console.error('[WORKER][TICKETS] Error fetching open tickets:', error);
      return;
    }

    if (openTickets && openTickets.length > 0) {
      for (const ticket of openTickets) {
        const { data: lastMsg } = await supabase
          .from('chat_messages')
          .select('created_at')
          .eq('customer_phone', ticket.customer_phone)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        const lastInteraction = lastMsg ? new Date(lastMsg.created_at) : new Date(ticket.created_at);
        const cutoffDate = new Date(cutoffTime);

        if (lastInteraction < cutoffDate) {
          await supabase.from('service_tickets').update({ status: 'closed' }).eq('id', ticket.id);
          console.log(`[WORKER][TICKETS] Ticket ${ticket.id} fechado por inatividade.`);

          if (ticketSettings.closeMessage && ticketSettings.closeMessage.trim() !== '') {
            if (ticket.customer_phone) {
              await sendWhatsAppBackend(null, ticket.customer_phone, ticketSettings.closeMessage, 'ticket_closed');
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('[WORKER][TICKETS] General error in ticket cleanup worker cycle:', err);
  }
}

async function startTicketCleanupWorker() {
  console.log("[WORKER][TICKETS] Ticket Cleanup Worker initialized.");
  setInterval(async () => {
    try {
      await runTicketCleanupBackend();
    } catch (e) {
      console.error('[WORKER][TICKETS] Error in ticket cleanup worker interval:', e);
    }
  }, 15 * 60 * 1000);
}

async function runAutoCleanupLogsBackend() {
  try {
    const cutoffDate = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
    console.log(`[WORKER][AUTO-CLEANUP] Executando rotina de limpeza para registros anteriores a 15 dias (${cutoffDate})...`);

    const { count: commLogsCleaned } = await supabase
      .from('communications_log')
      .delete({ count: 'exact' })
      .lt('created_at', cutoffDate);

    const { count: chatMsgsCleaned } = await supabase
      .from('chat_messages')
      .delete({ count: 'exact' })
      .lt('created_at', cutoffDate);

    const { count: campaignLogsCleaned } = await supabase
      .from('campaign_logs')
      .delete({ count: 'exact' })
      .lt('created_at', cutoffDate);

    console.log(`[WORKER][AUTO-CLEANUP] Sucesso: Eliminados ${commLogsCleaned || 0} logs de disparo, ${chatMsgsCleaned || 0} mensagens de chat e ${campaignLogsCleaned || 0} logs de campanha.`);
  } catch (err) {
    console.error('[WORKER][AUTO-CLEANUP] Erro durante a limpeza automática de logs:', err);
  }
}

async function startAutoCleanupWorker() {
  console.log("[WORKER][AUTO-CLEANUP] Worker de Limpeza Automática (15 dias) inicializado.");
  setTimeout(runAutoCleanupLogsBackend, 5000);
  setInterval(async () => {
    try {
      await runAutoCleanupLogsBackend();
    } catch (e) {
      console.error('[WORKER][AUTO-CLEANUP] Erro no intervalo da limpeza automática:', e);
    }
  }, 6 * 60 * 60 * 1000);
}

startServer();
startTicketCleanupWorker();
startAutoCleanupWorker();

export default app;
