import { useEffect, useRef, useState } from "react";
import { FIRINGS_KEY } from "@/lib/firings";

// Every logged firing, kept on this device so the insights page can show trends.
export function useFiringLog() {
  const [firingLog, setFiringLog] = useState([]);
  const logReady = useRef(false);

  useEffect(() => {
    try { const raw = localStorage.getItem(FIRINGS_KEY); if (raw) setFiringLog(JSON.parse(raw)); } catch { /* storage unavailable: start empty */ }
    logReady.current = true;
  }, []);
  useEffect(() => {
    if (!logReady.current) return;
    try { localStorage.setItem(FIRINGS_KEY, JSON.stringify(firingLog)); } catch { /* storage full or blocked */ }
  }, [firingLog]);

  return [firingLog, setFiringLog];
}
