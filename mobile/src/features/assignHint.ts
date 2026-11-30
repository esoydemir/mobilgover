/**
 * Tek başına çalışan sahip atama listesinde yalnız kendini görür; personele vermenin yolu (ekip daveti)
 * liste boş olmasa da gösterilmeli. Daveti yalnız sahip ve merkez yöneticisi yapabilir.
 */
export function needsStaffInvite(people: readonly { role: string }[] | null | undefined, role: string | null | undefined): boolean {
  return !!people && people.length > 0 && !people.some(p => p.role === 'staff') && (role === 'owner' || role === 'hq_manager');
}
