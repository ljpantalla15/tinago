/** Ring with households done in the open round, and the dates beside it. */
export function RoundProgress({ round, done, total }) {
  const R = 40;
  const around = 2 * Math.PI * R;
  const share = total ? done / total : 0;
  return (
    <div className="flex items-center gap-5">
      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true" className="shrink-0">
        <circle cx="48" cy="48" r={R} fill="none" stroke="var(--rule)" strokeWidth="12" />
        {done > 0 && <circle cx="48" cy="48" r={R} fill="none" stroke="var(--blue)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${share * around} ${around}`} transform="rotate(-90 48 48)" />}
        <text x="48" y="55" textAnchor="middle" fontSize="20" fontWeight="700" fill="currentColor">{Math.round(share * 100)}%</text>
      </svg>
      <div>
        <h3 className="text-xl font-bold">{round.name}</h3>
        <p className="tabular-nums"><strong>{done}</strong> of <strong>{total}</strong> households done</p>
        <p className="text-sm tabular-nums text-muted-foreground">{round.starts_on} to {round.ends_on}</p>
      </div>
    </div>
  );
}
