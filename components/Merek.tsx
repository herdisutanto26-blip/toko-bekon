import { LOGO_BIRU as BIRU, LOGO_ORANYE as ORANYE } from "@/lib/logo";

export function Logo({ className = "h-10 w-auto" }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 312" className={`shrink-0 ${className}`} aria-hidden="true">
      <path fill="#4DAAE5" d={BIRU} />
      <path fill="#E48B45" d={ORANYE} />
    </svg>
  );
}

export function Merek({
  className = "",
  logo = "h-9 w-auto",
  nama = "text-lg",
}: {
  className?: string;
  logo?: string;
  nama?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Logo className={logo} />
      <span className={`whitespace-nowrap font-bold leading-none ${nama}`}>
        <span className="text-merek-biru-tua">Toko </span>
        <span className="text-orange-600">Bekon</span>
      </span>
    </span>
  );
}
