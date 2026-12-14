import { isPollRoom } from '@dealroom/protocol/envelope';

/** First 8 and last 8 hex characters, after stripping 0x. */
export function fingerprint(value: string): string {
  const hex = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
  if (hex.length <= 16) return hex;
  return `${hex.slice(0, 8)}…${hex.slice(-8)}`;
}

export function groupRoomTitle(name: string | null, room: string, member: string | null): string {
  if (room === 'main' && name && name.trim().length > 0) return name.trim();
  return roomLabel(room, member);
}

export function roomLabel(room: string, member: string | null): string {
  if (room === 'main') return 'main';
  const pollId = isPollRoom(room);
  if (pollId) return pollId;
  if (room.startsWith('dm:') && member) {
    const parts = room.split(':');
    const left = parts[1] ?? '';
    const right = parts[2] ?? '';
    const self = member.toLowerCase();
    const other = left === self ? right : left;
    return other.length > 0 ? fingerprint(other) : room;
  }
  return room;
}

export function stringField(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}
