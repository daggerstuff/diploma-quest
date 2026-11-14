import { StyleSheet, Text, type TextProps } from 'react-native';

import { Fonts, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?:
    | 'default'
    | 'pixel'
    | 'pixelSmall'
    | 'eyebrow'
    | 'title'
    | 'subtitle'
    | 'small'
    | 'smallBold'
    | 'link'
    | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();

  return <Text style={[{ color: theme[themeColor ?? 'text'] }, styles[type], style]} {...rest} />;
}

const styles = StyleSheet.create({
  default: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 24,
  },
  pixel: {
    fontFamily: Fonts.pixel,
    fontSize: 16,
    lineHeight: 26,
  },
  pixelSmall: {
    fontFamily: Fonts.pixel,
    fontSize: 10,
    lineHeight: 18,
  },
  eyebrow: {
    fontFamily: Fonts.pixel,
    fontSize: 9,
    lineHeight: 16,
    letterSpacing: 2,
  },
  title: {
    fontFamily: Fonts.pixel,
    fontSize: 20,
    lineHeight: 32,
  },
  subtitle: {
    fontFamily: Fonts.pixel,
    fontSize: 14,
    lineHeight: 24,
  },
  small: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
  },
  smallBold: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  link: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textDecorationLine: 'underline',
  },
  code: {
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
});
