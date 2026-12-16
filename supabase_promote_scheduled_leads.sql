-- =========================================================================
-- MIGRATION: Promover Leads com Agendamento para Status 'Ativo'
-- Saas Tzion Terapias
-- =========================================================================

-- 1. Promove qualquer paciente que conste como 'Lead' ou 'lead' ou NULL,
-- mas que já possua pelo menos um agendamento na clínica.
UPDATE public.patients
SET status = 'Ativo'
WHERE (status ILIKE 'lead' OR status IS NULL OR status = '')
  AND id IN (
    SELECT DISTINCT patient_id 
    FROM public.appointments 
    WHERE patient_id IS NOT NULL
  );

-- 2. Trigger automático: sempre que um novo agendamento for criado,
-- se o paciente ainda estiver com status de lead, ele é promovido para 'Ativo'.
CREATE OR REPLACE FUNCTION public.handle_promote_patient_on_appointment()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.patient_id IS NOT NULL THEN
    UPDATE public.patients
    SET status = 'Ativo'
    WHERE id = NEW.patient_id
      AND (status ILIKE 'lead' OR status IS NULL OR status = '');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_promote_patient_on_appointment ON public.appointments;

CREATE TRIGGER trg_promote_patient_on_appointment
AFTER INSERT ON public.appointments
FOR EACH ROW
EXECUTE FUNCTION public.handle_promote_patient_on_appointment();
