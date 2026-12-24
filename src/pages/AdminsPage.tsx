import React, { useState } from 'react';
import { Loader2, Power, ShieldCheck, UserPlus } from 'lucide-react';
import type { AdminStatus, AdminUser, AppSnapshot } from '../types';
import { ConfirmModal, ModalShell, StatusBadge } from '../components/UiPrimitives';

interface AdminsPageProps {
  data: AppSnapshot;
  onCreateAdmin: (payload: {
    nama_admin: string;
    email_admin: string;
    status_admin: AdminStatus;
  }) => Promise<void>;
  onToggleAdminStatus: (idAdmin: string, status: AdminStatus) => Promise<void>;
}

export function AdminsPage({
  data,
  onCreateAdmin,
  onToggleAdminStatus,
}: AdminsPageProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<AdminStatus>('Aktif');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<AdminUser | null>(null);

  const activeCount = data.admin.filter((a) => a.status_admin === 'Aktif').length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!nama.trim() || !email.trim()) {
      setFormError('Nama dan email Google admin wajib diisi.');
      return;
    }

    setIsSaving(true);
    try {
      await onCreateAdmin({
        nama_admin: nama.trim(),
        email_admin: email.trim().toLowerCase(),
        status_admin: status,
      });
      setFormOpen(false);
      setNama('');
      setEmail('');
      setStatus('Aktif');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menambahkan admin.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Manajemen Admin
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {activeCount} admin aktif dari {data.admin.length} total akun terdaftar · Sistem tertutup
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setFormOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          Tambah Admin
        </button>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-blue-900">
        <ShieldCheck className="w-5 h-5 text-[#1D6FEB] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          Hanya admin aktif yang dapat menambahkan admin baru. Admin yang dinonaktifkan otomatis kehilangan akses saat memuat ulang atau mengakses data. Sistem mencegah penonaktifan admin aktif terakhir.
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-semibold px-4 py-3">ID Admin</th>
                <th className="text-left font-semibold px-3 py-3">Nama Admin</th>
                <th className="text-left font-semibold px-3 py-3">Email Google</th>
                <th className="text-left font-semibold px-3 py-3">Tanggal Terdaftar</th>
                <th className="text-left font-semibold px-3 py-3">Ditambahkan Oleh</th>
                <th className="text-left font-semibold px-3 py-3">Status Admin</th>
                <th className="text-right font-semibold px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.admin.map((adm) => {
                const isLastActive = adm.status_admin === 'Aktif' && activeCount <= 1;
                const isSelf = adm.email_admin.toLowerCase() === data.currentAdmin.email_admin.toLowerCase();

                return (
                  <tr key={adm.id_admin} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1D6FEB] whitespace-nowrap">
                      {adm.id_admin}
                    </td>
                    <td className="px-3 py-3 font-bold text-[#0B1F44] whitespace-nowrap">
                      {adm.nama_admin}
                      {isSelf && (
                        <span className="ml-2 text-[11px] font-medium text-slate-400">(Anda)</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                      {adm.email_admin}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {adm.tanggal_terdaftar || '-'}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {adm.ditambahkan_oleh || '-'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusBadge status={adm.status_admin} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isLastActive}
                        onClick={() => setConfirmTarget(adm)}
                        title={
                          isLastActive
                            ? 'Admin aktif terakhir tidak dapat dinonaktifkan'
                            : adm.status_admin === 'Aktif'
                              ? 'Nonaktifkan Admin'
                              : 'Aktifkan Admin'
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          adm.status_admin === 'Aktif'
                            ? 'border-amber-300 text-amber-800 hover:bg-amber-50'
                            : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {adm.status_admin === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Admin Modal */}
      <ModalShell
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Tambah Admin Baru"
        subtitle="Admin baru harus masuk menggunakan email Google yang didaftarkan di bawah."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama Admin *
            </label>
            <input
              type="text"
              required
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="Contoh: Admin Lapangan 2"
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Email Google Admin Baru *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@gmail.com"
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Status Admin
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AdminStatus)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="Aktif">Aktif</option>
              <option value="Nonaktif">Nonaktif</option>
            </select>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              Simpan Admin
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Confirm Status Toggle */}
      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.status_admin === 'Aktif' ? 'Nonaktifkan Admin?' : 'Aktifkan Kembali Admin?'
        }
        description={
          confirmTarget?.status_admin === 'Aktif'
            ? `Akun ${confirmTarget?.nama_admin} (${confirmTarget?.email_admin}) tidak akan dapat masuk atau mengakses data Gangsar NET sampai diaktifkan kembali.`
            : `Akun ${confirmTarget?.nama_admin} (${confirmTarget?.email_admin}) akan kembali memiliki akses penuh ke aplikasi Gangsar NET.`
        }
        variant={confirmTarget?.status_admin === 'Aktif' ? 'danger' : 'primary'}
        confirmLabel={confirmTarget?.status_admin === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
        loading={isSaving}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={async () => {
          if (!confirmTarget) return;
          setIsSaving(true);
          try {
            await onToggleAdminStatus(
              confirmTarget.id_admin,
              confirmTarget.status_admin === 'Aktif' ? 'Nonaktif' : 'Aktif'
            );
            setConfirmTarget(null);
          } finally {
            setIsSaving(false);
          }
        }}
      />
    </div>
  );
}
