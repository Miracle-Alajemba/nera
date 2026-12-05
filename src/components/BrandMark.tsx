export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Left zigzag arrow pointing down-left (matches Option 5) */}
      <path
        d="M6.8 23.2L13 11.5L17.2 18"
        stroke="currentColor"
        strokeWidth="4.2"
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
      <polygon points="3.4,29.2 11.5,24.6 2.8,19.8" fill="currentColor" />

      {/* Right zigzag arrow pointing up-right (matches Option 5) */}
      <path
        d="M13.8 19.4L18.6 26.6L28.4 12.2"
        stroke="#10B981"
        strokeWidth="4.2"
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
      <polygon points="32.4,6.4 23.3,10.7 31.5,16.3" fill="#10B981" />
    </svg>
  );
}
