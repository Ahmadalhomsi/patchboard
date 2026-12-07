/** The Patchboard mark: a board of tiles where one tile is patched. */
export function LogoMark({ size = 28, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="#4F46E5" />
      <rect x="6" y="6" width="9" height="9" rx="2.25" fill="#FFFFFF" fillOpacity="0.95" />
      <rect x="17" y="6" width="9" height="9" rx="2.25" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="6" y="17" width="9" height="9" rx="2.25" fill="#FFFFFF" fillOpacity="0.55" />
      <rect x="17" y="17" width="9" height="9" rx="2.25" fill="#16A34A" />
      <path
        d="M19.3 21.6 21 23.3 24 20"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Horizontal wordmark: mark + name. Text follows the current theme color. */
export function Wordmark({ size = 28, collapse = false }: { size?: number; collapse?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} />
      <span className={`text-[1.0625rem] font-bold tracking-tight text-fg ${collapse ? "hidden sm:inline" : ""}`}>
        Patchboard
      </span>
    </span>
  );
}
