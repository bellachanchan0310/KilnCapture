import { useEffect } from "react";
import { HAPTICS_KEY, haptic, setHapticsEnabled } from "@/lib/haptics";

// one listener for the whole app: any button, toggle or link-like control buzzes on tap
export function useButtonHaptics() {
  useEffect(() => {
    try { setHapticsEnabled(localStorage.getItem(HAPTICS_KEY) !== "off"); } catch { /* default on */ }
    const onClick = (e) => {
      // typing fields (even inside a <label>) never buzz: on iPhone the buzz is a tap on a hidden
      // switch, which would take the focus away and the keyboard would not open
      if (isTextEntry(e.target)) return;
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

const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);
export function isTextEntry(el) {
  if (!(el instanceof Element)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLInputElement && !NOT_TYPED.has(el.type);
}
