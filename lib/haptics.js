/* ---------------- Haptics ----------------
   A short buzz on every button press. Phones expose this differently:
   - Android (Chrome, Edge, Samsung): navigator.vibrate with a pattern in milliseconds.
   - iPhone (Safari, iOS 18+): no vibrate API, but toggling a hidden "switch" checkbox
     plays the system's light tap, so that is used instead. iOS gives one strength only.
   - Computers: nothing happens.
   Buttons can choose a feel with data-haptic="light | medium | success | warning | off";
   anything else gets "light". Users can turn it off (remembered on this device). */
const HAPTIC_PATTERNS = { light: 8, medium: 16, success: [10, 50, 14], warning: [24, 60, 24] };
export const HAPTICS_KEY = "kiln-loader:haptics";
let hapticsOn = true;
let iosSwitch = null;

// ES modules cannot reassign another module's variable, so the switch is flipped through here.
export function setHapticsEnabled(on) {
  hapticsOn = on;
}

export function haptic(kind = "light") {
  if (!hapticsOn || kind === "off" || typeof window === "undefined") return;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(HAPTIC_PATTERNS[kind] ?? HAPTIC_PATTERNS.light);
      return;
    }
    // iPhone: a switch toggled from inside a tap plays a light tap; a pattern plays it twice
    if (!iosSwitch) {
      iosSwitch = document.createElement("label");
      iosSwitch.setAttribute("aria-hidden", "true");
      iosSwitch.dataset.hapticHelper = "1";
      iosSwitch.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-99px;top:0";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      iosSwitch.appendChild(input);
      document.body.appendChild(iosSwitch);
    }
    // a field being typed in keeps the keyboard: skip the buzz rather than take its focus
    const active = document.activeElement;
    if (active && active !== document.body && (active.tagName === "TEXTAREA" || (active.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes(active.type)))) return;
    iosSwitch.click();
    if (kind === "success" || kind === "warning") setTimeout(() => iosSwitch && iosSwitch.click(), 90);
  } catch { /* haptics are a nicety: never let them break a tap */ }
}
