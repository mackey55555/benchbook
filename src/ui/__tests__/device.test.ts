jest.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 393, height: 852 }) },
  Platform: { OS: 'ios', isPad: false },
  useWindowDimensions: () => ({ width: 393, height: 852 }),
}));

// eslint-disable-next-line import/first -- react-native の差し替えを先に済ませる
import { isFoldable, isRoomy, looksFoldable } from '../device';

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

describe('isRoomy', () => {
  it('開いた iPhone Duo と横向きの iPad は広い画面とみなす', () => {
    expect(isRoomy(951, 669)).toBe(true);
    expect(isRoomy(1133, 744)).toBe(true);
    expect(isRoomy(1032, 1376)).toBe(true);
  });

  it('閉じた iPhone Duo、縦向きの小さい iPad、横向きのふつうのiPhoneは含めない', () => {
    expect(isRoomy(466, 678)).toBe(false);
    expect(isRoomy(669, 951)).toBe(false);
    expect(isRoomy(834, 1210)).toBe(false);
    expect(isRoomy(956, 440)).toBe(false);
  });
});
