import { usePrivy } from '@privy-io/expo';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { SessionButton } from '@/components/session-button';
import { Spacing } from '@/constants/theme';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { type LogRow } from '@/rooms';
import { actionScoreBody, parseScorePost, WORDS_MAX, type ScoreValue } from '@/scores';

export function ScoreForm({
  room,
  row,
  disabled,
  onPosted,
  onError,
}: {
  room: string;
  row: LogRow;
  disabled: boolean;
  onPosted: () => void;
  onError: (message: string) => void;
}) {
  const theme = useTheme();
  const { getAccessToken } = usePrivy();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);

  async function onScore(score: ScoreValue, nextWords: string) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        onError('No session');
        return;
      }
      const result = await gatewayFetch('/scores', token, {
        method: 'POST',
        body: actionScoreBody({
          score,
          signer: row.envelope.signer,
          room,
          signerSeq: row.envelope.signerSeq,
          words: nextWords,
        }),
      });
      if (result.status !== 200) {
        onError(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      if (!parseScorePost(result.body)) {
        onError('Could not read score.');
        return;
      }
      setOpen(false);
      setWords('');
      onPosted();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      <View style={styles.bar}>
        {open ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Thumbs up"
            disabled={disabled || busy}
            onPress={() => void onScore(1, '')}
            style={({ pressed }) => [
              styles.thumb,
              { opacity: disabled || busy ? 0.5 : pressed ? 0.7 : 1 },
            ]}>
            <SymbolView
              name={{ ios: 'hand.thumbsup.fill', android: 'thumb_up', web: 'thumb_up' }}
              size={18}
              tintColor={theme.action}
            />
          </Pressable>
        )}
        <SessionButton
          kind="text"
          label={open ? 'Close' : 'More'}
          disabled={disabled || busy}
          onPress={() => setOpen((value) => !value)}
        />
      </View>
      {open ? (
        <>
          <TextInput
            value={words}
            onChangeText={setWords}
            placeholder="Words (optional)"
            placeholderTextColor={theme.textSecondary}
            editable={!busy && !disabled}
            maxLength={WORDS_MAX}
            style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
          />
          <View style={styles.row}>
            <SessionButton
              label="-1"
              disabled={busy || disabled}
              onPress={() => void onScore(-1, words)}
              style={styles.score}
            />
            <SessionButton
              label="0"
              disabled={busy || disabled}
              onPress={() => void onScore(0, words)}
              style={styles.score}
            />
            <SessionButton
              label="1"
              disabled={busy || disabled}
              onPress={() => void onScore(1, words)}
              style={styles.score}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.two,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  thumb: {
    paddingVertical: Spacing.two,
    paddingRight: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  score: {
    flex: 1,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
