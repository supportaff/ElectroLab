/** A resistor zig-zag inside a rounded square — reads as "circuit" at 16px. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="22"
        height="22"
        rx="6"
        className="fill-accent/15 stroke-accent"
        strokeWidth="1.5"
      />
      <path
        d="M3 12h3.5l1.6-4 2.6 8 2.6-8 1.6 4H21"
        fill="none"
        className="stroke-accent"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
