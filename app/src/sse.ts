/** Incremental SSE frames. Matches gateway/src/subscribe.ts. */

export type SseFrame = {
  event: string;
  id: string | null;
  data: string;
};

export function takeFrames(buffer: string): { frames: SseFrame[]; rest: string } {
  const frames: SseFrame[] = [];
  let rest = buffer;
  while (true) {
    const split = rest.indexOf('\n\n');
    if (split === -1) break;
    const raw = rest.slice(0, split);
    rest = rest.slice(split + 2);
    const frame = parseFrame(raw);
    if (frame) frames.push(frame);
  }
  return { frames, rest };
}

export function parseFrame(raw: string): SseFrame | null {
  let event = 'message';
  let id: string | null = null;
  const dataLines: string[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      event = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('id:')) {
      id = line.slice(3).trim();
      continue;
    }
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0 && event === 'message') return null;
  return { event, id, data: dataLines.join('\n') };
}
