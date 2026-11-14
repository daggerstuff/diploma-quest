import { StyleSheet, type ViewProps } from 'react-native';

import { Border, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

export type PixelPanelProps = ViewProps & {
  title?: string;
  /** 'hero' gets the purple accent fill, like the web .panel.hero */
  variant?: 'plain' | 'hero';
  children?: React.ReactNode;
};

export function PixelPanel({ title, variant = 'plain', style, children, ...rest }: PixelPanelProps) {
  const theme = useTheme();
  const fill: ThemeColor = variant === 'hero' ? 'backgroundSelected' : 'backgroundElement';

  return (
    <ThemedView
      type={fill}
      style={[styles.panel, { borderColor: theme.border }, style]}
      {...rest}>
      {title ? (
        <ThemedText type="eyebrow" themeColor="sky" style={styles.title}>
          {title}
        </ThemedText>
      ) : null}
      {children}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: Border.chunky,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 8,
  },
  title: {
    marginBottom: 2,
  },
});
