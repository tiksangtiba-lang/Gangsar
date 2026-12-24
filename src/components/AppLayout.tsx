import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CreditCard,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { ActivePage, AdminUser, AuthUserProfile, Pengaturan } from '../types';
import { getWibCurrent } from '../utils/format';

interface AppLayoutProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  onLogout: () => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  admin: AdminUser;
  userProfile: AuthUserProfile;
  pengaturan: Pengaturan;
  unpaidCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: ActivePage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'pelanggan', label: 'Data Pelanggan', icon: Users },
  { id: 'pembayaran', label: 'Pembayaran Tagihan', icon: CreditCard },
  { id: 'riwayat', label: 'Riwayat Pembayaran', icon: History },
  { id: 'belum-bayar', label: 'Pelanggan Belum Bayar', icon: AlertTriangle },
  { id: 'laporan', label: 'Laporan Keuangan', icon: BarChart3 },
  { id: 'admin', label: 'Manajemen Admin', icon: ShieldCheck },
  { id: 'pengaturan', label: 'Pengaturan', icon: Settings },
];

export function AppLayout({
  activePage,
  onNavigate,
  onLogout,
  onRefresh,
  isRefreshing,
  admin,
  userProfile,
  pengaturan,
  unpaidCount,
  children,
}: AppLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const wibToday = getWibCurrent();

  const handleNav = (page: ActivePage) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const currentLabel = NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1F44] text-white">
      <div className="px-5 py-5 border-b border-white/10">
        <BrandLogo
          variant="light"
          size="md"
          brandName={pengaturan.nama_usaha || 'GANGSAR NET'}
          subtitle={pengaturan.subjudul_aplikasi || 'Sistem Manajemen Pelanggan WiFi'}
          showSubtitle
        />
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu utama">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#1D6FEB] text-white shadow-sm'
                  : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4.5 h-4.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'belum-bayar' && unpaidCount > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
                    isActive ? 'bg-white/20 text-white' : 'bg-red-500/90 text-white'
                  }`}
                >
                  {unpaidCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-blue-100/85 hover:bg-red-600/20 hover:text-red-200 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4.5 h-4.5 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FB] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-[264px] shrink-0 sticky top-0 h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[272px] max-w-[85vw] h-full shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-3 z-20 p-1.5 rounded-lg text-blue-100 hover:bg-white/10"
              aria-label="Tutup menu"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-base sm:text-lg font-bold text-[#0B1F44] truncate leading-tight">
                {currentLabel}
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                <span>{wibToday.dateLabel} · WIB</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap disabled:opacity-60"
              title="Muat ulang data terbaru dari Google Spreadsheet"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#1D6FEB]' : ''}`} />
              <span className="hidden sm:inline">Perbarui</span>
            </button>

            <div className="h-6 w-px bg-slate-200 hidden sm:block" />

            <div className="flex items-center gap-2.5 min-w-0">
              {userProfile.picture ? (
                <img
                  src={userProfile.picture}
                  alt={admin.nama_admin}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#0B1F44] text-white flex items-center justify-center text-xs font-bold shrink-0">
                  {(admin.nama_admin || 'A').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="hidden md:block text-right leading-tight">
                <div className="text-xs font-bold text-[#0B1F44] truncate max-w-[140px]">
                  {admin.nama_admin}
                </div>
                <div className="text-[11px] text-slate-500 truncate max-w-[140px]">
                  {admin.email_admin}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
