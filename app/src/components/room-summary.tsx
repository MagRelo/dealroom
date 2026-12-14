import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { fingerprint } from '@/display';
import { useTheme } from '@/hooks/use-theme';
import {
  agreementEnvelopeBody,
  nextActions,
  summarizeRoom,
  waitingOnYou,
  type AgreementAction,
  type AgreementStatus,
  type AgreementView,
} from '@/room-summary';
import { TEXT_MAX, type LogRow, type PollListItem } from '@/rooms';

export function RoomSummaryPane({
  rows,
  member,
  gatewaySigner,
  busy,
  onAct,
}: {
  rows: readonly LogRow[];
  member: string | null;
  gatewaySigner: string | null;
  busy: boolean;
  onAct: (body: Record<string, unknown>) => void;
}) {
  const summary = summarizeRoom(rows, { member, gatewaySigner, now: new Date() });
  const groups = STATUS_GROUPS.map((status) => ({
    status,
    items: summary.agreements.filter((item) => item.status === status),
  })).filter((group) => group.items.length > 0);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
      {groups.length > 0 ? (
        groups.map((group) => (
          <StatusAccordion key={group.status} status={group.status} count={group.items.length}>
            {group.items.map((item) => (
              <AgreementCard key={item.hash} item={item} member={member} busy={busy} onAct={onAct} />
            ))}
          </StatusAccordion>
        ))
      ) : (
        <ThemedText themeColor="textSecondary">Nothing yet.</ThemedText>
      )}
    </ScrollView>
  );
}

const STATUS_GROUPS: AgreementStatus[] = ['Open', 'Accepted', 'Paid', 'Disputed', 'Settled', 'Expired'];

function StatusAccordion({
  status,
  count,
  children,
}: {
  status: AgreementStatus;
  count: number;
  children: ReactNode;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(status === 'Open' || status === 'Accepted');
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={styles.heading}>
        <SymbolView
          name={
            open
              ? { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }
              : { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }
          }
          size={14}
          tintColor={theme.textSecondary}
        />
        <ThemedText type="smallBold">{status}</ThemedText>
        <ThemedText type="meta" themeColor="textSecondary">
          {count}
        </ThemedText>
      </Pressable>
      {open ? <View style={styles.stack}>{children}</View> : null}
    </View>
  );
}

function AgreementCard({
  item,
  member,
  busy,
  onAct,
}: {
  item: AgreementView;
  member: string | null;
  busy: boolean;
  onAct: (body: Record<string, unknown>) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const title = item.proposition.length > 0 ? item.proposition : fingerprint(item.hash);
  const actions = nextActions(item, member);
  const waiting = waitingOnYou(item, member);
  const disputeBody = agreementEnvelopeBody(item, 'dispute', member ?? '', question);

  function act(action: AgreementAction) {
    if (!member) return;
    const body = agreementEnvelopeBody(item, action, member, action === 'dispute' ? question : undefined);
    if (body) onAct(body);
  }

  return (
    <ThemedView type="backgroundElement" style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={waiting ? `${title}, waiting on you` : title}
        onPress={() => setOpen((current) => !current)}>
        <View style={styles.titleRow}>
          <ThemedText type="heading" style={styles.title}>
            {title}
          </ThemedText>
          {waiting ? (
            <SymbolView
              name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }}
              size={16}
              tintColor={theme.action}
            />
          ) : null}
        </View>
        <ThemedText type="code" themeColor="textSecondary">
          {fingerprint(item.hash)}
        </ThemedText>
      </Pressable>
      {open ? (
        <View style={styles.detail}>
          <ThemedText type="meta" themeColor="textSecondary">
            {item.status}
          </ThemedText>
          <PartyLine name={fingerprint(item.partyA)} side={item.partyASide} amount={item.partyAAmount} />
          <PartyLine
            name={item.partyB ? fingerprint(item.partyB) : 'Open'}
            side={item.partyBSide}
            amount={item.partyBAmount}
          />
          {item.terms.length > 0 ? <ThemedText type="body">{item.terms}</ThemedText> : null}
          {item.quote.length > 0 ? (
            <ThemedText type="meta" themeColor="textSecondary">
              Quote {item.quote}
            </ThemedText>
          ) : null}
          <ThemedText type="meta" themeColor="textSecondary">
            Expires {item.expiresAt}
          </ThemedText>
          {actions.includes('accept') ? (
            <SessionButton label="Accept" disabled={busy} onPress={() => act('accept')} />
          ) : null}
          {actions.includes('settle') ? (
            <SessionButton label="Settle" disabled={busy} onPress={() => act('settle')} />
          ) : null}
          {actions.includes('dispute') ? (
            asking ? (
              <View style={styles.detail}>
                <TextInput
                  value={question}
                  onChangeText={setQuestion}
                  placeholder="Question"
                  placeholderTextColor={theme.textSecondary}
                  editable={!busy}
                  maxLength={TEXT_MAX}
                  style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
                />
                <SessionButton
                  label="Send dispute"
                  disabled={busy || disputeBody === null}
                  onPress={() => act('dispute')}
                />
              </View>
            ) : (
              <SessionButton label="Dispute" disabled={busy} onPress={() => setAsking(true)} />
            )
          ) : null}
        </View>
      ) : null}
    </ThemedView>
  );
}

export function PollsPane({
  polls,
  onOpenPoll,
}: {
  polls: readonly PollListItem[];
  onOpenPoll: (room: string) => void;
}) {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
      {polls.length > 0 ? (
        <View style={styles.stack}>
          {polls.map((item) => (
            <PollCard key={item.pollId} item={item} onOpenPoll={onOpenPoll} />
          ))}
        </View>
      ) : (
        <ThemedText themeColor="textSecondary">No polls.</ThemedText>
      )}
    </ScrollView>
  );
}

function PartyLine({ name, side, amount }: { name: string; side: string; amount: string }) {
  return (
    <ThemedText type="body">
      {name}
      <ThemedText type="meta" themeColor="textSecondary">
        {`  ${side} · ${amount}`}
      </ThemedText>
    </ThemedText>
  );
}

function PollCard({ item, onOpenPoll }: { item: PollListItem; onOpenPoll: (room: string) => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpenPoll(`poll:${item.pollId}`)}>
      <ThemedView type="backgroundElement" style={styles.row}>
        <ThemedText type="heading" themeColor="action">
          {item.question}
        </ThemedText>
        <ThemedText type="meta" themeColor="textSecondary">
          {item.status === 'open' ? 'Open' : 'Closed'}
        </ThemedText>
      </ThemedView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  scroll: {
    flex: 1,
  },
  stack: {
    gap: Spacing.two,
  },
  group: {
    gap: Spacing.two,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  row: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  title: {
    flex: 1,
  },
  detail: {
    gap: Spacing.one,
    paddingTop: Spacing.one,
  },
  input: {
    borderRadius: Spacing.two,
    padding: Spacing.two,
  },
});
