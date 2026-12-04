/** The product mark: two entry lines and the double rule that closes a balanced total. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true" className="brand-mark">
      <rect width="28" height="28" rx="7" fill="var(--primary)" />
      <path d="M8 9h12M8 13h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 18.5h12M8 21.5h12" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" />
    </svg>
  );
}
