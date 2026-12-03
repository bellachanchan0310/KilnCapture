import { heatedLabel, loadingLabel } from "@/lib/kilnLibrary";

const Row = ({ k, children }) => (
  <div style={{ display: "flex", gap: 10, fontSize: 13, lineHeight: 1.45 }}>
    <span style={{ width: 104, flexShrink: 0, color: "var(--muted)" }}>{k}</span>
    <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
  </div>
);

// What the library knows about a kiln beyond its size: how it loads and heats.
export function KilnFacts({ kiln }) {
  const tc = kiln.thermocouples;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 10, paddingTop: 10, borderTop: "1px dashed var(--line)" }}>
      <Row k="Loading">{loadingLabel(kiln)}</Row>
      {kiln.custom ? (
        <Row k="Heating">Measured by you: heating details aren’t known for custom kilns</Row>
      ) : (
        <>
          <Row k="Heated from">{heatedLabel(kiln)}</Row>
          {kiln.elements && <Row k="Elements">{kiln.elements}</Row>}
          {tc && <Row k="Thermocouples">{tc.note}</Row>}
          {kiln.maxC && <Row k="Max firing">{kiln.maxC} °C · {Math.round((kiln.maxC * 9) / 5 + 32)} °F</Row>}
        </>
      )}
      {kiln.loading === "front" && (
        <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "6px 0 0", lineHeight: 1.5 }}>
          Front loaders get their own loading plan later (door side, heated walls, bays). For now the plan uses the same rules as a top loader.
        </p>
      )}
    </div>
  );
}
