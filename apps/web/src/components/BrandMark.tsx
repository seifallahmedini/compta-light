/** The product mark: two entry lines and the double rule that closes a balanced total. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="brand-mark">
      <rect width="28" height="28" rx="6" fill="currentColor" />
      <path
        d="M7 9h14M7 13h9"
        stroke="var(--mark-ink, #142038)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M7 18.5h14M7 21.5h14" stroke="var(--mark-accent, #4E6E31)" strokeWidth="1.6" />
    </svg>
  );
}
