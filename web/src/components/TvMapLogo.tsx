/** Custom SVG logo depicting a modern TV frame with a folded map and route pin inside. */
export function TvMapLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Subtle twin TV antennas */}
      <path
        d="M11 4.5L15.2 9M21 4.5L16.8 9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="10.8" cy="4.2" r="1.3" fill="currentColor" />
      <circle cx="21.2" cy="4.2" r="1.3" fill="currentColor" />

      {/* TV Bezel */}
      <rect
        x="3"
        y="8.5"
        width="26"
        height="18.5"
        rx="4"
        fill="#0b101d"
        stroke="currentColor"
        strokeWidth="2"
      />

      {/* Folded Map Tri-panel inside the TV screen */}
      <path
        d="M7.5 13.8L12.8 12.2L19.2 14.3L24.5 12.5V22.2L19.2 23.8L12.8 21.8L7.5 23.4V13.8Z"
        fill="url(#tvmap-grad)"
        fillOpacity="0.28"
        stroke="url(#tvmap-grad)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Map fold creases */}
      <path
        d="M12.8 12.2V21.8M19.2 14.3V23.8"
        stroke="url(#tvmap-grad)"
        strokeWidth="1.1"
        strokeOpacity="0.7"
      />

      {/* Connected glowing map route nodes inside screen */}
      <path
        d="M10.2 19.6L15.6 16.3L21.6 18.4"
        stroke="#f8fafc"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10.2" cy="19.6" r="1.6" fill="#38bdf8" />
      <circle cx="15.6" cy="16.3" r="1.9" fill="#facc15" />
      <circle cx="21.6" cy="18.4" r="1.6" fill="#c084fc" />

      {/* TV Stand */}
      <path
        d="M11.5 29.2H20.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />

      <defs>
        <linearGradient id="tvmap-grad" x1="7" y1="12" x2="25" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38bdf8" />
          <stop offset="0.55" stopColor="#818cf8" />
          <stop offset="1" stopColor="#c084fc" />
        </linearGradient>
      </defs>
    </svg>
  );
}
