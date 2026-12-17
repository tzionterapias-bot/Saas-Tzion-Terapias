# MCP Tzion Terapias (`tzion-terapias`)

Servidor MCP (Model Context Protocol) via `stdio` para conectar o sistema **Tzion Terapias** (Supabase + Evolution API WhatsApp) ao **Claude Desktop** e ao **Claude Code**.

## Ferramentas disponíveis

### WhatsApp (Evolution API)
- `whatsapp_instance_status`: Consulta o estado da instância (`open`/`close`), número conectado e motivo/data da última desconexão.
- `whatsapp_get_qrcode`: Gera novo QR Code / `pairingCode` para reconectar a instância.
- `whatsapp_restart_instance`: Reinicia apenas a instância informada (sem afetar outras instâncias do servidor).
- `whatsapp_send_message`: Envia mensagem de texto pelo WhatsApp.

### Sistema Tzion (Supabase)
- `tzion_list_appointments`: Lista agendamentos e locações de sala por data/status.
- `tzion_search_patients`: Busca pacientes por nome/telefone e exibe pacotes ativos.
- `tzion_list_contracts`: Lista contratos (`pending` / `signed`).
- `tzion_check_whatsapp_queues`: Verifica campanhas ativas/travadas, `campaign_logs` pendentes e NPS pendentes.

---

## Como conectar no Claude Desktop (Windows)

Abra o arquivo:
`%APPDATA%\Claude\claude_desktop_config.json`

Adicione o bloco abaixo (preenchendo com suas chaves reais do `.env`):

```json
{
  "mcpServers": {
    "tzion-terapias": {
      "command": "node",
      "args": [
        "C:\\Users\\diogo\\OneDrive\\Documents\\Saas-Tzion-Terapias\\mcp-tzion\\index.mjs"
      ],
      "env": {
        "SUPABASE_URL": "SUA_SUPABASE_URL",
        "SUPABASE_SERVICE_ROLE_KEY": "SUA_SERVICE_ROLE_KEY",
        "EVOLUTION_API_URL": "https://evo2.agenciahigher.com.br",
        "EVOLUTION_API_KEY": "SUA_EVOLUTION_API_KEY",
        "EVOLUTION_INSTANCE_NAME": "tzion"
      }
    }
  }
}
```

Depois, reinicie completamente o **Claude Desktop** (feche também pela bandeja do sistema / Task Manager e abra de novo).

---

## Como conectar no Claude Code (CLI / VS Code)

O arquivo `.mcp.json` já foi criado na raiz do projeto. Basta ter as variáveis configuradas no `.env` da raiz (ou no ambiente do sistema) e abrir o Claude Code dentro da pasta `Saas-Tzion-Terapias`.
