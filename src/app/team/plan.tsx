import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import {
  MAX_TIER,
  PurchaseCanceled,
  loadProducts,
  loadStoreStatus,
  openManage,
  productId,
  purchase,
  purchaseEnabled,
  restore,
  type Period,
  type PlanProduct,
  type StoreStatus,
} from '@/billing/purchases';
import { awaitSubscription, errorMessage, isSubscribed, syncNow, useTeamState } from '@/sync/session';
import { Button, Card, SectionTitle, Segmented } from '@/ui/components';
import { showDialog } from '@/ui/dialog';
import { Text } from '@/ui/Text';
import { colors, radius, page } from '@/ui/theme';

const TERMS_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
const PRIVACY_URL = 'https://arti-lab.jp/products/benchbook/privacy';

const TIERS = Array.from({ length: MAX_TIER }, (_, i) => ({ value: i + 1, label: `${i + 1}` }));
const PERIODS: { value: Period; title: string; unit: string }[] = [
  { value: 'monthly', title: '月払い', unit: '月' },
  { value: 'yearly', title: '年払い', unit: '年' },
];

/** 期限の表示。1日以内に切れるときは、時刻まで出す */
const formatDate = (ms: number, now: number) => {
  const d = new Date(ms);
  const date = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  if (ms - now > 24 * 60 * 60 * 1000) return date;
  return `${date} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 操作のあと、状態を読み直すまでの間隔 */
const RECHECK_MS = [3000, 8000, 15000];

const PERIOD_LABEL: Record<Period, string> = { monthly: '月払い', yearly: '年払い' };

type Products = Map<string, PlanProduct> | 'loading' | 'error';

/**
 * 開発用：購入できない端末（Android のエミュレータなど）でも、画面の並びを確かめられるように見本の料金を出す。
 * 見本のときは買えない。製品のビルドでは出ない。
 */
const preview = __DEV__ && !purchaseEnabled;
const SAMPLE: Products = new Map(
  TIERS.flatMap(({ value }) =>
    (['monthly', 'yearly'] as const).map((period): [string, PlanProduct] => {
      const id = productId(value, period);
      return [id, { id, price: `¥${((period === 'monthly' ? 980 : 9800) * value).toLocaleString('en-US')}` }];
    }),
  ),
);

/** チームプランの契約（購入・変更・復元・解約への入口）。運営者が使う */
export default function PlanScreen() {
  const team = useTeamState();
  const [now, setNow] = useState(() => Date.now());
  const [store, setStore] = useState<StoreStatus | null>(null);
  const sub = team.subscription;
  const subscribed = isSubscribed(sub, now);
  const owned = team.spaces.filter((s) => s.role === 'owner' && !s.complimentary).length;

  const current = subscribed && sub ? /^team_(\d)_(monthly|yearly)$/.exec(sub.productId) : null;
  const [tier, setTier] = useState(() => (current ? Number(current[1]) : Math.min(MAX_TIER, Math.max(1, owned))));
  const [period, setPeriod] = useState<Period>(() => (current ? (current[2] as Period) : 'yearly'));
  const [products, setProducts] = useState<Products>(preview ? SAMPLE : 'loading');
  const [busy, setBusy] = useState(false);
  /** 処理中に画面全体へ出す案内。購入・復元のあいだ、結果が出るまで操作を止める */
  const [waiting, setWaiting] = useState<string | null>(null);

  const userId = team.userId;
  useEffect(() => {
    if (!purchaseEnabled || !userId) return;
    let alive = true;
    loadProducts(userId).then(
      (map) => alive && setProducts(map.size > 0 ? map : 'error'),
      () => alive && setProducts('error'),
    );
    return () => {
      alive = false;
    };
  }, [userId]);

  // ストアとサーバーの状態を読み直す。解約や変更は App Store の画面で行うので、戻ってきたときにも読み直す
  const [reload, setReload] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // 解約や変更がストアからこちらに伝わるまで数秒かかるので、すぐに1回読み、少し間をおいて読み直す
  const refresh = useCallback(() => {
    timers.current.forEach(clearTimeout);
    setReload((n) => n + 1);
    timers.current = RECHECK_MS.map((ms) => setTimeout(() => setReload((n) => n + 1), ms));
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void Promise.allSettled([purchaseEnabled ? loadStoreStatus(userId) : null, syncNow()]).then(([status]) => {
      if (!alive) return;
      if (status.status === 'fulfilled') setStore(status.value);
      setNow(Date.now());
    });
    return () => {
      alive = false;
    };
  }, [userId, reload]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!userId) {
    return (
      <View style={styles.container}>
        <Text style={styles.note}>契約するには、先にサインインしてください。</Text>
      </View>
    );
  }

  const run = async (action: () => Promise<void>, message: string | null = null) => {
    setBusy(true);
    setWaiting(message);
    try {
      await action();
    } catch (e) {
      if (!(e instanceof PurchaseCanceled)) showDialog('うまくいきませんでした', errorMessage(e));
    } finally {
      refresh();
      setBusy(false);
      setWaiting(null);
    }
  };

  const selected = productId(tier, period);
  // 解約済み（期限までは使える）。同じプランを買い直すと、契約が続く
  const canceled = subscribed && store !== null && !store.willRenew;
  const same = subscribed && sub?.productId === selected && !canceled;
  const expiresAt = store?.expiresAt ?? sub?.expiresAt ?? 0;

  const buy = () =>
    run(async () => {
      await purchase(userId, selected);
      if (await awaitSubscription(selected)) {
        if (canceled && sub?.productId === selected) {
          showDialog('契約を再開しました', '次の更新日から、自動で更新されます。');
        } else if (subscribed) {
          showDialog('契約を変更しました', `${tier}チームまで使えます。どのチームで使うかは、各チームの画面で入れ替えられます。`);
        } else {
          showDialog('契約しました', '運営しているチームに、契約の枠を割り当てました。割り当ては、各チームの画面で入れ替えられます。');
        }
      } else if (subscribed) {
        showDialog('変更を受け付けました', 'チーム数を減らす変更などは、次の更新日から切り替わります。');
      } else {
        showDialog('反映を待っています', '購入は完了しています。反映に少し時間がかかっています。しばらくしてから、この画面を開き直してください。');
      }
    }, '購入を確認しています…');

  const restorePurchase = () =>
    run(async () => {
      const already = subscribed;
      await restore(userId);
      if (await awaitSubscription()) {
        if (already) showDialog('契約は、すでにこのアカウントに入っています', '復元するものはありませんでした。');
        else showDialog('契約を復元しました');
      }
      else showDialog('復元できる契約がありません', 'この Apple Account で買った、有効な契約が見つかりませんでした。');
    }, '契約を確認しています…');

  return (
    <View style={styles.screen}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
        <Card>
          {subscribed && sub ? (
            <>
              <View style={styles.statusRow}>
                <Text style={styles.lead}>
                  {sub.tier}チーム{current ? `・${PERIOD_LABEL[current[2] as Period]}` : ''}
                </Text>
                <View style={[styles.badge, canceled && styles.badgeCanceled]}>
                  <Text style={[styles.badgeText, canceled && styles.badgeTextCanceled]}>{canceled ? '解約済み' : '契約中'}</Text>
                </View>
              </View>
              {canceled ? (
                <Text style={styles.body}>
                  {formatDate(expiresAt, now)} まで使えます。そのあとは更新されません。続けるときは、下の「契約を再開する」を押してください。
                </Text>
              ) : store ? (
                <Text style={styles.body}>次の更新日：{formatDate(expiresAt, now)}（自動で更新されます）</Text>
              ) : (
                <Text style={styles.body}>
                  {formatDate(expiresAt, now)} に更新されます（解約済みの場合は、この日まで使えます）。
                </Text>
              )}
            </>
          ) : (
            <>
              <Text style={styles.lead}>チームプラン</Text>
              <Text style={styles.body}>
                契約すると、運営しているチームをメンバー全員で使えます。メンバーは何人でも、料金は変わりません。払うのは運営者だけです。
              </Text>
            </>
          )}
        </Card>

        {!purchaseEnabled && !preview ? (
          <Card>
            <Text style={styles.body}>契約の手続きは、iPhone のアプリで行ってください。</Text>
          </Card>
        ) : (
          <>
            <SectionTitle>チーム数</SectionTitle>
            <Card>
              <Segmented options={TIERS} value={tier} onChange={setTier} />
              <Text style={styles.note}>
                契約したチーム数まで、運営しているチームを使えます。いま運営しているのは {owned} チームです。
              </Text>
            </Card>

            <SectionTitle>支払い</SectionTitle>
            {products === 'loading' ? (
              <ActivityIndicator style={styles.loading} />
            ) : products === 'error' ? (
              <Card>
                <Text style={styles.body}>料金を読み込めませんでした。通信の状況を確かめて、この画面を開き直してください。</Text>
              </Card>
            ) : (
              PERIODS.map((p) => {
                const product = products.get(productId(tier, p.value));
                const active = period === p.value;
                return (
                  <Pressable
                    key={p.value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active, disabled: !product }}
                    disabled={!product}
                    onPress={() => setPeriod(p.value)}
                    style={[styles.option, active && styles.optionActive]}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={24}
                      color={active ? colors.primary : colors.sub}
                    />
                    <Text style={styles.optionTitle}>{p.title}</Text>
                    <Text style={styles.optionPrice}>{product ? `${product.price} / ${p.unit}` : '準備中'}</Text>
                  </Pressable>
                );
              })
            )}

            <Button
              title={same ? 'このプランで契約中です' : canceled && sub?.productId === selected ? '契約を再開する' : subscribed ? 'このプランに変更する' : '契約する'}
              variant="accent"
              disabled={busy || preview || same || typeof products === 'string' || !products.has(selected)}
              onPress={buy}
            />

            {preview && <Text style={styles.note}>見本の表示です（開発用）。料金は仮のもので、この端末では契約できません。</Text>}

            <Text style={styles.note}>
              契約は自動で更新されます。更新日の24時間前までに解約しなければ、同じ期間・同じ料金で更新されます。料金は Apple
              Account に請求されます。解約は、下の「契約の管理・解約」から行えます。
            </Text>

            <View style={styles.links}>
              <Button title="購入を復元" variant="ghost" small disabled={busy} onPress={restorePurchase} />
              <Button
                title="契約の管理・解約"
                variant="ghost"
                small
                disabled={busy}
                onPress={() => void run(() => openManage(userId))}
              />
            </View>
          </>
        )}

        <View style={styles.links}>
          <Button title="利用規約" variant="ghost" small onPress={() => void Linking.openURL(TERMS_URL)} />
          <Button title="プライバシーポリシー" variant="ghost" small onPress={() => void Linking.openURL(PRIVACY_URL)} />
        </View>
      </ScrollView>
      {waiting !== null && (
        <View style={styles.waiting} accessibilityRole="progressbar" accessibilityLabel={waiting}>
          <View style={styles.waitingCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.waitingText}>{waiting}</Text>
            <Text style={styles.note}>このままお待ちください</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  waiting: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrim,
  },
  // 下の文字と重なって読みにくくならないよう、案内は白い札に載せる
  waitingCard: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 28,
    paddingHorizontal: 32,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  waitingText: { fontSize: 16, fontWeight: '800', color: colors.text },
  container: { ...page, padding: 16, gap: 12, paddingBottom: 40 },
  lead: { fontSize: 17, fontWeight: '800', color: colors.text },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: colors.primary },
  badgeCanceled: { backgroundColor: colors.accentBg },
  badgeText: { fontSize: 12, fontWeight: '800', color: '#fff' },
  badgeTextCanceled: { color: colors.accentInk },
  body: { fontSize: 14, lineHeight: 21, color: colors.text },
  note: { fontSize: 13, lineHeight: 19, color: colors.sub },
  loading: { marginVertical: 24 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionActive: { borderColor: colors.primary },
  optionTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.text },
  optionPrice: { fontSize: 16, fontWeight: '700', color: colors.text },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 4 },
});
