/**
 * "Shake to undo": a React hook on top of expo-sensors' accelerometer.
 *
 * The algorithm is intentionally simple — compute the magnitude of the
 * acceleration vector; a phone at rest sits at ~1g, a deliberate shake peaks
 * well above 2g. We require the peak to cross a threshold once, then debounce
 * for 1.5s so one physical shake doesn't fire repeatedly. Battery impact is
 * negligible at 120 ms polling — the sensor is on anyway on a modern Android.
 */
import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef } from 'react';

interface Options {
  /** Set false to pause the sensor subscription (e.g. when the sheet is open). */
  enabled?: boolean;
  /** Magnitude (g) above which we count the motion as a shake. 2.4 is a firm shake, not a pocket bounce. */
  threshold?: number;
}

export function useShake(onShake: () => void, { enabled = true, threshold = 2.4 }: Options = {}) {
  // Keep the latest callback in a ref so re-renders don't restart the listener.
  const callbackRef = useRef(onShake);
  useEffect(() => {
    callbackRef.current = onShake;
  }, [onShake]);

  useEffect(() => {
    if (!enabled) return;
    let available = true;
    void Accelerometer.isAvailableAsync()
      .then((ok) => {
        if (!ok) available = false;
      })
      .catch(() => {
        available = false;
      });
    Accelerometer.setUpdateInterval(120);
    let lastFire = 0;
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      if (!available) return;
      const magnitude = Math.sqrt(x * x + y * y + z * z);
      const now = Date.now();
      if (magnitude > threshold && now - lastFire > 1500) {
        lastFire = now;
        callbackRef.current();
      }
    });
    return () => sub.remove();
  }, [enabled, threshold]);
}
