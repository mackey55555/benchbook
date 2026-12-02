import { Dimensions, Platform, useWindowDimensions } from 'react-native';

/**
 * iPadかどうか。iPadでは、縦に読む画面を縦横どちらの向きでも使えるようにする。
 * （手元の確認用のAndroidでは、画面の短い辺の長さで判定する）
 */
export const isTablet: boolean =
  Platform.OS === 'ios'
    ? Platform.isPad
    : Math.min(Dimensions.get('screen').width, Dimensions.get('screen').height) >= 600;

/**
 * 横向きの入力画面（試合中・照合）で、文字と固定の高さに掛ける倍率。
 * ボタンは画面に合わせて広がるが、文字はそのままだとiPadでは小さく見えるので、合わせて大きくする。
 */
const TABLET_SCALE = 1.35;

/** iPadのときだけ大きくした寸法を返す。iPhoneではそのまま */
export const z = (n: number): number => (isTablet ? Math.round(n * TABLET_SCALE) : n);

/**
 * 横向きの入力画面の、上の余白。
 * iPadは横向きでも時刻や電池の表示が出るが、セーフエリアの上の値はその高さより小さく返る（iPadOS 27で確認）。
 * 表示に重ならないよう、iPadでは最低でもこの高さを空ける。
 */
const TABLET_STATUS_BAR = 32;

export const landscapeTopInset = (insetTop: number): number =>
  isTablet ? Math.max(insetTop, TABLET_STATUS_BAR) : insetTop;

/** 全画面のシート（ログ・得点の修正・共有）の上に足す余白。iPadの横向きのときだけ要る */
export function useTabletLandscapePad(): { paddingTop: number } | null {
  const { width, height } = useWindowDimensions();
  return isTablet && width > height ? { paddingTop: TABLET_STATUS_BAR - 10 } : null;
}
