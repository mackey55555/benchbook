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
 * 折りたたみのiPhone（iPhone Duo）らしい画面かどうか。
 * 外側の画面（466×678）も、開いた内側の画面（951×669）も、縦横の比が1.45前後になる。
 * ふつうのiPhoneは1.77以上なので、比が小さいiPhoneを折りたたみとみなす（端末名を調べる部品を足さずに済ませるため）。
 */
export const looksFoldable = (width: number, height: number): boolean =>
  Math.max(width, height) / Math.min(width, height) < 1.6;

const screen = Dimensions.get('screen');
export const isFoldable: boolean =
  Platform.OS === 'ios' && !Platform.isPad && looksFoldable(screen.width, screen.height);

/**
 * 縦に読む画面を、縦横どちらの向きでも使えるようにするかどうか。
 * 折りたたみのiPhoneは、縦向きに固定すると、開いたときに中央へ細長く表示されて両脇が黒く余る。
 */
export const freeRotation: boolean = isTablet || isFoldable;

/**
 * 横向きの入力画面（試合中・照合）で、文字と固定の高さに掛ける倍率。
 * ボタンは画面に合わせて広がるが、文字はそのままだとiPadでは小さく見えるので、合わせて大きくする。
 */
const TABLET_SCALE = 1.35;

/**
 * 横に2つ並べられる広さがあるか（開いた iPhone Duo、横向きの iPad など）。
 * 開閉や回転で変わるので、端末の種類ではなく、いまの画面の広さで決める。
 * 横向きのふつうのiPhoneは、幅が900を超えても高さが足りないので含めない。
 */
export const isRoomy = (width: number, height: number): boolean => width >= 900 && height >= 600;

export function useRoomy(): boolean {
  const { width, height } = useWindowDimensions();
  return isRoomy(width, height);
}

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
