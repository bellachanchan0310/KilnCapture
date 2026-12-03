import { useEffect } from "react";
import { HAPTICS_KEY, haptic, setHapticsEnabled } from "@/lib/haptics";

// one listener for the whole app: any button, toggle or link-like control buzzes on tap
export function useButtonHaptics() {
  useEffect(() => {
    try { setHapticsEnabled(localStorage.getItem(HAPTICS_KEY) !== "off"); } catch { /* default on */ }
    const onClick = (e) => {
      const el = e.target instanceof Element ? e.target.closest('button, [role="button"], a[href], summary, label, input[type="checkbox"], input[type="radio"]') : null;
      if (!el || el.closest("[data-haptic-helper]") || el.disabled) return;
      haptic(el.closest("[data-haptic]")?.getAttribute("data-haptic") || "light");
    };
    const onChange = (e) => { if (e.target instanceof HTMLSelectElement) haptic("light"); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("change", onChange, true); };
  }, []);
}
