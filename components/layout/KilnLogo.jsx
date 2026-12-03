/* The Kiln Capture logo: an open octagon (the kiln seen from above) around the wordmark.
   Drawn in the page's ink colour; the stroke and text follow `currentColor`. */
export function KilnLogo({ height = 64 }) {
  return (
    <svg role="img" aria-label="Kiln Capture" viewBox="38 38 332 212" height={height} style={{ display: "block", color: "var(--ink)", flexShrink: 0, maxWidth: "62vw" }}>
      <path d="M218 100 L168 48 H98 L48 98 V168 L98 218" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="butt" strokeLinejoin="miter" />
      <text x="104" y="152" fill="currentColor" fontFamily="var(--body)" fontWeight="700" fontSize="60">Kiln</text>
      <text x="104" y="234" fill="currentColor" fontFamily="var(--body)" fontWeight="700" fontSize="62">Capture</text>
    </svg>
  );
}
