import { LayoutAnimation } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

/** Drag at least this far (pt), or flick this fast (pt/s), to count as a swipe. */
const SWIPE_DISTANCE = 40;
const SWIPE_VELOCITY = 600;

/**
 * Uber-style swipe for a bottom sheet with two heights: swipe up to open the full details,
 * swipe down to fold them away, and swipe down again to close the sheet. Wrap the sheet's top area
 * (grab handle and header) in `<GestureDetector gesture={gesture}>`. The height change is
 * animated with `LayoutAnimation`.
 */
export function useSheetSwipe(
  expanded: boolean,
  setExpanded: (open: boolean) => void,
  onClose: () => void,
) {
  const change = (open: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(open);
  };
  const swipe = (dir: 'up' | 'down') => {
    if (dir === 'up') change(true);
    else if (expanded) change(false);
    else onClose();
  };
  const gesture = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-20, 20],
    onDeactivate: (e) => {
      if (e.translationY < -SWIPE_DISTANCE || e.velocityY < -SWIPE_VELOCITY) {
        scheduleOnRN(swipe, 'up');
      } else if (e.translationY > SWIPE_DISTANCE || e.velocityY > SWIPE_VELOCITY) {
        scheduleOnRN(swipe, 'down');
      }
    },
  });
  return { gesture, toggle: () => change(!expanded) };
}
