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
      {/* Left upward exchange arrow forming left + upper-diagonal of N */}
      <path
        d="M6.5 29.5V12.2L4.2 14.5L2.2 12.5L8.2 6.5L14.2 12.5L12.2 14.5L10.3 12.6V29.5H6.5Z"
        fill="#059669"
      />
      <path
        d="M10.3 11.2L21.8 25.2L18.9 27.6L8.2 14.6L10.3 11.2Z"
        fill="#059669"
      />
      {/* Right downward exchange arrow forming right + lower-diagonal of N */}
      <path
        d="M29.5 6.5V23.8L31.8 21.5L33.8 23.5L27.8 29.5L21.8 23.5L23.8 21.5L25.7 23.4V6.5H29.5Z"
        fill="#34D399"
      />
      <path
        d="M25.7 24.8L14.2 10.8L17.1 8.4L27.8 21.4L25.7 24.8Z"
        fill="#34D399"
      />
    </svg>
  );
}
