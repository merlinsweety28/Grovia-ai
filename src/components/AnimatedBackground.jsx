export default function AnimatedBackground() {
  return (
    <div className="grovia-ambient" aria-hidden="true">
      <div className="ambient-orb orb-emerald" />
      <div className="ambient-orb orb-cyan" />
      <div className="ambient-orb orb-forest" />
      <div className="ambient-grid" />
      <div className="floating-layer">
        {/* Leaf 1 */}
        <svg className="float-item float-1" viewBox="0 0 64 64" fill="none">
          <path d="M14 50C14 24 32 10 52 10C52 30 38 48 14 50Z" stroke="currentColor" strokeWidth="1.6" />
          <path d="M14 50L40 24" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        {/* Citrus slice */}
        <svg className="float-item float-2" viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="22" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="32" cy="32" r="17" stroke="currentColor" strokeWidth="1" strokeDasharray="4 4" />
          <path d="M32 15v34M15 32h34M20 20l24 24M44 20 20 44" stroke="currentColor" strokeWidth="1" opacity="0.65" />
        </svg>
        {/* Basket outline */}
        <svg className="float-item float-3" viewBox="0 0 64 64" fill="none">
          <path d="M14 28h36l-4 24H18L14 28Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M22 28c0-8 4.5-14 10-14s10 6 10 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M26 36v10M32 36v10M38 36v10" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.7" />
        </svg>
        {/* Apple silhouette */}
        <svg className="float-item float-4" viewBox="0 0 64 64" fill="none">
          <path d="M32 18c-8-4-18 3-18 16 0 12 8 21 14 21 2 0 3-1 4-1s2 1 4 1c6 0 14-9 14-21 0-13-10-20-18-16Z" stroke="currentColor" strokeWidth="1.5" />
          <path d="M32 18c1-5 5-8 9-8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {/* Sparkle */}
        <svg className="float-item float-5" viewBox="0 0 48 48" fill="none">
          <path d="m24 4 4.2 15.8L44 24l-15.8 4.2L24 44l-4.2-15.8L4 24l15.8-4.2L24 4Z" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        {/* Sprout */}
        <svg className="float-item float-6" viewBox="0 0 64 64" fill="none">
          <path d="M32 52V28" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M32 34c-11 0-18-6-18-16 11 0 18 6 18 16Z" stroke="currentColor" strokeWidth="1.5" />
          <path d="M32 28c11 0 18-6 18-16-11 0-18 6-18 16Z" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        {/* Hex tech ring */}
        <svg className="float-item float-7" viewBox="0 0 64 64" fill="none">
          <path d="M32 6 54 19v26L32 58 10 45V19L32 6Z" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="32" cy="32" r="8" stroke="currentColor" strokeWidth="1.2" opacity="0.6" />
        </svg>
        {/* Grain / leaf sprig */}
        <svg className="float-item float-8" viewBox="0 0 64 64" fill="none">
          <path d="M16 48 48 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <ellipse cx="26" cy="30" rx="4" ry="8" transform="rotate(-45 26 30)" stroke="currentColor" strokeWidth="1.3" />
          <ellipse cx="38" cy="34" rx="4" ry="8" transform="rotate(45 38 34)" stroke="currentColor" strokeWidth="1.3" />
          <ellipse cx="36" cy="20" rx="3.5" ry="7" transform="rotate(-45 36 20)" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      </div>
    </div>
  );
}
