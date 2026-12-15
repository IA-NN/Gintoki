export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" className="flex-none">
      <rect x="2" y="8" width="30" height="24" rx="4" fill="#e8432a" />
      <rect x="9" y="2" width="16" height="12" rx="3" fill="#ffc83d" />
      <rect x="12" y="6" width="3" height="4" fill="#15171c" />
      <rect x="19" y="6" width="3" height="4" fill="#15171c" />
      <rect x="7" y="15" width="8" height="6" rx="1" fill="#fff" />
      <rect x="19" y="15" width="8" height="6" rx="1" fill="#fff" />
      <rect x="7" y="24" width="20" height="3" rx="1" fill="#fff" opacity=".7" />
    </svg>
  );
}
