// BP rules for Naruto tournament rooms. Side 0 is blue and side 1 is red.
export const PUBLIC_BANS = Object.freeze([
  '千手柱间[侠隐江湖]',
  '宇智波鼬[晓·朱]',
  '宇智波带土[漂泊浪客]',
  '宇智波佐助[侠隐江湖]',
]);
export const BAN_TURN_MS = 60_000;
export const BAN_SEQUENCE = Object.freeze([
  { side: 0, action: 'BAN', count: 1 },
  { side: 1, action: 'BAN', count: 2 },
  { side: 0, action: 'BAN', count: 1 },
]);
export const PICK_SEQUENCE = Object.freeze([
  { side: 1, action: 'PICK', count: 1 },
  { side: 0, action: 'PICK', count: 2 },
  { side: 1, action: 'PICK', count: 2 },
  { side: 0, action: 'PICK', count: 1 },
]);
