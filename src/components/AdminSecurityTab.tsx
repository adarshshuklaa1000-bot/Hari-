import { useRef, useState } from 'react';
import {
  Ban,
  DatabaseBackup,
  Download,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { AdminMemberRecord, BlockedDeviceRecord } from '../types/raavankingx';

interface AdminSecurityTabProps {
  blockedDevices: BlockedDeviceRecord[];
  adminMembers: AdminMemberRecord[];
  bootstrapEmails: string[];
  saving: boolean;
  onBlockDevice: (deviceId: string, reason: string) => Promise<void>;
  onUnblockDevice: (deviceId: string) => Promise<void>;
  onAddAdminMember: (email: string, uid: string, role: 'admin' | 'super_admin') => Promise<void>;
  onRemoveAdminMember: (uid: string) => Promise<void>;
  onDownloadBackup: () => Promise<void>;
  onRestoreBackup: (jsonPayload: unknown) => Promise<void>;
  onSyncRecordsToFirestore: () => Promise<void>;
}

export function AdminSecurityTab({
  blockedDevices,
  adminMembers,
  bootstrapEmails,
  saving,
  onBlockDevice,
  onUnblockDevice,
  onAddAdminMember,
  onRemoveAdminMember,
  onDownloadBackup,
  onRestoreBackup,
  onSyncRecordsToFirestore,
}: AdminSecurityTabProps) {
  const [blockDeviceId, setBlockDeviceId] = useState('');
  const [blockReason, setBlockReason] = useState('Suspicious automation / abuse detected.');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberUid, setMemberUid] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'super_admin'>('admin');
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  async function handleBlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!blockDeviceId.trim()) return;
    await onBlockDevice(blockDeviceId.trim(), blockReason.trim());
    setBlockDeviceId('');
  }

  async function handleTeamSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    await onAddAdminMember(memberEmail.trim(), memberUid.trim(), memberRole);
    setMemberEmail('');
    setMemberUid('');
  }

  async function handleRestoreFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text);
    await onRestoreBackup(parsed);
  }

  return (
    <div className="space-y-6">
      {/* Device Blocklist Manager */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-500" />
            Blocked Devices Firewall ({blockedDevices.length})
          </h2>
          <p className="text-xs rkx-text-muted mt-0.5">
            Blocked devices are kicked out immediately in real time and cannot activate keys or open the portal.
          </p>
        </div>

        <form onSubmit={handleBlockSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={blockDeviceId}
            onChange={(e) => setBlockDeviceId(e.target.value)}
            placeholder="Device ID (e.g. RKXDEV_...)"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
          />
          <input
            type="text"
            value={blockReason}
            onChange={(e) => setBlockReason(e.target.value)}
            placeholder="Reason shown to visitor"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-2.5 text-xs font-bold"
          >
            <Ban className="h-3.5 w-3.5" />
            Block Device Live
          </button>
        </form>

        <div className="space-y-2">
          {blockedDevices.length === 0 ? (
            <p className="text-xs rkx-text-muted">No devices are currently blocked.</p>
          ) : (
            blockedDevices.map((b) => (
              <div
                key={b.deviceId}
                className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-mono-tabular font-bold rkx-text-primary">{b.deviceId}</p>
                  <p className="text-[11px] rkx-text-muted">
                    {b.reason} · Blocked by {b.blockedBy} on {new Date(b.blockedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onUnblockDevice(b.deviceId)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-300"
                >
                  Unblock Device
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Co-Admin Team Manager */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div>
          <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 rkx-text-accent" />
            Authorized Admin Team
          </h3>
          <p className="text-xs rkx-text-muted mt-0.5">
            Primary Owner accounts: {bootstrapEmails.join(', ')}. Add trusted co-admin Google emails below.
          </p>
        </div>

        <form onSubmit={handleTeamSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="email"
            required
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            placeholder="Co-Admin Google Email"
            className="sm:col-span-2 rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
          />
          <input
            type="text"
            value={memberUid}
            onChange={(e) => setMemberUid(e.target.value)}
            placeholder="Firebase UID (Optional)"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
          />
          <div className="flex gap-2">
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value === 'super_admin' ? 'super_admin' : 'admin')}
              className="rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-xs font-semibold rkx-text-primary"
            >
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2.5 text-xs font-bold"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        </form>

        <div className="space-y-2">
          {adminMembers.map((m) => (
            <div
              key={m.uid}
              className="rounded-xl border rkx-border rkx-surface px-4 py-3 flex items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-semibold rkx-text-primary">{m.email}</p>
                <p className="font-mono-tabular text-[11px] rkx-text-muted">
                  Role: {m.role} · UID: {m.uid}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onRemoveAdminMember(m.uid)}
                className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-500"
                title="Remove Admin"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Cloud Sync + Full Backup / Restore */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <DatabaseBackup className="h-5 w-5 rkx-text-brand-accent" />
            Full Portal Backup, Restore &amp; Cloud Sync
          </h3>
          <p className="text-xs rkx-text-muted mt-0.5">
            Download a full JSON snapshot of settings, AroLinks, custom books, keys, and blocked devices, or restore anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void onDownloadBackup()}
            className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" />
            Export Full JSON Backup
          </button>

          <input
            ref={restoreFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleRestoreFile(file);
            }}
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => restoreFileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-4 py-2.5 text-xs font-bold rkx-text-primary"
          >
            <Upload className="h-3.5 w-3.5 rkx-text-accent" />
            Restore From JSON File
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void onSyncRecordsToFirestore()}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold rkx-text-brand-accent"
          >
            Sync Keys &amp; Audit Logs to Firestore
          </button>
        </div>
      </div>
    </div>
  );
}
