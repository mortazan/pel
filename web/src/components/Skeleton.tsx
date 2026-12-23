export function SkelCards({ n = 4 }: { n?: number }) {
  return <div className="skel-row" aria-hidden>{Array.from({ length: n }, (_, i) => <div key={i} className="skel" />)}</div>;
}
export function SkelList({ n = 3 }: { n?: number }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-hidden>{Array.from({ length: n }, (_, i) => <div key={i} className="skel" />)}</div>;
}
