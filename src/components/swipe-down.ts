import { usePanGesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** Drag at least this far (pt), or flick down this fast (pt/s), to close. */
const CLOSE_DISTANCE = 90;
const CLOSE_VELOCITY = 900;

/**
 * Swipe-down-to-close for a bottom panel (the standard sheet gesture), run on the UI thread with
 * react-native-gesture-handler + Reanimated, so the panel follows the finger without lag.
 *
 * Wrap the panel's top area (grab handle and title row) in `<GestureDetector gesture={gesture}>`
 * so lists inside the panel still scroll, and put `style` on a Reanimated `Animated.View` around
 * the panel. A short drag springs back; a long drag or a flick slides it away and calls `onClose`.
 * Needs a `GestureHandlerRootView` above it (the root layout has one; a `Modal` needs its own).
 */
export function useSwipeDown(onClose: () => void) {
  const offset = useSharedValue(0);

  const gesture = usePanGesture({
    // Start after a small downward move; a sideways drag is left alone
    activeOffsetY: 6,
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      offset.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      if (e.translationY > CLOSE_DISTANCE || e.velocityY > CLOSE_VELOCITY) {
        offset.value = withTiming(800, { duration: 180 }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        });
      } else {
        offset.value = withSpring(0, { damping: 22, stiffness: 260 });
      }
    },
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }));

  return { gesture, style };
}
