/** The open round: name, dates, and a bar with households done. */
export function RoundProgress({ round, done, total }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-lg font-bold">{round.name}</h3>
        <p className="text-sm tabular-nums text-muted-foreground">{round.starts_on} to {round.ends_on}</p>
      </div>
      <div className="h-2 overflow-hidden rounded bg-muted" aria-hidden="true"><div className="h-full rounded bg-primary" style={{ width: `${percent}%` }} /></div>
      <p className="tabular-nums"><strong>{done}</strong> of <strong>{total}</strong> households done, {percent}%</p>
    </div>
  );
}
