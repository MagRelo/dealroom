import { usePrivy } from '@privy-io/expo';
import { type ChainHead, type Envelope } from '@dealroom/protocol/envelope';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAgentGet } from '@/agent';
import { PageHeader, SectionHeader } from '@/components/page-header';
import { PollsPane, RoomSummaryPane } from '@/components/room-summary';
import { ScoreForm } from '@/components/score-form';
import { SessionButton } from '@/components/session-button';
import { TabBar } from '@/components/tab-bar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { groupRoomTitle } from '@/display';
import { errorCode, errorMessage, isAbortError, signerOf } from '@/errors';
import { gatewayFetch, gatewaySubscribe } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import {
  describeRow,
  isPollKind,
  logRowFromEnvelope,
  mergeRows,
  isGroupAdmin,
  parseMessagePage,
  parsePollList,
  parseRooms,
  roomApiPath,
  speakerHead,
  TEXT_MAX,
  type LogRow,
  type PollListItem,
} from '@/rooms';
import { canScoreAction } from '@/scores';
import { getSpeaker } from '@/speaker';
import { takeFrames } from '@/sse';
import { memberAddress } from '@/wallets';

const ROOM_TABS = [
  { id: 'summary', label: 'Deals' },
  { id: 'post', label: 'Post' },
  { id: 'feed', label: 'Feed' },
  { id: 'polls', label: 'Polls' },
] as const;

export default function RoomScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const params = useLocalSearchParams<{ groupId: string; room: string }>();
  const groupId = Array.isArray(params.groupId) ? params.groupId[0] : params.groupId;
  const room = decodeURIComponent(Array.isArray(params.room) ? (params.room[0] ?? '') : (params.room ?? ''));

  const [rows, setRows] = useState<LogRow[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [gatewaySigner, setGatewaySigner] = useState<string | null>(null);
  const [agentSigner, setAgentSigner] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [groupName, setGroupName] = useState<string | null>(null);
  const [pane, setPane] = useState<'summary' | 'polls' | 'feed' | 'post'>('summary');
  const [polls, setPolls] = useState<PollListItem[]>([]);

  const userId = user?.id ?? null;
  const member = user ? memberAddress(user.linked_accounts) : null;
  const chainRef = useRef<ChainHead>(null);

  const pollRoom = isPollKind(room);
  const title = groupRoomTitle(groupName, room, member);

  useEffect(() => {
    if (isReady && !userId) router.replace('/');
  }, [isReady, userId, router]);

  useEffect(() => {
    setPane('summary');
  }, [groupId, room]);

  useEffect(() => {
    if (!isReady || !userId || !groupId || !room) return;
    const ac = new AbortController();
    let cancelled = false;
    setReady(false);
    setPolls([]);
    setAdmin(false);
    setGroupName(null);
    setAgentSigner(null);
    setStatus(null);
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) {
          setStatus('No session');
          return;
        }
        const gateway = await gatewayFetch('/gateway', null);
        if (cancelled) return;
        setGatewaySigner(gateway.status === 200 ? signerOf(gateway.body) : null);
        const agentPage = await gatewayFetch('/members/me/agent', token);
        if (cancelled) return;
        const agentParsed = agentPage.status === 200 ? parseAgentGet(agentPage.body) : null;
        setAgentSigner(agentParsed?.kind === 'connected' ? agentParsed.record.agentPublicKey : null);
        const listed = await gatewayFetch('/rooms', token);
        if (cancelled) return;
        const parsed = listed.status === 200 ? parseRooms(listed.body) : null;
        const match = parsed?.find((item) => item.groupId === groupId && item.room === 'main');
        setAdmin(Boolean(match && isGroupAdmin(match.adminWallet, member)));
        setGroupName(match?.name ?? null);
        if (room === 'main') {
          const pollPage = await gatewayFetch(`/groups/${groupId}/polls`, token);
          if (cancelled) return;
          setPolls(pollPage.status === 200 ? (parsePollList(pollPage.body) ?? []) : []);
        }
        const speaker = await getSpeaker();
        let after = 0;
        const collected: LogRow[] = [];
        while (!cancelled) {
          const page = await gatewayFetch(
            `${roomApiPath(groupId, room, 'messages')}?after=${after}&limit=100`,
            token,
          );
          if (cancelled) return;
          if (page.status === 403 && errorCode(page.body) === 'not_member') {
            router.back();
            return;
          }
          const parsed = page.status === 200 ? parseMessagePage(page.body) : null;
          if (!parsed) {
            setStatus(`${page.status} ${errorCode(page.body) ?? 'unknown'}`);
            return;
          }
          collected.push(...parsed.messages);
          after = parsed.nextAfter;
          if (parsed.messages.length < 100) break;
        }
        if (cancelled) return;
        const merged = mergeRows([], collected);
        chainRef.current = speakerHead(merged, speaker.id);
        setRows(merged);
        setReady(true);
        await holdSubscribe({
          groupId,
          room,
          token,
          after,
          signal: ac.signal,
          cancelled: () => cancelled,
          signerId: speaker.id,
          chainRef,
          setRows,
          setStatus,
          leave: () => router.back(),
        });
      } catch (cause) {
        if (cancelled || isAbortError(cause)) return;
        setStatus(errorMessage(cause));
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [isReady, userId, member, groupId, room, router, getAccessToken]);

  async function onSend() {
    const nextText = text.trim();
    if (busy || pollRoom || !member || !groupId || nextText.length === 0 || nextText.length > TEXT_MAX) {
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus('No session');
        return;
      }
      const posted = await postEnvelope(
        groupId,
        room,
        member,
        { kind: 'chat', text: nextText },
        chainRef.current,
        token,
        rows,
      );
      if ('error' in posted) {
        setStatus(posted.error);
        return;
      }
      chainRef.current = {
        signerSeq: posted.row.envelope.signerSeq,
        hash: posted.row.hash,
      };
      setRows((current) => mergeRows(current, [posted.row]));
      setText('');
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onAgreement(body: Record<string, unknown>) {
    if (busy || pollRoom || !member || !groupId) return;
    setBusy(true);
    setStatus(null);
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus('No session');
        return;
      }
      const posted = await postEnvelope(groupId, room, member, body, chainRef.current, token, rows);
      if ('error' in posted) {
        setStatus(posted.error);
        return;
      }
      chainRef.current = {
        signerSeq: posted.row.envelope.signerSeq,
        hash: posted.row.hash,
      };
      setRows((current) => mergeRows(current, [posted.row]));
      setStatus('200');
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!groupId || !room) {
    return (
      <ThemedView style={styles.container}>
        <ThemedText>Missing dealroom.</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={pollRoom ? ['top', 'bottom'] : ['top']}>
          <View style={styles.body}>
          <View style={styles.back}>
            <SessionButton
              kind="text"
              label="Dealrooms"
              disabled={false}
              onPress={() => router.back()}
            />
          </View>
          <PageHeader
            title={title}
            below={
              admin && groupId ? (
                <View style={styles.roleRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Admin
                  </ThemedText>
                  <SessionButton
                    kind="text"
                    label="Manage Members"
                    disabled={false}
                    onPress={() => router.push(`/group/${groupId}`)}
                    style={styles.members}
                  />
                </View>
              ) : null
            }
          />
          {!ready && !status ? (
            <ActivityIndicator color={theme.text} style={styles.centered} />
          ) : pollRoom || pane === 'feed' ? (
            <FlatList
              style={styles.thread}
              data={rows}
              keyExtractor={(item) => String(item.seq)}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => {
                const view = describeRow(item, gatewaySigner);
                return (
                  <ThemedView type="backgroundElement" style={styles.row}>
                    <ThemedText type="smallBold">{view.heading}</ThemedText>
                    {view.body.length > 0 ? <ThemedText>{view.body}</ThemedText> : null}
                    {canScoreAction(item, agentSigner, member) ? (
                      <ScoreForm
                        key={item.hash}
                        room={room}
                        row={item}
                        disabled={busy}
                        onPosted={() => setStatus('200')}
                        onError={setStatus}
                      />
                    ) : null}
                  </ThemedView>
                );
              }}
              ListEmptyComponent={
                <ThemedText themeColor="textSecondary">No messages yet.</ThemedText>
              }
            />
          ) : pane === 'post' ? (
            <View style={styles.composer}>
              <SectionHeader title="Message" />
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message"
                placeholderTextColor={theme.textSecondary}
                editable={!busy}
                maxLength={TEXT_MAX}
                style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
              />
              <SessionButton
                label="Send"
                disabled={busy || !member || text.trim().length === 0}
                onPress={() => void onSend()}
              />
            </View>
          ) : pane === 'polls' ? (
            <PollsPane
              polls={polls}
              onOpenPoll={(next) => router.push(`/room/${groupId}/${encodeURIComponent(next)}`)}
            />
          ) : (
            <RoomSummaryPane
              rows={rows}
              member={member}
              gatewaySigner={gatewaySigner}
              busy={busy}
              onAct={(body) => void onAgreement(body)}
            />
          )}
          {status ? (
            <ThemedText themeColor="textSecondary" style={styles.status}>
              {status}
            </ThemedText>
          ) : null}
          {pollRoom ? (
            <ThemedText themeColor="textSecondary" style={styles.status}>
              The gateway writes this dealroom.
            </ThemedText>
          ) : null}
          </View>
          {pollRoom ? null : (
            <TabBar
              items={room === 'main' ? ROOM_TABS : ROOM_TABS.filter((item) => item.id !== 'polls')}
              selected={pane}
              onSelect={setPane}
            />
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

async function holdSubscribe(input: {
  groupId: string;
  room: string;
  token: string;
  after: number;
  signal: AbortSignal;
  cancelled: () => boolean;
  signerId: string;
  chainRef: MutableRefObject<ChainHead>;
  setRows: Dispatch<SetStateAction<LogRow[]>>;
  setStatus: Dispatch<SetStateAction<string | null>>;
  leave: () => void;
}): Promise<void> {
  let cursor = input.after;
  while (!input.signal.aborted && !input.cancelled()) {
    try {
      const response = await gatewaySubscribe(roomApiPath(input.groupId, input.room, 'subscribe'), input.token, {
        after: cursor,
        signal: input.signal,
      });
      if (input.cancelled() || input.signal.aborted) return;
      if (response.status === 403) {
        const body: unknown = await response.json();
        if (errorCode(body) === 'not_member') {
          input.leave();
          return;
        }
        input.setStatus(`${response.status} ${errorCode(body) ?? 'unknown'}`);
        return;
      }
      if (!response.ok || !response.body) {
        input.setStatus(`subscribe ${response.status}`);
        await delay(1000);
        continue;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!input.signal.aborted && !input.cancelled()) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const taken = takeFrames(buffer);
        buffer = taken.rest;
        for (const frame of taken.frames) {
          if (frame.event === 'removed' || frame.event === 'revoked') {
            input.leave();
            return;
          }
          if (frame.event !== 'message' || frame.id === null) continue;
          const seq = Number(frame.id);
          if (!Number.isInteger(seq)) continue;
          let parsed: unknown;
          try {
            parsed = JSON.parse(frame.data);
          } catch {
            continue;
          }
          const row = logRowFromEnvelope(seq, parsed);
          if (!row) continue;
          cursor = Math.max(cursor, seq);
          input.setRows((current) => {
            const next = mergeRows(current, [row]);
            input.chainRef.current = speakerHead(next, input.signerId);
            return next;
          });
        }
      }
    } catch (cause) {
      if (input.cancelled() || isAbortError(cause) || input.signal.aborted) return;
      input.setStatus(errorMessage(cause));
    }
    if (input.signal.aborted || input.cancelled()) return;
    await delay(1000);
  }
}

async function postEnvelope(
  groupId: string,
  room: string,
  wallet: string,
  body: Record<string, unknown>,
  head: ChainHead,
  token: string,
  rows: LogRow[],
): Promise<{ row: LogRow } | { error: string }> {
  const speaker = await getSpeaker();
  const path = roomApiPath(groupId, room, 'messages');
  const sign = (chain: ChainHead) =>
    speaker.signEnvelope({ groupId, room, wallet, head: chain, body }).envelope;
  const first = await postOnce(path, token, sign(head));
  if (!('errorCode' in first)) return first;
  if (first.errorCode !== 'seq_gap' && first.errorCode !== 'prev_mismatch') {
    return { error: `${first.status} ${first.errorCode}` };
  }
  const page = await gatewayFetch(`${path}?after=0&limit=500`, token);
  const parsed = page.status === 200 ? parseMessagePage(page.body) : null;
  const known = parsed ? mergeRows(rows, parsed.messages) : rows;
  const retry = await postOnce(path, token, sign(speakerHead(known, speaker.id)));
  if (!('errorCode' in retry)) return retry;
  return { error: `${retry.status} ${retry.errorCode}` };
}

async function postOnce(
  path: string,
  token: string,
  envelope: Envelope,
): Promise<{ row: LogRow } | { status: number; errorCode: string }> {
  const result = await gatewayFetch(path, token, { method: 'POST', body: JSON.stringify(envelope) });
  if (result.status === 200 && isPostResult(result.body)) {
    const row = logRowFromEnvelope(result.body.seq, envelope, result.body.hash);
    if (row) return { row };
  }
  return { status: result.status, errorCode: errorCode(result.body) ?? 'unknown' };
}

function isPostResult(body: unknown): body is { seq: number; hash: string } {
  return (
    typeof body === 'object' &&
    body !== null &&
    'seq' in body &&
    'hash' in body &&
    typeof body.seq === 'number' &&
    typeof body.hash === 'string'
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    width: '100%',
  },
  body: {
    flex: 1,
  },
  centered: {
    flex: 1,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  members: {
    paddingVertical: 0,
    alignSelf: 'flex-start',
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  thread: {
    flex: 1,
  },
  list: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  row: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  status: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  composer: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    gap: Spacing.two,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
