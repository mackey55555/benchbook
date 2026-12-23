import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed';
import {
  MPLUSRounded1c_500Medium,
  MPLUSRounded1c_700Bold,
  MPLUSRounded1c_800ExtraBold,
} from '@expo-google-fonts/m-plus-rounded-1c';
import { Ionicons } from '@expo/vector-icons';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { useFonts } from 'expo-font';
import { Stack, usePathname } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { expoDb } from '@/db/client';
import { Text } from '@/ui/Text';
import { colors, fonts } from '@/ui/theme';

import migrations from '../../drizzle/migrations';
import { freeRotation, isFoldable } from '@/ui/device';
import { DialogHost } from '@/ui/dialog';
import { SyncHost } from '@/ui/SyncHost';

// フォントとDBの準備が終わるまでスプラッシュを出したままにする。
// 準備が一瞬で終わってもロゴが見えるよう、最低でもこの時間は表示する
const SPLASH_MIN_MS = 1500;
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** 横向きに固定する画面（試合中の入力・照合） */
const LANDSCAPE_ROUTE = /\/(live|check)$/;

/**
 * 入力・照合への切り替えは、画面の差し替えと横向きへの回転が重なる。折りたたみのiPhoneでは、これに
 * アプリ全体の向きの固定まで重なると、回転の途中の絵が残ったまま操作できなくなることがある
 * （2026-12-23 iPhone Duo で「試合開始」のとき）。重ならないよう、差し替えは動きなしにし、固定は少し遅らせる。
 */
const ROTATE_ANIMATION = isFoldable ? 'none' : 'default';
const ORIENTATION_LOCK_DELAY_MS = 800;

/**
 * 折りたたみのiPhoneは、時刻や電波の表示が画面の右端に縦に並び、その幅が左右の余白として返る。
 * 縦に読む画面は左右の余白を見ていないので、ここでまとめて空ける（ふつうのiPhoneとiPadでは0）。
 * 中の部品（下メニューなど）が同じ余白を重ねて取らないよう、内側には左右0として伝える。
 * 横向きの入力・照合は、画面の側で余白を取っているので、そのまま通す。
 *
 * 余白は画面ごとに付ける。アプリ全体に付けて画面の切り替えと同時に外すと、全体の幅の変化が回転と重なり、
 * 上の「操作できなくなる」がさらに起きやすくなる。
 */
function SideInsets({ landscape, children }: { landscape: boolean; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, !landscape && { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <SafeAreaInsetsContext.Provider value={landscape ? insets : { ...insets, left: 0, right: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * 画面の向きは画面単位で制御する。既定は縦向き、試合中入力とQ照合は横向き固定。
 * iPadでは、既定の画面を縦横どちらでも使える（置いたまま・キーボード付きのケースで使うことが多いため）。
 * 折りたたみのiPhoneも同じ（縦向きに固定すると、開いたときに画面いっぱいに広がらない）。
 */
export default function RootLayout() {
  const { success, error } = useMigrations(expoDb, migrations);
  // フォントの読み込みに失敗しても、端末標準のフォントで続行する
  const [fontsLoaded, fontError] = useFonts({
    MPLUSRounded1c_500Medium,
    MPLUSRounded1c_700Bold,
    MPLUSRounded1c_800ExtraBold,
    BarlowCondensed_700Bold,
    ...Ionicons.font,
  });
  const fontsReady = fontsLoaded || fontError !== null;
  const [minTimePassed, setMinTimePassed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setMinTimePassed(true), SPLASH_MIN_MS);
    return () => clearTimeout(timer);
  }, []);
  const ready = (success || error !== undefined) && fontsReady && minTimePassed;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  // Stack.Screen の orientation は画面本体にしか効かず、iOSではアラートを出すたびに
  // 端末の向きへ回転してしまう。アプリ全体の向きも画面に合わせて固定する。
  const pathname = usePathname();
  const landscape = LANDSCAPE_ROUTE.test(pathname);
  useEffect(() => {
    const lock = () =>
      void ScreenOrientation.lockAsync(
        landscape
          ? ScreenOrientation.OrientationLock.LANDSCAPE
          : freeRotation
            ? ScreenOrientation.OrientationLock.ALL
            : ScreenOrientation.OrientationLock.PORTRAIT_UP,
      ).catch(() => undefined);
    if (!isFoldable) {
      lock();
      return;
    }
    // 折りたたみでは、画面の側（Stack.Screen の orientation）の回転が終わってから固定する（ROTATE_ANIMATION を参照）
    const timer = setTimeout(lock, ORIENTATION_LOCK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [landscape]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>データベースの準備に失敗しました</Text>
        <Text style={styles.errorBody}>{error.message}</Text>
      </View>
    );
  }
  if (!success || !fontsReady) return <View style={styles.center} />;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <Stack
        screenLayout={({ route, children }) => (
          <SideInsets landscape={LANDSCAPE_ROUTE.test(route.name)}>{children}</SideInsets>
        )}
        screenOptions={{
          orientation: freeRotation ? 'all' : 'portrait',
          headerBackTitle: '戻る',
          headerStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.heavy, color: colors.text },
          headerBackTitleStyle: { fontFamily: fonts.bold },
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ title: 'ホーム', headerShown: false }} />
        <Stack.Screen name="teams/index" options={{ title: 'チーム管理' }} />
        <Stack.Screen name="teams/[teamId]" options={{ title: 'チーム' }} />
        <Stack.Screen name="backup" options={{ title: 'バックアップ' }} />
        <Stack.Screen name="help" options={{ title: '使い方' }} />
        <Stack.Screen name="team/index" options={{ title: 'チームプラン' }} />
        <Stack.Screen name="team/[spaceId]" options={{ title: 'チーム' }} />
        <Stack.Screen name="team/plan" options={{ title: 'チームプランの契約' }} />
        <Stack.Screen name="join/[token]" options={{ title: 'チームに参加' }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="players/[key]" options={{ title: '選手' }} />
        <Stack.Screen name="games/[gameId]/prep" options={{ title: '試合準備' }} />
        <Stack.Screen name="games/[gameId]/index" options={{ title: '試合詳細' }} />
        <Stack.Screen
          name="games/[gameId]/live"
          options={{ orientation: 'landscape', headerShown: false, gestureEnabled: false, animation: ROTATE_ANIMATION }}
        />
        <Stack.Screen
          name="games/[gameId]/check"
          options={{ orientation: 'landscape', headerShown: false, gestureEnabled: false, animation: ROTATE_ANIMATION }}
        />
      </Stack>
      <SyncHost />
      <DialogHost />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  errorTitle: { fontSize: 17, fontWeight: '700' },
  errorBody: { fontSize: 13, color: colors.sub },
});
