// Keep A in the original fields on disk. B uses the original second-room
// record so saved timetables and live two-room events need no migration.
export function emptyRoom() {
  return { currentTeamMatchId: null, currentMatchId: null, round: null, commands: [],
    controller: { deviceId: null, lastSeen: 0 } };
}

export function roomName(index) {
  let name = '';
  do {
    name = String.fromCharCode(65 + index % 26) + name;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return name;
}

export const roomId = (id, side) => side === 'A' ? id : id + '-' + side;
export const currentRoom = event => event.parallel?.selected ?? 'A';
export const otherStates = p => p ? [p.other, ...Object.values(p.extra ?? {})] : [];
const stored = (p, side) => side === 'B' ? p.other : p.extra[side];

// The selected room occupies the live fields; its storage slot holds A.
export function roomFixtures(event) {
  const p = event.parallel;
  const ids = { A: event.cup.currentTeamMatchId };
  if (p) {
    ids.B = p.other.currentTeamMatchId;
    for (const [side, state] of Object.entries(p.extra ?? {})) ids[side] = state.currentTeamMatchId;
    if (p.selected) [ids.A, ids[p.selected]] = [ids[p.selected], ids.A];
  }
  return ids;
}

function swap(event, side) {
  const slot = stored(event.parallel, side);
  for (const key of ['currentMatchId', 'round', 'commands', 'controller']) {
    [event[key], slot[key]] = [slot[key], event[key]];
  }
  [event.cup.currentTeamMatchId, slot.currentTeamMatchId] = [slot.currentTeamMatchId, event.cup.currentTeamMatchId];
}

export function switchRoom(event, side) {
  const p = event.parallel;
  if (currentRoom(event) === side) return;
  if (p.selected) swap(event, p.selected);
  if (side === 'A') delete p.selected;
  else {
    swap(event, side);
    p.selected = side;
  }
}

// All callbacks are synchronous and run inside the event transaction.
export function inRoom(event, side, fn) {
  const previous = currentRoom(event);
  switchRoom(event, side);
  try { return fn(); } finally { switchRoom(event, previous); }
}
