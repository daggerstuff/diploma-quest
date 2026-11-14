import { StyleSheet, View } from 'react-native';

export function Meter({ fraction }: { fraction: number }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, fraction * 100))}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 12,
    borderWidth: 2,
    borderColor: '#ad783f',
    backgroundColor: '#0b1025',
  },
  fill: {
    height: '100%',
    backgroundColor: '#ffd46c',
  },
});
