-- =====================================================================
-- TZION TERAPIAS — Migração Consolidada de Demandas Clínicas
-- 1. Suporte à locação de sala para terceiros sem cadastro prévio
-- 2. Garantia de campos de categoria, número manual da sessão e sala
-- 3. Preservação do modelo de anamnese inicial (Parte 1) + complemento (Parte 2)
-- Execute este script no SQL Editor do Supabase
-- =====================================================================

BEGIN;

-- 1. Permitir agendamentos de locação de sala sem paciente/terapeuta vinculado
ALTER TABLE public.appointments
  ALTER COLUMN patient_id DROP NOT NULL;

ALTER TABLE public.appointments
  ALTER COLUMN therapist_id DROP NOT NULL;

-- 2. Colunas de Locação de Sala para Terceiros
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS is_room_rental boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS renter_name text,
  ADD COLUMN IF NOT EXISTS renter_phone text,
  ADD COLUMN IF NOT EXISTS renter_document text,
  ADD COLUMN IF NOT EXISTS rental_value numeric(12,2);

-- 3. Garantir colunas de categoria, número de sessão e sala
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS session_category text DEFAULT 'sessao_avulsa',
  ADD COLUMN IF NOT EXISTS session_number integer,
  ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.rooms(id) ON DELETE SET NULL;

-- Atualizar constraint de session_category se existir ou criar de forma segura
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'appointments'
      AND constraint_name = 'appointments_session_category_check'
  ) THEN
    ALTER TABLE public.appointments DROP CONSTRAINT appointments_session_category_check;
  END IF;
END $$;

ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_session_category_check
  CHECK (session_category IN ('consulta_inicial', 'sessao_avulsa', 'sessao_pacote', 'retorno', 'locacao_sala'));

CREATE INDEX IF NOT EXISTS idx_appointments_room_rental
  ON public.appointments(is_room_rental) WHERE is_room_rental = true;

CREATE INDEX IF NOT EXISTS idx_appointments_room_id
  ON public.appointments(room_id);

-- 4. Garantir que o modelo padrão de Anamnese Inicial (Parte 1 - Paciente) permaneça ativo
-- Caso tenha sido desativado ou removido ao inserir outro template, reativa ou restaura o padrão
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'clinical_templates'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.clinical_templates
      WHERE category = 'anamnesis' AND active = true AND title ILIKE '%Anamnese Inicial%'
    ) THEN
      -- Reativa caso exista inativo
      UPDATE public.clinical_templates
      SET active = true
      WHERE category = 'anamnesis' AND title ILIKE '%Anamnese Inicial%';

      -- Se realmente não existir nenhum com esse nome, insere o modelo padrão completo
      IF NOT EXISTS (
        SELECT 1 FROM public.clinical_templates
        WHERE category = 'anamnesis' AND title ILIKE '%Anamnese Inicial%'
      ) THEN
        INSERT INTO public.clinical_templates (title, category, active, fields)
        VALUES (
          'Anamnese Inicial Padrão',
          'anamnesis',
          true,
          '[
            {"id":"f1","label":"Nome Completo","type":"text","required":true},
            {"id":"f2","label":"Data de Nascimento","type":"date","required":true},
            {"id":"f3","label":"Estado Civil","type":"select","required":false,"options":["Solteiro(a)","Casado(a)","Divórcio/Separação","Viúvo(a)","União Estável"]},
            {"id":"f4","label":"Profissão / Ocupação","type":"text","required":false},
            {"id":"f5","label":"Queixa Principal (Motivo da Consulta)","type":"textarea","required":true},
            {"id":"f6","label":"Há quanto tempo apresenta este sintoma?","type":"text","required":false},
            {"id":"f7","label":"Já fez acompanhamento psicoterápico antes?","type":"yesno","required":true},
            {"id":"f8","label":"Faz uso de algum medicamento atualmente?","type":"yesno","required":true},
            {"id":"f9","label":"Se sim, qual medicamento e dosagem?","type":"textarea","required":false},
            {"id":"f10","label":"Histórico de doenças mentais na família","type":"yesno","required":false},
            {"id":"f11","label":"Como você classifica sua qualidade de sono?","type":"scale","required":false},
            {"id":"f12","label":"Nível de estresse atual (0 = baixo, 10 = muito alto)","type":"scale","required":false},
            {"id":"f13","label":"O que espera alcançar com a terapia?","type":"textarea","required":true}
          ]'::jsonb
        );
      END IF;
    END IF;
  END IF;
END $$;

COMMIT;

SELECT 'Migração de demandas clínicas aplicada com sucesso!' AS resultado;
