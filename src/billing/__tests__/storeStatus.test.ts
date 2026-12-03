import { pickStoreStatus } from '../storeStatus';

const sub = (productIdentifier: string, expiresDate: string | null, willRenew = true, isActive = true) => ({
  productIdentifier,
  expiresDate,
  willRenew,
  isActive,
});

describe('pickStoreStatus', () => {
  it('有効な契約がなければ null', () => {
    expect(pickStoreStatus([])).toBeNull();
    expect(pickStoreStatus([sub('team_1_monthly', '2026-12-10T00:00:00Z', true, false)])).toBeNull();
    expect(pickStoreStatus([sub('other', '2026-12-10T00:00:00Z')])).toBeNull();
  });

  it('解約済みの契約は、更新されない状態と期限を返す', () => {
    expect(pickStoreStatus([sub('team_2_yearly', '2027-01-05T00:00:00Z', false)])).toEqual({
      productId: 'team_2_yearly',
      willRenew: false,
      expiresAt: Date.parse('2027-01-05T00:00:00Z'),
    });
  });

  it('有効な契約が複数あれば、期限がいちばん先のものを返す', () => {
    const picked = pickStoreStatus([
      sub('team_1_monthly', '2026-12-10T00:00:00Z', false),
      sub('team_3_monthly', '2026-12-20T00:00:00Z'),
    ]);
    expect(picked?.productId).toBe('team_3_monthly');
    expect(picked?.willRenew).toBe(true);
  });
});
