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
      <rect width="36" height="36" rx="10" fill="#1B4D3A" />
      <path
        d="M10 25V11H14.2L21.8 20.6V11H26V25H21.8L14.2 15.4V25H10Z"
        fill="#34D399"
      />
      <circle cx="25.5" cy="10.5" r="2.2" fill="#A7F3D0" />
    </svg>
  );
}
