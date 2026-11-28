/**
 * Festive gift box illustration. When `open` is true, the lid flies off.
 * Animations are disabled automatically by the reduced-motion CSS rule.
 */
export function GiftBox({ open = false, wiggle = false, className = '' }: { open?: boolean; wiggle?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={`${className} ${wiggle && !open ? 'animate-wiggle' : ''}`}
      role="img"
      aria-label={open ? 'Caixa de presente aberta' : 'Caixa de presente fechada'}
    >
      {/* sparkles */}
      <g fill="#E9B85A" opacity={open ? 1 : 0.7}>
        <path d="M28 46l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" />
        <path d="M170 34l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        <path d="M176 120l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
        <circle cx="22" cy="132" r="3" />
        <circle cx="150" cy="18" r="2.5" fill="#C84B45" />
        <circle cx="40" cy="20" r="2" fill="#4C956C" />
      </g>

      {/* shadow */}
      <ellipse cx="100" cy="186" rx="62" ry="7" fill="#382B27" opacity="0.1" />

      {/* box body */}
      <rect x="44" y="92" width="112" height="90" rx="10" fill="#C84B45" />
      <rect x="44" y="92" width="112" height="16" fill="#B03E39" />
      <rect x="91" y="92" width="18" height="90" fill="#E9B85A" />
      <rect x="91" y="92" width="18" height="16" fill="#D3A146" />
      {/* polka dots */}
      <g fill="#FFF8EF" opacity="0.35">
        <circle cx="62" cy="128" r="4" />
        <circle cx="76" cy="156" r="3" />
        <circle cx="130" cy="124" r="3" />
        <circle cx="140" cy="158" r="4" />
        <circle cx="60" cy="168" r="2.5" />
      </g>

      {/* lid + bow */}
      <g className={open ? 'animate-lid-open' : ''} style={{ transformOrigin: '100px 80px', transformBox: 'view-box' }}>
        <rect x="36" y="72" width="128" height="26" rx="8" fill="#D9564F" />
        <rect x="91" y="72" width="18" height="26" fill="#E9B85A" />
        <path d="M100 72c-10-22-40-30-40-12 0 10 18 12 40 12z" fill="#E9B85A" />
        <path d="M100 72c10-22 40-30 40-12 0 10-18 12-40 12z" fill="#E9B85A" />
        <path d="M100 72c-8-14-26-20-26-10 0 6 12 8 26 10z" fill="#D3A146" />
        <path d="M100 72c8-14 26-20 26-10 0 6-12 8-26 10z" fill="#D3A146" />
        <circle cx="100" cy="72" r="7" fill="#E9B85A" />
      </g>

      {/* glow when opened */}
      {open && <ellipse cx="100" cy="92" rx="50" ry="10" fill="#FBEFD5" opacity="0.9" className="animate-pop-in" />}
    </svg>
  );
}
