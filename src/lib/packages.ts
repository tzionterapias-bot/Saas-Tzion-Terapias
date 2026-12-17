import { supabase } from '@/src/lib/supabase';

export interface SyncPackageOptions {
  /** +N ao vincular N novas sessões, 0 ao confirmar/sincronizar sessão já vinculada, -1 ao cancelar/excluir */
  delta?: number;
  /** ID do serviço da sessão para atualizar patient_package_items */
  serviceId?: string | null;
}

/**
 * Sincroniza de forma unificada o saldo de sessões utilizadas (`used_sessions`)
 * em `patient_packages` e `patient_package_items`, além de atualizar o status
 * do pacote (`active` / `completed`) sem risco de baixa duplicada ou perda de saldo legado.
 */
export async function syncPackageUsage(
  packageId: string | null | undefined,
  options: SyncPackageOptions = {}
): Promise<{ used_sessions: number; total_sessions: number; status: string } | null> {
  if (!packageId) return null;

  const { delta = 0, serviceId = null } = options;

  try {
    const { data: pkg, error: pkgErr } = await supabase
      .from('patient_packages')
      .select('id, total_sessions, used_sessions, status, service_id, patient_package_items(id, service_id, total_sessions, used_sessions)')
      .eq('id', packageId)
      .maybeSingle();

    if (pkgErr || !pkg) return null;

    const { data: linkedAppts } = await supabase
      .from('appointments')
      .select('id, service_id, status')
      .eq('package_id', packageId)
      .neq('status', 'cancelled');

    const linkedList = linkedAppts || [];
    const linkedCount = linkedList.length;
    const currentUsed = Number(pkg.used_sessions) || 0;
    const totalSessions = Math.max(1, Number(pkg.total_sessions) || 1);

    let nextUsed: number;
    if (delta < 0) {
      nextUsed = Math.max(linkedCount, Math.max(0, currentUsed + delta));
    } else if (delta > 0) {
      nextUsed = Math.max(linkedCount, currentUsed + delta);
    } else {
      nextUsed = Math.max(linkedCount, currentUsed);
    }

    const nextStatus =
      pkg.status === 'pending'
        ? 'pending'
        : nextUsed >= totalSessions
          ? 'completed'
          : 'active';

    await supabase
      .from('patient_packages')
      .update({
        used_sessions: nextUsed,
        status: nextStatus
      })
      .eq('id', pkg.id);

    // Sincronizar item específico do pacote multimodal, quando existir
    const items = (pkg as any).patient_package_items || [];
    if (items.length > 0 && serviceId && delta !== 0) {
      const matchedItem = items.find((i: any) => i.service_id === serviceId);
      if (matchedItem) {
        const itemLinkedCount = linkedList.filter((a: any) => a.service_id === serviceId).length;
        const currentItemUsed = Number(matchedItem.used_sessions) || 0;
        const nextItemUsed =
          delta < 0
            ? Math.max(itemLinkedCount, Math.max(0, currentItemUsed + delta))
            : Math.max(itemLinkedCount, currentItemUsed + delta);

        await supabase
          .from('patient_package_items')
          .update({ used_sessions: nextItemUsed })
          .eq('id', matchedItem.id);
      }
    }

    return {
      used_sessions: nextUsed,
      total_sessions: totalSessions,
      status: nextStatus
    };
  } catch (err) {
    console.warn('[syncPackageUsage] Erro ao sincronizar pacote:', err);
    return null;
  }
}

/**
 * Garante a baixa unificada de pacote ao concluir uma sessão (`status = 'completed'`).
 * - Se o agendamento já possui `package_id`, apenas sincroniza (sem duplicar baixa).
 * - Se não possui `package_id`, mas é `sessao_pacote` (ou possui pacote ativo compatível),
 *   vincula automaticamente ao pacote ativo do paciente e realiza a baixa.
 */
export async function syncPackageOnSessionCompletion(params: {
  appointmentId: string;
  patientId?: string | null;
  packageId?: string | null;
  serviceId?: string | null;
  sessionCategory?: string | null;
}): Promise<string | null> {
  const { appointmentId, patientId, packageId, serviceId, sessionCategory } = params;

  try {
    let resolvedPackageId = packageId || null;

    if (resolvedPackageId) {
      await syncPackageUsage(resolvedPackageId, { delta: 0, serviceId });
      return resolvedPackageId;
    }

    // Só vincula automaticamente na conclusão se for sessão de pacote e houver paciente
    if (sessionCategory === 'sessao_pacote' && patientId) {
      const { data: activePkgs } = await supabase
        .from('patient_packages')
        .select('id, used_sessions, total_sessions, service_id, created_at')
        .eq('patient_id', patientId)
        .eq('status', 'active')
        .order('created_at', { ascending: true });

      const eligible = (activePkgs || []).filter(
        (p: any) => (Number(p.used_sessions) || 0) < (Number(p.total_sessions) || 1)
      );

      const matched =
        (serviceId ? eligible.find((p: any) => p.service_id === serviceId) : null) ||
        eligible[0] ||
        null;

      if (matched?.id) {
        resolvedPackageId = matched.id;
        await supabase
          .from('appointments')
          .update({ package_id: resolvedPackageId })
          .eq('id', appointmentId);

        await syncPackageUsage(resolvedPackageId, { delta: 1, serviceId });
      }
    }

    return resolvedPackageId;
  } catch (err) {
    console.warn('[syncPackageOnSessionCompletion] Erro ao dar baixa no pacote:', err);
    return null;
  }
}
