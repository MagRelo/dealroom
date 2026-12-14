import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { SectionHeader } from '@/components/page-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { fingerprint } from '@/display';
import {
  summarizeRoom,
  type AgreementView,
} from '@/room-summary';
import type { LogRow, PollListItem } from '@/rooms';

export function RoomSummaryPane({
  rows,
  member,
  gatewaySigner,
  polls,
  onOpenPoll,
}: {
  rows: readonly LogRow[];
  member: string | null;
  gatewaySigner: string | null;
  polls: readonly PollListItem[];
  onOpenPoll: (room: string) => void;
}) {
  const summary = summarizeRoom(rows, { member, gatewaySigner, now: new Date() });
  const waiting = summary.waitingTickets.length > 0;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
      <SectionHeader title="Waiting on you" />
      {waiting ? (
        <View style={styles.stack}>
          {summary.waitingTickets.map((item) => (
            <AgreementCard key={`wait-${item.hash}`} item={item} />
          ))}
        </View>
      ) : (
        <ThemedText themeColor="textSecondary">Nothing waiting on you.</ThemedText>
      )}
      {polls.length > 0 ? (
        <>
          <SectionHeader title="Polls" />
          <View style={styles.stack}>
            {polls.map((item) => (
              <PollCard key={item.pollId} item={item} onOpenPoll={onOpenPoll} />
            ))}
          </View>
        </>
      ) : null}
      <SectionHeader title="Agreements" />
      {summary.agreements.length > 0 ? (
        <View style={styles.stack}>
          {summary.agreements.map((item) => (
            <AgreementCard key={item.hash} item={item} />
          ))}
        </View>
      ) : (
        <ThemedText themeColor="textSecondary">No agreements yet.</ThemedText>
      )}
    </ScrollView>
  );
}

function AgreementCard({ item }: { item: AgreementView }) {
  const [open, setOpen] = useState(false);
  const title = item.proposition.length > 0 ? item.proposition : fingerprint(item.hash);
  return (
    <Pressable accessibilityRole="button" onPress={() => setOpen((current) => !current)}>
      <ThemedView type="backgroundElement" style={styles.row}>
        <ThemedText type="smallBold">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {item.status} · {fingerprint(item.hash)}
        </ThemedText>
        {open ? (
          <View style={styles.detail}>
            <ThemedText>
              {fingerprint(item.partyA)} · {item.partyASide} · {item.partyAAmount}
            </ThemedText>
            <ThemedText>
              {item.partyB ? fingerprint(item.partyB) : 'Open'} · {item.partyBSide} · {item.partyBAmount}
            </ThemedText>
            {item.terms.length > 0 ? <ThemedText>{item.terms}</ThemedText> : null}
            {item.quote.length > 0 ? <ThemedText>Quote {item.quote}</ThemedText> : null}
            <ThemedText type="small" themeColor="textSecondary">
              Expires {item.expiresAt}
            </ThemedText>
          </View>
        ) : null}
      </ThemedView>
    </Pressable>
  );
}

function PollCard({ item, onOpenPoll }: { item: PollListItem; onOpenPoll: (room: string) => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpenPoll(`poll:${item.pollId}`)}>
      <ThemedView type="backgroundElement" style={styles.row}>
        <ThemedText type="smallBold" themeColor="action">
          {item.question}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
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
  row: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  detail: {
    gap: Spacing.one,
    paddingTop: Spacing.one,
  },
});
