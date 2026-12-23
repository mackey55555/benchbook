jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 393, height: 852 }) },
  Platform: { OS: 'ios', isPad: false },
  useWindowDimensions: () => ({ width: 393, height: 852 }),
}));

// eslint-disable-next-line import/first -- react-native の差し替えを先に済ませる
import { isFoldable, looksFoldable } from '../device';

describe('looksFoldable', () => {
  it('iPhone Duo の外側・内側の画面は折りたたみとみなす', () => {
    expect(looksFoldable(466, 678)).toBe(true);
    expect(looksFoldable(951, 669)).toBe(true);
    // 縦向きに固定されて、内側の画面の中央に細長く出ているとき
    expect(looksFoldable(469, 669)).toBe(true);
  });

  it('ふつうのiPhoneは折りたたみとみなさない', () => {
    expect(looksFoldable(375, 667)).toBe(false);
    expect(looksFoldable(393, 852)).toBe(false);
    expect(looksFoldable(440, 956)).toBe(false);
    expect(looksFoldable(852, 393)).toBe(false);
  });

  it('起動時の画面がふつうのiPhoneなら isFoldable は false', () => {
    expect(isFoldable).toBe(false);
  });
});
