import { Image, StyleSheet, type ImageProps } from 'react-native';

export type EllieMood = 'welcome' | 'guide' | 'thinking' | 'celebrate' | 'encourage' | 'master';

const SOURCES: Record<EllieMood, number> = {
  welcome: require('@/assets/images/ellie/ellie-welcome.webp'),
  guide: require('@/assets/images/ellie/ellie-guide.webp'),
  thinking: require('@/assets/images/ellie/ellie-thinking.webp'),
  celebrate: require('@/assets/images/ellie/ellie-celebrate.webp'),
  encourage: require('@/assets/images/ellie/ellie-encourage.webp'),
  master: require('@/assets/images/ellie/ellie-master.webp'),
};

export type EllieProps = ImageProps & {
  mood?: EllieMood;
  /** Rendered width; the art is square. */
  size?: number;
};

/** Ellie the pixel elephant, the game's narrator. Same bytes as web + Android. */
export function Ellie({ mood = 'welcome', size = 96, style, ...rest }: EllieProps) {
  return <Image source={SOURCES[mood]} style={[styles.art, { width: size, height: size }, style]} {...rest} />;
}

const styles = StyleSheet.create({
  art: {
    resizeMode: 'contain',
  },
});
