interface BrandLogoProps {
  variant?: 'light' | 'dark';
  showSubtitle?: boolean;
  subtitle?: string;
  brandName?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({
  variant = 'dark',
  showSubtitle = false,
  subtitle = 'Sistem Manajemen Pelanggan WiFi',
  brandName = 'GANGSAR NET',
  size = 'md',
}: BrandLogoProps) {
  const iconDim = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : 'h-10 w-10';
  const titleSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const titleColor = variant === 'light' ? 'text-white' : 'text-[#0B1F44]';
  const subColor = variant === 'light' ? 'text-blue-200/80' : 'text-slate-500';

  return (
    <div className="flex items-center gap-3 min-w-0">
      <div
        className={`${iconDim} shrink-0 rounded-xl flex items-center justify-center ${
          variant === 'light'
            ? 'bg-gradient-to-br from-[#2B7FFF] to-[#1D6FEB] shadow-md shadow-blue-950/30'
            : 'bg-gradient-to-br from-[#0B1F44] to-[#1D6FEB] shadow-sm'
        }`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-[62%] h-[62%]" fill="none">
          <path
            d="M4.5 13.5C10.8 7.6 21.2 7.6 27.5 13.5"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M8.8 18C12.8 14.3 19.2 14.3 23.2 18"
            stroke="#93C5FD"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M13 22.3C14.7 20.8 17.3 20.8 19 22.3"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <circle cx="16" cy="26" r="2.2" fill="#FFFFFF" />
        </svg>
      </div>
      <div className="min-w-0">
        <div className={`${titleSize} font-extrabold tracking-tight leading-tight truncate ${titleColor}`}>
          {brandName}
        </div>
        {showSubtitle && (
          <div className={`text-xs font-medium leading-tight truncate mt-0.5 ${subColor}`}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
