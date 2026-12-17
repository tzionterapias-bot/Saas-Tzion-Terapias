import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Carrega .env da raiz do projeto como fallback (sem sobrescrever env já definido pelo Claude)
function loadRootEnvFallback() {
  for (const filename of ['.env.local', '.env']) {
    const envPath = path.join(rootDir, filename);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key] && val) {
        process.env[key] = val;
      }
    }
  }
}

loadRootEnvFallback();

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error(
      'Variáveis SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ou VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) não configuradas.'
    );
  }
  return createClient(url, key);
}

function getEvolutionConfig(instanceOverride) {
  const apiUrl = (process.env.EVOLUTION_API_URL || process.env.VITE_EVOLUTION_API_URL || '').replace(/\/+$/, '');
  const apiKey = process.env.EVOLUTION_API_KEY || process.env.VITE_EVOLUTION_GLOBAL_KEY || process.env.VITE_EVOLUTION_API_KEY || '';
  const instanceName = instanceOverride || process.env.EVOLUTION_INSTANCE_NAME || process.env.VITE_EVOLUTION_INSTANCE_NAME || 'tzion';

  if (!apiUrl || !apiKey) {
    throw new Error('Variáveis EVOLUTION_API_URL e EVOLUTION_API_KEY não configuradas no ambiente do MCP.');
  }
  return { apiUrl, apiKey, instanceName };
}

function jsonText(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function errText(message) {
  return { content: [{ type: 'text', text: `Erro: ${message}` }], isError: true };
}

const server = new McpServer({
  name: 'tzion-terapias',
  version: '1.0.0',
});

// 1. WhatsApp / Evolution API — Status da instância
server.tool(
  'whatsapp_instance_status',
  'Verifica o estado de conexão da instância WhatsApp na Evolution API e o motivo da última desconexão.',
  {
    instanceName: z.string().optional().describe('Nome da instância (padrão: tzion)'),
  },
  async ({ instanceName }) => {
    try {
      const cfg = getEvolutionConfig(instanceName);
      const [stateRes, infoRes] = await Promise.all([
        fetch(`${cfg.apiUrl}/instance/connectionState/${cfg.instanceName}`, {
          headers: { apikey: cfg.apiKey },
        }),
        fetch(`${cfg.apiUrl}/instance/fetchInstances?instanceName=${encodeURIComponent(cfg.instanceName)}`, {
          headers: { apikey: cfg.apiKey },
        }),
      ]);

      const stateData = await stateRes.json().catch(() => ({}));
      const infoList = await infoRes.json().catch(() => []);
      const inst = Array.isArray(infoList) ? infoList[0] : infoList;

      return jsonText({
        instance: cfg.instanceName,
        connectionState: stateData?.instance?.state || inst?.connectionStatus || 'unknown',
        ownerJid: inst?.ownerJid || null,
        profileName: inst?.profileName || null,
        disconnectionReasonCode: inst?.disconnectionReasonCode || null,
        disconnectionAt: inst?.disconnectionAt || null,
        disconnectionObject: inst?.disconnectionObject || null,
        counts: inst?._count || null,
      });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 2. WhatsApp / Evolution API — Gerar QR Code para conectar
server.tool(
  'whatsapp_get_qrcode',
  'Solicita um novo QR Code / pairingCode na Evolution API para reconectar a instância do WhatsApp.',
  {
    instanceName: z.string().optional().describe('Nome da instância (padrão: tzion)'),
  },
  async ({ instanceName }) => {
    try {
      const cfg = getEvolutionConfig(instanceName);
      const res = await fetch(`${cfg.apiUrl}/instance/connect/${cfg.instanceName}`, {
        headers: { apikey: cfg.apiKey },
      });
      const data = await res.json();
      return jsonText({ status: res.status, instance: cfg.instanceName, data });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 3. WhatsApp / Evolution API — Reiniciar instância
server.tool(
  'whatsapp_restart_instance',
  'Reinicia apenas a instância especificada na Evolution API (sem afetar outras instâncias do servidor).',
  {
    instanceName: z.string().optional().describe('Nome da instância (padrão: tzion)'),
  },
  async ({ instanceName }) => {
    try {
      const cfg = getEvolutionConfig(instanceName);
      const res = await fetch(`${cfg.apiUrl}/instance/restart/${cfg.instanceName}`, {
        method: 'POST',
        headers: { apikey: cfg.apiKey },
      });
      const data = await res.json().catch(() => ({}));
      return jsonText({ status: res.status, instance: cfg.instanceName, data });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 4. WhatsApp / Evolution API — Enviar mensagem de texto
server.tool(
  'whatsapp_send_message',
  'Envia uma mensagem de texto pelo WhatsApp através da Evolution API.',
  {
    phone: z.string().describe('Telefone com DDD (ex: 63999999999 ou 5563999999999)'),
    message: z.string().min(1).describe('Texto da mensagem a enviar'),
    instanceName: z.string().optional().describe('Nome da instância (padrão: tzion)'),
  },
  async ({ phone, message, instanceName }) => {
    try {
      const cfg = getEvolutionConfig(instanceName);
      let clean = phone.replace(/\D/g, '').replace(/^0+/, '');
      const waNumber = clean.startsWith('55') ? clean : `55${clean}`;

      const res = await fetch(`${cfg.apiUrl}/message/sendText/${cfg.instanceName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.apiKey,
        },
        body: JSON.stringify({
          number: waNumber,
          text: message,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return errText(`Evolution API ${res.status}: ${JSON.stringify(data)}`);
      }
      return jsonText({ sent: true, to: waNumber, instance: cfg.instanceName, response: data });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 5. Supabase — Listar agendamentos
server.tool(
  'tzion_list_appointments',
  'Lista agendamentos e locações de sala do sistema Tzion por data ou intervalo de datas.',
  {
    start_date: z.string().describe('Data inicial YYYY-MM-DD (ex: 2026-12-17)'),
    end_date: z.string().optional().describe('Data final YYYY-MM-DD (opcional; padrão = start_date)'),
    status: z.string().optional().describe('Filtrar por status (scheduled, arrived, completed, cancelled)'),
  },
  async ({ start_date, end_date, status }) => {
    try {
      const supabase = getSupabaseClient();
      const end = end_date || start_date;
      let query = supabase
        .from('appointments')
        .select('id, start_time, end_time, type, status, session_category, session_number, is_room_rental, renter_name, renter_phone, package_id, patients(id, name, phone), therapists(id, name), rooms(id, name)')
        .gte('start_time', `${start_date}T00:00:00-03:00`)
        .lte('start_time', `${end}T23:59:59-03:00`)
        .order('start_time', { ascending: true });

      if (status) query = query.eq('status', status);

      const { data, error } = await query;
      if (error) return errText(error.message);
      return jsonText({ count: (data || []).length, appointments: data || [] });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 6. Supabase — Buscar pacientes e pacotes ativos
server.tool(
  'tzion_search_patients',
  'Busca pacientes por nome ou telefone no Supabase e retorna seus pacotes ativos.',
  {
    query: z.string().min(1).describe('Nome ou telefone parcial do paciente'),
    limit: z.number().int().min(1).max(30).optional().describe('Máximo de resultados (padrão: 10)'),
  },
  async ({ query, limit = 10 }) => {
    try {
      const supabase = getSupabaseClient();
      const term = query.trim();
      const { data, error } = await supabase
        .from('patients')
        .select('id, name, phone, cpf, status, therapist_id, patient_packages(id, status, total_sessions, used_sessions, services(name))')
        .or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) return errText(error.message);
      return jsonText({ count: (data || []).length, patients: data || [] });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 7. Supabase — Listar contratos
server.tool(
  'tzion_list_contracts',
  'Lista contratos de pacientes (pendentes ou assinados) no Supabase.',
  {
    patient_id: z.string().optional().describe('UUID do paciente (opcional)'),
    status: z.enum(['pending', 'signed']).optional().describe('Filtrar por status'),
    limit: z.number().int().min(1).max(50).optional().describe('Limite (padrão: 20)'),
  },
  async ({ patient_id, status, limit = 20 }) => {
    try {
      const supabase = getSupabaseClient();
      let query = supabase
        .from('patient_contracts')
        .select('id, patient_id, status, created_at, signed_at, signature_ip, patients(name, phone)')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (patient_id) query = query.eq('patient_id', patient_id);
      if (status) query = query.eq('status', status);

      const { data, error } = await query;
      if (error) return errText(error.message);
      return jsonText({ count: (data || []).length, contracts: data || [] });
    } catch (err) {
      return errText(err.message);
    }
  }
);

// 8. Supabase — Diagnóstico de filas de disparo WhatsApp
server.tool(
  'tzion_check_whatsapp_queues',
  'Verifica campanhas em execução/agendadas, logs pendentes e pesquisas NPS pendentes no Supabase.',
  {},
  async () => {
    try {
      const supabase = getSupabaseClient();
      const [campaignsRes, pendingLogsRes, npsRes] = await Promise.all([
        supabase
          .from('campaigns')
          .select('id, name, status, is_locked, scheduled_at, created_at')
          .or('status.in.(running,scheduled),is_locked.eq.true'),
        supabase
          .from('campaign_logs')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
        supabase
          .from('appointments')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'completed')
          .eq('nps_sent', false),
      ]);

      return jsonText({
        active_or_locked_campaigns: campaignsRes.data || [],
        pending_campaign_logs_count: pendingLogsRes.count ?? 0,
        pending_nps_surveys_count: npsRes.count ?? 0,
      });
    } catch (err) {
      return errText(err.message);
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
