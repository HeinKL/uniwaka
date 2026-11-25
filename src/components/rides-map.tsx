import { useEffect, useRef } from 'react';
import { PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, UrlTile } from 'react-native-maps';

import { useTheme } from '@/hooks/use-theme';

import {
  frameKey,
  MAP_PADDING,
  pinColors,
  SELECTED_RING,
  TILE_URL,
  PIN_EMOJI,
  type RidesMapProps,
} from './rides-map.types';

/** Native map: Apple Maps on iOS, Google Maps on Android (works in Expo Go). */
export function RidesMap({
  pins,
  selectedId,
  onSelect,
  route,
  fitTo,
  onPinDrag,
  onMapPress,
  padding = MAP_PADDING,
  attribution,
}: RidesMapProps) {
  const theme = useTheme();
  const ref = useRef<MapView>(null);
  const fitRef = useRef(fitTo);
  const paddingRef = useRef(padding);
  const fitKey = frameKey(fitTo, padding);

  const fit = (animated: boolean) => {
    if (fitRef.current.length === 0) return;
    // Android takes edge padding in pixels, iOS in points
    const scale = Platform.OS === 'android' ? PixelRatio.get() : 1;
    const p = paddingRef.current;
    ref.current?.fitToCoordinates(fitRef.current, {
      edgePadding: {
        top: p.top * scale,
        bottom: p.bottom * scale,
        left: p.left * scale,
        right: p.right * scale,
      },
      animated,
    });
  };

  // Keep the latest points, and re-frame only when they actually change
  useEffect(() => {
    fitRef.current = fitTo;
    paddingRef.current = padding;
  });
  useEffect(() => {
    fit(true);
  }, [fitKey]);

  const first = fitTo[0];

  return (
    <>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={first ? { ...first, latitudeDelta: 0.08, longitudeDelta: 0.08 } : undefined}
        onMapReady={() => fit(false)}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        // Show only the OpenStreetMap tiles below, like the web map: no Google base map on Android
        // (Apple's is hidden by the tile layer's shouldReplaceMapContent on iOS)
        mapType={Platform.OS === 'android' ? 'none' : 'standard'}
        showsPointsOfInterests={false}
        // Always light: the OpenStreetMap tiles are light, so while new tiles load (zooming,
        // panning) the gaps show the light map background instead of a black flash in dark mode
        userInterfaceStyle="light"
        onPress={(e) => {
          if (e.nativeEvent.action === 'marker-press') return;
          onSelect(null);
          onMapPress?.(e.nativeEvent.coordinate);
        }}>
        <UrlTile
          urlTemplate={TILE_URL}
          maximumZ={19}
          // The highest zoom the tile server has; beyond it, tiles are scaled up instead of missing
          maximumNativeZ={19}
          shouldReplaceMapContent
          zIndex={-1}
        />
        {route ? (
          <Polyline
            coordinates={route}
            strokeColor={theme.primary}
            strokeWidth={4}
            lineDashPattern={[8, 6]}
          />
        ) : null}
        {pins.map((pin) => {
          const selected = pin.id === selectedId;
          return (
            <Marker
              // Re-mount on selection or status change so the static marker snapshot updates
              key={`${pin.id}-${selected}-${pin.status ?? ''}`}
              coordinate={pin.coordinate}
              title={pin.title}
              tracksViewChanges={false}
              draggable={pin.draggable}
              onDragEnd={(e) => onPinDrag?.(pin.id, e.nativeEvent.coordinate)}
              onPress={() => onSelect(pin.id)}>
              <View
                style={[
                  styles.pin,
                  {
                    backgroundColor: pinColors(pin, theme).fill,
                    borderColor: selected ? SELECTED_RING.color : pinColors(pin, theme).ring,
                    borderWidth: selected ? SELECTED_RING.width : pinColors(pin, theme).ringWidth,
                    opacity: selected ? 1 : pinColors(pin, theme).opacity,
                    transform: [{ scale: selected ? 1.25 : 1 }],
                  },
                ]}>
                <Text style={styles.emoji}>{PIN_EMOJI[pin.kind]}</Text>
              </View>
            </Marker>
          );
        })}
      </MapView>
      {/* OpenStreetMap's licence requires visible credit */}
      <View
        pointerEvents="none"
        style={[
          styles.credit,
          attribution?.top !== undefined
            ? { top: attribution.top }
            : { bottom: attribution?.bottom ?? 4 },
        ]}>
        <Text style={styles.creditText}>© OpenStreetMap contributors</Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  credit: {
    position: 'absolute',
    left: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.8)',
  },
  creditText: {
    fontSize: 10,
    color: '#333',
  },
  pin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    margin: 6,
  },
  emoji: {
    fontSize: 18,
  },
});
