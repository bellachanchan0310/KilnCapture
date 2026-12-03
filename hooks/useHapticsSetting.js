import { useEffect, useState } from "react";
import { HAPTICS_KEY, haptic, setHapticsEnabled } from "@/lib/haptics";

// The user's "vibrate on taps" switch, remembered on this device.
export function useHapticsSetting() {
  const [haptics, setHaptics] = useState(true);
  useEffect(() => { try { setHaptics(localStorage.getItem(HAPTICS_KEY) !== "off"); } catch { /* default on */ } }, []);

  const toggleHaptics = () => {
    const next = !haptics;
    setHapticsEnabled(next); setHaptics(next);
    try { localStorage.setItem(HAPTICS_KEY, next ? "on" : "off"); } catch { /* not remembered */ }
    if (next) haptic("medium");
  };

  return [haptics, toggleHaptics];
}
