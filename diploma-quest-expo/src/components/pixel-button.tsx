import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { Border, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ThemedText, type ThemedTextProps } from './themed-text';

export type PixelButtonProps = PressableProps & {
  label: string;
  variant?: 'primary' | 'default' | 'mint' | 'danger';
  size?: 'small' | 'regular';
  textStyle?: ThemedTextProps['style'];
  disabled?: boolean;
};

export function PixelButton({
  label,
  variant = 'default',
  size = 'regular',
  style,
  textStyle,
  disabled,
  ...rest
}: PixelButtonProps) {
  const theme = useTheme();

  const palette: Record<string, { bg: string; border: string; fg: ThemeColor }> = {
    primary: { bg: theme.gold, border: theme.goldDeep, fg: 'inkDeep' },
    default: { bg: theme.backgroundElement, border: theme.border, fg: 'text' },
    mint: { bg: theme.grass, border: theme.grassDeep, fg: 'inkDeep' },
    danger: { bg: theme.plum, border: theme.goldDeep, fg: 'inkDeep' },
  };
  const colors = palette[variant];

  return (
    <Pressable
      disabled={disabled}
      style={({ pressed }: { pressed: boolean }) => [
        styles.base,
        size === 'small' ? styles.small : styles.regular,
        { backgroundColor: pressed || disabled ? theme.backgroundSelected : colors.bg },
        { borderColor: colors.border, opacity: disabled ? 0.55 : 1 },
        style as StyleProp<ViewStyle>,
      ]}
      {...rest}>
      <ThemedText
        type={size === 'small' ? 'pixelSmall' : 'pixel'}
        themeColor="text"
        style={[{ color: theme.inkDeep }, textStyle]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: Border.chunky,
    alignItems: 'center',
    justifyContent: 'center',
  },
  regular: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
  },
  small: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 36,
  },
});
