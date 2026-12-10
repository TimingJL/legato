// The note lengths offered in edit mode, with their keyboard keys.
import { t as tr } from '../i18n';

export const DURATIONS = [
  { value: 1, title: tr("全音符"), key: 'W' },
  { value: 1 / 2, title: tr("二分音符"), key: 'H' },
  { value: 1 / 4, title: tr("四分音符"), key: 'Q' },
  { value: 1 / 8, title: tr("八分音符"), key: 'E' },
  { value: 1 / 16, title: tr("十六分音符"), key: 'S' },
];
