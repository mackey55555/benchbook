/** ストアが知っている、いまの契約の状態（解約したか、いつまでか）。画面の表示にだけ使う */
export interface StoreStatus {
  productId: string;
  /** 自動で更新されるか。false は解約済み（期限までは使える） */
  willRenew: boolean;
  /** 期限（ミリ秒） */
  expiresAt: number;
}

const TEAM_PRODUCT = /^team_[1-5]_(monthly|yearly)$/;

/** 有効なチームプランの契約のうち、期限がいちばん先のものを返す。なければ null */
export function pickStoreStatus(
  subscriptions: readonly { productIdentifier: string; isActive: boolean; willRenew: boolean; expiresDate: string | null }[],
): StoreStatus | null {
  let best: StoreStatus | null = null;
  for (const s of subscriptions) {
    if (!s.isActive || !s.expiresDate || !TEAM_PRODUCT.test(s.productIdentifier)) continue;
    const expiresAt = Date.parse(s.expiresDate);
    if (!Number.isFinite(expiresAt)) continue;
    if (!best || expiresAt > best.expiresAt) best = { productId: s.productIdentifier, willRenew: s.willRenew, expiresAt };
  }
  return best;
}
