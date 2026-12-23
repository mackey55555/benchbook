import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { WebView } from 'react-native-webview';

import { exportGame } from '@/db/backup';
import { db } from '@/db/client';
import { deleteGame, reopenGame } from '@/db/repo';
import { computeLineupStats, formatClock } from '@/domain/lineup';
import { RULES, activeEvents, computePeriodScores, computeScore, periodLabel } from '@/domain/rules';
import { buildBoxScore, describeEvent, teamOnlyLine, type BoxScoreLine } from '@/domain/stats';
import type { Side } from '@/domain/types';
import { shareImage, shareJson, sharePdf } from '@/lib/share';
import { buildBoxScoreHtml } from '@/output/boxScoreHtml';
import { buildGameFlowHtml, buildPlayByPlayHtml } from '@/output/gameFlowHtml';
import { buildRunningScoreHtml } from '@/output/runningScoreHtml';
import { Button, Card, Chip, Row, Segmented } from '@/ui/components';
import { EventLogSheet } from '@/ui/EventLogSheet';
import { HelpButton } from '@/ui/HelpButton';
import { QuickFixSheet } from '@/ui/QuickFixSheet';
import { Text } from '@/ui/Text';
import { WIDE_PAGE_WIDTH, colors, fonts, page, sideColor } from '@/ui/theme';
import { attempt, useGame } from '@/ui/useGame';
import { useSendToTeam } from '@/ui/useSendToTeam';
import { showDialog } from '@/ui/dialog';
import { useTeamState } from '@/sync/session';

export const GAME_DETAIL_TABS = ['running', 'box', 'flow', 'plays', 'periods'] as const;
export type GameDetailTab = (typeof GAME_DETAIL_TABS)[number];

const A4_RATIO = 297 / 210;

// 並び順と見出しは、ボックススコアのシート（src/output/boxScoreHtml.ts）に合わせる
const BOX_COLUMNS: { key: string; label: string; value: (l: BoxScoreLine) => string }[] = [
  { key: 'pts', label: 'PTS', value: (l) => String(l.pts) },
  { key: 'fg3', label: '3P M-A', value: (l) => `${l.fg3m}-${l.fg3a}` },
  { key: 'fg2', label: '2P M-A', value: (l) => `${l.fg2m}-${l.fg2a}` },
  { key: 'ft', label: 'FT M-A', value: (l) => `${l.ftm}-${l.fta}` },
  { key: 'pf', label: 'F', value: (l) => String(l.pf) },
  { key: 'oreb', label: 'OR', value: (l) => String(l.oreb) },
  { key: 'dreb', label: 'DR', value: (l) => String(l.dreb) },
  { key: 'reb', label: 'TR', value: (l) => String(l.reb) },
  { key: 'tov', label: 'TO', value: (l) => String(l.tov) },
  { key: 'ast', label: 'AS', value: (l) => String(l.ast) },
  { key: 'stl', label: 'ST', value: (l) => String(l.stl) },
  { key: 'blk', label: 'BS', value: (l) => String(l.blk) },
];

/**
 * 試合の詳細。1画面で開くほか、広い画面では試合の一覧の右に並べて出す（embedded）。
 * 並べて出すときは、削除などで試合がなくなったら onClosed、記録を直したら onChanged を呼ぶ。
 */
export function GameDetail(props: {
  gameId: string;
  /** 試合を終えた直後に開いた */
  justFinished?: boolean;
  embedded?: boolean;
  /** 最初に開くタブ。並べて出すときに、試合を切り替えても同じタブを見続けられるようにする */
  initialTab?: GameDetailTab;
  onTabChange?: (tab: GameDetailTab) => void;
  onClosed?: () => void;
  onChanged?: () => void;
}) {
  const { gameId, justFinished = false, embedded = false, initialTab = 'running', onTabChange, onClosed, onChanged } = props;
  const router = useRouter();
  const { bundle, reload: reloadGame } = useGame(gameId);
  const reload = useCallback(() => {
    reloadGame();
    onChanged?.();
  }, [reloadGame, onChanged]);
  // この試合がなくなったあと、もとの画面へ戻る
  const leave = () => (embedded ? onClosed?.() : router.back());
  // シートの幅は、画面ではなく、実際に置ける幅に合わせる
  const [bodyWidth, setBodyWidth] = useState(0);
  const team = useTeamState();
  const sender = useSendToTeam();
  const [tab, setTab] = useState<GameDetailTab>(initialTab);
  const [boxSide, setBoxSide] = useState<Side>('A');
  const [periodFilter, setPeriodFilter] = useState<number | 'all'>('all');
  const [logOpen, setLogOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sheetRef = useRef<ComponentRef<typeof View>>(null);
  const promptedRef = useRef(false);

  const html = useMemo(() => (bundle ? buildRunningScoreHtml(bundle) : ''), [bundle]);
  const boxHtml = useMemo(() => (bundle ? buildBoxScoreHtml(bundle) : ''), [bundle]);
  const flowHtml = useMemo(() => (bundle && tab === 'flow' ? buildGameFlowHtml(bundle) : ''), [bundle, tab]);
  const baseName = bundle
    ? `${bundle.game.date}_${bundle.game.teamAName || 'A'}_vs_${bundle.game.teamBName || 'B'}`
    : 'benchbook';

  const share = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      showDialog('共有できませんでした', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const shareBackup = () => share(() => shareJson(exportGame(db, gameId), baseName));

  // 試合終了直後はバックアップの書き出しを促す（SPEC 7章）
  useEffect(() => {
    if (!justFinished || promptedRef.current || !bundle) return;
    promptedRef.current = true;
    showDialog('試合終了', 'お疲れさまでした。バックアップ（JSON）を書き出しますか？', [
      { text: 'あとで', style: 'cancel' },
      { text: '書き出す', onPress: () => void shareBackup() },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 終了直後に一度だけ
  }, [justFinished, bundle]);

  if (!bundle) return null;
  const { game, events, roster, checks } = bundle;
  const total = computeScore(events);
  const maxPeriod = Math.max(game.currentPeriod, RULES.regulationPeriods);
  const periods = Array.from({ length: maxPeriod }, (_, i) => i + 1);
  const filterPeriod = periodFilter === 'all' ? undefined : periodFilter;

  const periodChips = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters}>
      <Row>
        <Chip label="すべて" active={periodFilter === 'all'} onPress={() => setPeriodFilter('all')} />
        {periods.map((p) => (
          <Chip key={p} label={periodLabel(p)} active={periodFilter === p} onPress={() => setPeriodFilter(p)} />
        ))}
      </Row>
    </ScrollView>
  );

  // A4のシート（HTML）を表示し、PDF・画像で共有する。ランニングスコアとボックススコアで共用
  const sheet = (sheetHtml: string, name: string, withJson: boolean) => {
    const sheetWidth = bodyWidth;
    return (
      <>
        <Row>
          <Button title="PDF" small variant="secondary" disabled={busy} onPress={() => share(() => sharePdf(sheetHtml, name))} />
          <Button
            title="画像"
            small
            variant="secondary"
            disabled={busy}
            onPress={() =>
              share(async () => shareImage(await captureRef(sheetRef, { format: 'png', quality: 1 })))
            }
          />
          {withJson && <Button title="JSON" small variant="secondary" disabled={busy} onPress={shareBackup} />}
        </Row>
        <View
          ref={sheetRef}
          collapsable={false}
          style={[styles.sheet, { width: sheetWidth, height: sheetWidth * A4_RATIO }]}
        >
          {/* iPadの既定（パソコン向け）では、紙面が枠の幅に合わせて縮まらず、右端が切れる */}
          {sheetWidth > 0 && (
            <WebView originWhitelist={['*']} contentMode="mobile" source={{ html: sheetHtml }} style={styles.webview} scrollEnabled={false} />
          )}
        </View>
        <Text style={styles.note}>拡大して見るときはPDFで共有してください</Text>
      </>
    );
  };

  const running = () => <View style={styles.tabBody}>{sheet(html, baseName, true)}</View>;
  // 試合の流れ（得点の流れ、時間帯別、連続得点、コート上の組み合わせ）
  const flow = () => <View style={styles.tabBody}>{sheet(flowHtml, `${baseName}_flow`, false)}</View>;

  const box = () => {
    const team = buildBoxScore(events, roster, filterPeriod)[boxSide];
    // 出場時間と +/- は試合全体の値なので、Qで絞り込んでいないときだけ出す
    const lineup =
      filterPeriod === undefined
        ? computeLineupStats(events, roster, { ...game, finished: game.status === 'finished' })
        : null;
    const lineupCells = (rosterId: string | null) => {
      if (!lineup) return null;
      const stat = rosterId ? lineup.get(rosterId) : undefined;
      return (
        <>
          <Text style={styles.td}>{stat ? `${stat.approximate ? '約' : ''}${formatClock(stat.seconds)}` : ''}</Text>
          <Text style={styles.td}>{stat ? `${stat.plusMinus > 0 ? '+' : ''}${stat.plusMinus}` : ''}</Text>
        </>
      );
    };
    const line = (l: BoxScoreLine, isTotal = false) => (
      <View key={l.rosterId ?? 'total'} style={[styles.tr, isTotal && styles.trTotal]}>
        <Text style={[styles.td, styles.tdNo]}>{isTotal ? '' : l.number}</Text>
        <Text style={[styles.td, styles.tdName]} numberOfLines={1}>
          {isTotal ? '合計' : l.name}
        </Text>
        {BOX_COLUMNS.map((c) => (
          <Text key={c.key} style={[styles.td, isTotal && styles.bold]}>
            {c.value(l)}
          </Text>
        ))}
        {lineupCells(isTotal ? null : l.rosterId)}
      </View>
    );
    // 選手を選ばずに記録した、チームのリバウンドとTO。記録があるときだけ行を出す
    const teamOnly = teamOnlyLine(team);
    const teamOnlyRow = (teamOnly.reb > 0 || teamOnly.tov > 0) && (
      <View style={styles.tr}>
        <Text style={[styles.td, styles.tdNo]} />
        <Text style={[styles.td, styles.tdName]} numberOfLines={1}>
          チーム
        </Text>
        {BOX_COLUMNS.map((c) => (
          <Text key={c.key} style={styles.td}>
            {['oreb', 'dreb', 'reb', 'tov'].includes(c.key) ? c.value(teamOnly) : ''}
          </Text>
        ))}
        {lineupCells(null)}
      </View>
    );
    return (
      <View style={styles.tabBody}>
        {sheet(boxHtml, `${baseName}_boxscore`, false)}
        <Text style={styles.subTitle}>Q別に見る</Text>
        <Segmented
          options={[
            { value: 'A', label: `A ${game.teamAName}` },
            { value: 'B', label: `B ${game.teamBName}` },
          ]}
          value={boxSide}
          onChange={setBoxSide}
        />
        {periodChips}
        <ScrollView horizontal>
          <View>
            <View style={[styles.tr, styles.trHead]}>
              <Text style={[styles.td, styles.tdNo, styles.th]}>No.</Text>
              <Text style={[styles.td, styles.tdName, styles.th]}>選手</Text>
              {BOX_COLUMNS.map((c) => (
                <Text key={c.key} style={[styles.td, styles.th]}>
                  {c.label}
                </Text>
              ))}
              {lineup && (
                <>
                  <Text style={[styles.td, styles.th]}>MIN</Text>
                  <Text style={[styles.td, styles.th]}>+/-</Text>
                </>
              )}
            </View>
            {team.players.map((l) => line(l))}
            {teamOnlyRow}
            {line(team.total, true)}
          </View>
        </ScrollView>
      </View>
    );
  };

  const plays = () => {
    const list = activeEvents(events).filter(
      (e) => e.type !== 'L2M' && (filterPeriod === undefined || e.period === filterPeriod),
    );
    return (
      <View style={styles.tabBody}>
        {periodChips}
        <Row>
          <Button title="記録を修正・削除する" variant="secondary" small onPress={() => setLogOpen(true)} />
          <Button
            title="PDF"
            variant="secondary"
            small
            disabled={busy}
            onPress={() => share(() => sharePdf(buildPlayByPlayHtml(bundle), `${baseName}_plays`))}
          />
        </Row>
        {list.length === 0 && <Text style={styles.note}>記録がありません</Text>}
        {list.map((e, i) => (
          <Row key={e.id} style={styles.play}>
            <Text style={styles.playNo}>{i + 1}</Text>
            <Text style={styles.playPeriod}>{periodLabel(e.period)}</Text>
            <Text style={[styles.playText, e.side && { color: sideColor(e.side) }]}>
              {describeEvent(e, roster)}
            </Text>
          </Row>
        ))}
      </View>
    );
  };

  const periodScores = () => {
    const rows = computePeriodScores(events, maxPeriod);
    return (
      <View style={styles.tabBody}>
        <Card>
          <View style={[styles.tr, styles.trHead]}>
            <Text style={[styles.td, styles.tdName, styles.th]}>チーム</Text>
            {rows.map((r) => (
              <Text key={r.period} style={[styles.td, styles.th]}>
                {periodLabel(r.period)}
              </Text>
            ))}
            <Text style={[styles.td, styles.th]}>計</Text>
          </View>
          {(['A', 'B'] as const).map((side) => (
            <View key={side} style={styles.tr}>
              <Text style={[styles.td, styles.tdName, { color: sideColor(side) }]} numberOfLines={1}>
                {(side === 'A' ? game.teamAName : game.teamBName) || side}
              </Text>
              {rows.map((r) => (
                <Text key={r.period} style={styles.td}>
                  {r.score[side]}
                </Text>
              ))}
              <Text style={[styles.td, styles.bold]}>{total[side]}</Text>
            </View>
          ))}
        </Card>
        <Text style={styles.note}>
          照合：
          {rows
            .map((r) => {
              const check = checks.find((c) => c.period === r.period);
              return `${periodLabel(r.period)} ${check ? (check.matched ? '一致' : '不一致') : '未'}`;
            })
            .join('　')}
        </Text>
      </View>
    );
  };

  const confirmDelete = () =>
    showDialog('試合を削除', 'この試合の記録をすべて削除します。元に戻せません。', [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '削除',
        style: 'destructive',
        onPress: () => {
          deleteGame(db, gameId);
          leave();
        },
      },
    ]);

  // チームの試合を消せるのは、記録した本人と運営者だけ（サーバーも同じ規則で断る）
  const gameSpace = team.spaces.find((sp) => sp.id === game.spaceId);
  const canDelete =
    game.spaceId === null || game.createdBy === null || game.createdBy === team.userId || gameSpace?.role === 'owner';
  const sendTargets = sender.targets(game);
  const chooseTeam = () => sender.start(game, leave);

  const confirmReopen = () =>
    showDialog('試合を再開', `${periodLabel(game.currentPeriod)} の入力に戻ります。`, [
      { text: 'キャンセル', style: 'cancel' },
      {
        text: '再開する',
        onPress: () => {
          if (!attempt(() => reopenGame(db, gameId))) return;
          if (embedded) router.push(`/games/${gameId}/live`);
          else router.replace(`/games/${gameId}/live`);
        },
      },
    ]);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior={embedded ? 'never' : 'automatic'}
      contentContainerStyle={[styles.container, embedded && styles.embedded]}
    >
      {!embedded && <Stack.Screen options={{ title: game.date, headerRight: () => <HelpButton topic="after" /> }} />}
      <View style={styles.header} onLayout={(e) => setBodyWidth(Math.floor(e.nativeEvent.layout.width))}>
        <Text style={styles.meta}>
          {[embedded && game.date, game.leagueName, game.venue].filter(Boolean).join('　') || ' '}
        </Text>
        <Row style={styles.scoreRow}>
          <Text style={[styles.teamName, { color: sideColor('A') }]} numberOfLines={2}>
            {game.teamAName || 'A'}
          </Text>
          <Text style={styles.score}>
            {total.A} - {total.B}
          </Text>
          <Text style={[styles.teamName, { color: sideColor('B') }]} numberOfLines={2}>
            {game.teamBName || 'B'}
          </Text>
        </Row>
        <Row>
          {game.status !== 'prep' && (
            <Button title="得点・ファウルを直す" variant="secondary" small onPress={() => setFixOpen(true)} />
          )}
          {embedded && (
            <Button title="大きく開く" variant="secondary" small onPress={() => router.push(`/games/${gameId}?tab=${tab}`)} />
          )}
        </Row>
      </View>

      <Segmented
        options={[
          { value: 'running', label: 'ランニング' },
          { value: 'box', label: 'ボックス' },
          { value: 'flow', label: '流れ' },
          { value: 'plays', label: 'プレー' },
          { value: 'periods', label: 'Q別' },
        ]}
        value={tab}
        onChange={(next) => {
          setTab(next);
          onTabChange?.(next);
        }}
      />
      {tab === 'running' && running()}
      {tab === 'box' && box()}
      {tab === 'flow' && flow()}
      {tab === 'plays' && plays()}
      {tab === 'periods' && periodScores()}

      <View style={styles.footer}>
        {sendTargets.length > 0 && <Button title="チームに送る" variant="secondary" onPress={chooseTeam} />}
        {game.status === 'finished' && (
          <Button title="誤って終了した試合を再開する" variant="ghost" small onPress={confirmReopen} />
        )}
        {canDelete && <Button title="この試合を削除" variant="ghost" small onPress={confirmDelete} />}
      </View>

      <QuickFixSheet
        visible={fixOpen}
        bundle={bundle}
        period={filterPeriod ?? 1}
        choosePeriod
        onClose={() => setFixOpen(false)}
        onChanged={reload}
        onOpenLog={() => {
          setFixOpen(false);
          setLogOpen(true);
        }}
      />
      <EventLogSheet
        visible={logOpen}
        bundle={bundle}
        period={filterPeriod}
        onClose={() => setLogOpen(false)}
        onChanged={reload}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { ...page, maxWidth: WIDE_PAGE_WIDTH, padding: 12, gap: 10, paddingBottom: 60 },
  embedded: { paddingTop: 20, paddingHorizontal: 20 },
  header: { alignItems: 'center', gap: 6 },
  meta: { fontSize: 12, color: colors.sub },
  scoreRow: { gap: 10 },
  teamName: { flex: 1, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  score: { fontSize: 44, lineHeight: 46, fontFamily: fonts.num, color: colors.text },
  tabBody: { gap: 10 },
  filters: { flexGrow: 0 },
  sheet: { backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  webview: { flex: 1, backgroundColor: '#fff' },
  note: { fontSize: 12, color: colors.sub },
  subTitle: { fontSize: 13, fontWeight: '700', color: colors.sub, marginTop: 8 },
  tr: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
    backgroundColor: colors.card,
  },
  trHead: { backgroundColor: colors.disabledBg },
  trTotal: { backgroundColor: colors.disabledBg },
  td: { width: 54, textAlign: 'center', fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] },
  th: { fontSize: 11, fontWeight: '700', color: colors.sub },
  tdNo: { width: 34, fontWeight: '700' },
  tdName: { width: 96, textAlign: 'left', paddingLeft: 6 },
  bold: { fontWeight: '800' },
  play: {
    minHeight: 36,
    paddingHorizontal: 10,
    backgroundColor: colors.card,
    borderRadius: 8,
  },
  playNo: { width: 30, fontSize: 12, color: colors.sub, fontVariant: ['tabular-nums'] },
  playPeriod: { width: 36, fontSize: 12, fontWeight: '700', color: colors.sub },
  playText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  footer: { marginTop: 24, gap: 4 },
});
