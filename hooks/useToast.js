import { useRef, useState } from "react";

// A short-lived message with an optional action (usually "Undo"): mistakes are cheap to reverse.
export function useToast(durationMs = 6000) {
  const [toast, setToast] = useState(null); // { text, action, onAction }
  const timer = useRef(null);

  const showToast = (text, action, onAction) => {
    clearTimeout(timer.current);
    setToast({ text, action, onAction });
    timer.current = setTimeout(() => setToast(null), durationMs);
  };
  const dismissToast = () => setToast(null);

  return { toast, showToast, dismissToast };
}
