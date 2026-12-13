import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function SessionButton({
  label,
  disabled,
  onPress,
  kind = 'fill',
  style,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  kind?: 'fill' | 'text';
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  if (kind === 'text') {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.text, style, { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 }]}>
        <ThemedText type="smallBold" themeColor="action">
          {label}
        </ThemedText>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        style,
        {
          backgroundColor: pressed ? theme.actionPressed : theme.action,
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      <ThemedText type="smallBold" style={{ color: theme.onAction }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  text: {
    paddingVertical: Spacing.two,
    alignSelf: 'flex-start',
  },
});
