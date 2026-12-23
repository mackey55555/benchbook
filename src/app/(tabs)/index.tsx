import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { AppState, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '@/db/client';
import { createGame, createPracticeGame, deletePracticeGame, getLiveGame, listGames } from '@/db/repo';
import { PRACTICE_GAME_ID } from '@/domain/practice';
import { FLAG_WELCOMED, hasFlag, setFlag } from '@/lib/flags';
import { switchSpace, useTeamState } from '@/sync/session';
import { showDialog } from '@/ui/dialog';
import { periodLabel } from '@/domain/rules';
import { applyUpdate, checkForUpdate, useUpdateState } from '@/ui/appUpdate';
import { Button, SectionTitle } from '@/ui/components';
import { useRoomy } from '@/ui/device';
import { GameRow, useOpenGame } from '@/ui/GameRow';
import { SpaceSwitcher } from '@/ui/SpaceSwitcher';
import { Text } from '@/ui/Text';
import { ROOMY_PAGE_WIDTH, colors, radius, page } from '@/ui/theme';
import { useRefresh } from '@/ui/useGame';

// 起動直後に一度だけ、進行中の試合へ直接戻る（SPEC 7章）
let resumedOnLaunch = false;
/** ホームに出す試合の数。それ以前は「試合」タブで見る */
const RECENT_COUNT = 5;
/** 広い画面で、右の列に出す試合の数 */
const RECENT_COUNT_ROOMY = 8;

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [version, refresh] = useRefresh();
  const update = useUpdateState();
  const openGame = useOpenGame();
  const team = useTeamState();
  const space = team.spaces.find((sp) => sp.id === team.spaceId);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- version で再読み込みする
  const games = useMemo(() => listGames(db), [version]);
  const live = games.find((g) => g.game.status === 'live');
  // 広い画面では、左に「再開」と新規試合、右に直近の試合を並べる
  const split = useRoomy() && games.length > 0;
  const recentCount = split ? RECENT_COUNT_ROOMY : RECENT_COUNT;
  const recent = games.slice(0, recentCount);

  useFocusEffect(
    useCallback(() => {
      // 途中でやめた練習が残っていれば片づける
      deletePracticeGame(db);
      const current = getLiveGame(db);
      if (current && !resumedOnLaunch) {
        resumedOnLaunch = true;
        openGame(current);
        return;
      }
      resumedOnLaunch = true;
      // はじめて開いたとき（試合がまだ無いとき）に一度だけ、練習するかを尋ねる
      if (!hasFlag(FLAG_WELCOMED) && listGames(db).length === 0) {
        setFlag(FLAG_WELCOMED);
        showDialog(
          'はじめに、練習してみますか？',
          '練習用の試合で、入力のしかたを3分ほどで試せます。スキップしても、「設定 → 使い方」からいつでも見られます。',
          [
            { text: 'スキップ', style: 'cancel' },
            {
              text: '練習する',
              onPress: () => {
                createPracticeGame(db);
                router.push(`/games/${PRACTICE_GAME_ID}/live`);
              },
            },
          ],
        );
      }
      // 更新があれば取得まで済ませ、上部に案内を出す。進行中の試合があるときは確認しない（SPEC 7章）
      const autoCheck = () => {
        if (!getLiveGame(db)) void checkForUpdate(false);
      };
      autoCheck();
      // ホームを開いたままアプリに戻ったときも確認する
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') autoCheck();
      });
      return () => sub.remove();
    }, [openGame, router]),
  );

  const startPractice = () => {
    createPracticeGame(db);
    router.push(`/games/${PRACTICE_GAME_ID}/live`);
  };

  const newGame = () => {
    const game = createGame(db);
    router.push(`/games/${game.id}/prep`);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[styles.container, split && styles.containerRoomy, { paddingTop: insets.top + 12 }]}
    >
      <View style={styles.header}>
        <Image source={require('../../../assets/mark.png')} style={styles.mark} accessibilityIgnoresInvertColors />
        <Text style={styles.wordmark}>Benchbook</Text>
      </View>

      <SpaceSwitcher />

      <View style={split ? styles.columns : styles.column}>
        <View style={split ? styles.half : styles.column}>
          {update.ready && (
            <View style={styles.update}>
              <View style={styles.flex}>
                <Text style={styles.updateTitle}>最新版があります</Text>
                <Text style={styles.updateBody}>
                  {live ? '試合が終わってから更新してください' : '記録したデータはそのまま残ります'}
                </Text>
              </View>
              {!live && (
                <Button
                  title={update.applying ? '更新中…' : '更新する'}
                  small
                  disabled={update.applying}
                  onPress={() => void applyUpdate()}
                />
              )}
            </View>
          )}

          {live && (
            <View style={styles.resume}>
              <View style={styles.resumeTop}>
                <View style={styles.dot} />
                <Text style={styles.resumeLabel}>進行中の試合</Text>
                <Text style={styles.resumePeriod}>{periodLabel(live.game.currentPeriod)}</Text>
              </View>
              <View style={styles.resumeScores}>
                <View style={styles.flex}>
                  <Text style={styles.resumeTeam} numberOfLines={1}>
                    {live.game.teamAName || 'チームA'}
                  </Text>
                  <Text num style={styles.resumeScore}>
                    {live.score.A}
                  </Text>
                </View>
                <Text num style={styles.resumeSep}>
                  -
                </Text>
                <View style={[styles.flex, styles.right]}>
                  <Text style={styles.resumeTeam} numberOfLines={1}>
                    {live.game.teamBName || 'チームB'}
                  </Text>
                  <Text num style={styles.resumeScore}>
                    {live.score.B}
                  </Text>
                </View>
              </View>
              <Button title="入力に戻る" variant="accent" onPress={() => openGame(live.game)} />
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="新規試合"
            onPress={newGame}
            style={({ pressed }) => [styles.newGame, pressed && styles.pressed]}
          >
            <View style={styles.newGameIcon}>
              <Ionicons name="add" size={26} color={colors.text} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.newGameTitle}>新規試合</Text>
              <Text style={styles.newGameBody}>メンバーを登録して記録を始める</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.sub} />
          </Pressable>

        </View>

        <View style={split ? styles.half : styles.column}>
          <View style={styles.listHead}>
            <SectionTitle>直近の試合</SectionTitle>
            {games.length > recentCount && (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.navigate('/games')}
                hitSlop={12}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Text style={styles.more}>すべて見る（{games.length}）</Text>
              </Pressable>
            )}
          </View>
          {games.length === 0 && space && (
            <View style={styles.welcome}>
              <Text style={styles.welcomeTitle}>このチームには、まだ試合がありません</Text>
              {space.active ? (
                <>
                  <Text style={styles.welcomeBody}>
                    「新規試合」で記録を始めると、メンバー全員に届きます。個人で記録した試合は、チームへ送れます。「個人」に切り替えて、終了した試合を長押しし、「チームに送る」を選んでください。
                  </Text>
                  <Button title="個人に切り替える" variant="secondary" onPress={() => switchSpace(null)} />
                </>
              ) : (
                <Text style={styles.welcomeBody}>
                  いまは契約がないため、自分が記録した試合だけを表示しています。
                </Text>
              )}
            </View>
          )}
          {games.length === 0 && !space && (
            <View style={styles.welcome}>
              <Text style={styles.welcomeTitle}>はじめての方へ</Text>
              <Text style={styles.welcomeBody}>
                練習用の試合で、次に押す場所を案内します。3分ほどで入力のしかたが分かります。練習の記録は残りません。
              </Text>
              <Button title="練習してみる" variant="accent" onPress={startPractice} />
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/help')}
                hitSlop={10}
                style={({ pressed }) => [styles.welcomeLink, pressed && styles.pressed]}
              >
                <Text style={styles.welcomeLinkText}>使い方を読む</Text>
              </Pressable>
            </View>
          )}
          {recent.map((row) => (
            <GameRow key={row.game.id} row={row} onChanged={refresh} />
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { ...page, padding: 20, gap: 14, paddingBottom: 32 },
  containerRoomy: { maxWidth: ROOMY_PAGE_WIDTH },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  column: { gap: 14 },
  half: { flex: 1, minWidth: 0, gap: 14 },
  flex: { flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end' },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  mark: { width: 36, height: 36, borderRadius: 10 },
  wordmark: { fontSize: 26, fontWeight: '800', color: colors.text },
  update: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.accentBg,
    borderRadius: radius.lg,
    padding: 16,
  },
  updateTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  updateBody: { fontSize: 12, color: colors.sub },
  resume: { backgroundColor: colors.primary, borderRadius: radius.xl, padding: 20, gap: 12 },
  resumeTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  resumeLabel: { flex: 1, color: colors.onInkAccent, fontSize: 13, fontWeight: '700' },
  resumePeriod: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '700',
    backgroundColor: colors.inkSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  resumeScores: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resumeTeam: { color: colors.primaryText, fontSize: 14, fontWeight: '700' },
  resumeScore: { color: colors.primaryText, fontSize: 60, lineHeight: 64 },
  resumeSep: { color: colors.onInkMute, fontSize: 30 },
  newGame: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    minHeight: 76,
  },
  newGameIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newGameTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  newGameBody: { fontSize: 12, color: colors.sub },
  listHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  more: { fontSize: 13, fontWeight: '700', color: colors.text, textDecorationLine: 'underline' },
  welcome: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 18, gap: 10 },
  welcomeTitle: { fontSize: 17, fontWeight: '800', color: colors.text },
  welcomeBody: { fontSize: 13, lineHeight: 20, color: colors.sub },
  welcomeLink: { alignSelf: 'center', paddingVertical: 4 },
  welcomeLinkText: { fontSize: 13, fontWeight: '700', color: colors.text, textDecorationLine: 'underline' },
});
