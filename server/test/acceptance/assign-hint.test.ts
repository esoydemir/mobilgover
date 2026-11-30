import { describe, expect, it } from 'vitest';
import { needsStaffInvite } from '../../../mobile/src/features/assignHint';

describe('atama kartında personel daveti yolu', () => {
  it('shows the way to the team screen to a lone owner, not only when the list is empty', () => {
    expect(needsStaffInvite([{ role: 'owner' }], 'owner')).toBe(true);
    expect(needsStaffInvite([{ role: 'owner' }, { role: 'site_manager' }], 'hq_manager')).toBe(true);
  });
  it('stays quiet once someone on the staff can take the work, while loading, and for people who cannot invite', () => {
    expect(needsStaffInvite([{ role: 'owner' }, { role: 'staff' }], 'owner')).toBe(false);
    expect(needsStaffInvite(null, 'owner')).toBe(false);
    expect(needsStaffInvite([], 'owner')).toBe(false); // empty list has its own message
    expect(needsStaffInvite([{ role: 'site_manager' }], 'site_manager')).toBe(false);
  });
});
