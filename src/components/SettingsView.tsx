import React, { useEffect, useState } from 'react';
import { RotateCcw, Plus, Building2, Users } from 'lucide-react';
import { medSupplyApi } from '../api';
import type { AuthUser, DashboardSnapshot, UserRole } from '../types';

export const SettingsView: React.FC<{
  snapshot: DashboardSnapshot;
  currentUser: AuthUser;
  simBusy: boolean;
  onResetNetwork: () => void;
  onToast: (msg: string) => void;
  onAddFacility: (data: {
    name: string;
    code: string;
    facilityType: string;
    region: string;
    coldChainCertified: boolean;
    defaultTransitDays: number;
  }) => Promise<void>;
}> = ({ snapshot, currentUser, simBusy, onResetNetwork, onToast, onAddFacility }) => {
  const isAdmin = currentUser.role === 'admin';

  const [name, setName] = useState('');
  const [code, setCode] = useState(`FAC-${String.fromCharCode(65 + snapshot.facilities.length)}`);
  const [facilityType, setFacilityType] = useState('General Hospital Pharmacy');
  const [region, setRegion] = useState('');
  const [coldChainCertified, setColdChainCertified] = useState(true);
  const [defaultTransitDays, setDefaultTransitDays] = useState(1);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('pharmacist');
  const [creatingUser, setCreatingUser] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setUsersLoading(true);
    medSupplyApi
      .listUsers()
      .then((res) => {
        if (!cancelled) {
          setUsers(res.users);
          setUsersError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setUsersError(err instanceof Error ? err.message : 'Unable to load staff accounts');
        }
      })
      .finally(() => {
        if (!cancelled) setUsersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const handleCreateStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingUser) return;
    setCreatingUser(true);
    setUsersError(null);
    try {
      const res = await medSupplyApi.createUser({
        name: newUserName,
        email: newUserEmail,
        password: newUserPassword,
        role: newUserRole,
      });
      setUsers(res.users);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      onToast(`Created ${res.user.role} account for ${res.user.name}.`);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Unable to create staff account');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleRoleChange = async (userId: string, role: UserRole) => {
    try {
      const res = await medSupplyApi.updateUserRole(userId, role);
      setUsers(res.users);
      onToast(`Updated ${res.user.name}'s role to ${res.user.role}.`);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Unable to update role');
    }
  };

  const facilityShortName = (id: string) => {
    const match = snapshot.facilities.find((f) => f.id === id);
    return match ? match.name.split('·')[1]?.trim() || match.name : id;
  };

  const handleSubmitHospital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim() || !region.trim()) {
      setFormError('Please enter a hospital name, short code, and area/region.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onAddFacility({
        name,
        code,
        facilityType,
        region,
        coldChainCertified,
        defaultTransitDays,
      });
      setName('');
      setRegion('');
      setCode(`FAC-${String.fromCharCode(65 + snapshot.facilities.length + 1)}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add hospital');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-gradient-to-r from-teal-50/80 via-white to-sky-50/70 border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-slate-900">Connected Hospitals &amp; Access Controls</h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Signed in as <strong className="text-slate-900">{currentUser.name}</strong> ({currentUser.role}).{' '}
            {isAdmin
              ? 'Manage staff permissions, add hospitals or clinics, or reset the demo back to Day 0.'
              : 'View connected hospital fridge availability and delivery times across the network.'}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            disabled={simBusy}
            onClick={onResetNetwork}
            className="px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset Demo to Day 0
          </button>
        )}
      </div>

      {/* Staff Accounts & Role Permissions (Admin Only) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">Staff Accounts &amp; Role Permissions</h3>
            </div>
            <span className="text-xs text-slate-500">Admin · Pharmacist · Viewer</span>
          </div>

          <form onSubmit={handleCreateStaffUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="staff-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="staff-name"
                type="text"
                required
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="e.g. Sam Rivera"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="staff-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Work Email
              </label>
              <input
                id="staff-email"
                type="email"
                required
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                placeholder="sam@hospital.org"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="staff-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Password (min 8)
              </label>
              <input
                id="staff-password"
                type="password"
                required
                minLength={8}
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder="Temporary password"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="staff-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Role
              </label>
              <select
                id="staff-role"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="pharmacist">Pharmacist (Edit &amp; Orders)</option>
                <option value="viewer">Viewer (Read-only)</option>
                <option value="admin">Admin (Full Control)</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={creatingUser}
                className="w-full px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {creatingUser ? 'Adding...' : 'Add Staff Account'}
              </button>
            </div>
          </form>

          {usersError && <p role="alert" className="text-xs text-red-700">{usersError}</p>}

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Staff Member</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4">Role Permission</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersLoading ? (
                  <tr>
                    <td colSpan={3} className="py-4 px-4 text-slate-500">
                      Loading staff accounts...
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {u.name}
                        {u.id === currentUser.id && <span className="text-teal-700 font-normal"> · You</span>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 font-mono">{u.email}</td>
                      <td className="py-2.5 px-4">
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                          aria-label={`Role for ${u.name}`}
                          className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
                        >
                          <option value="admin">Admin</option>
                          <option value="pharmacist">Pharmacist</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add New Hospital Form (Admin Only) */}
      {isAdmin && (
        <form
          onSubmit={handleSubmitHospital}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900">Add a New Hospital or Clinic</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label htmlFor="hospital-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Hospital Name
              </label>
              <input
                id="hospital-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. City Central Hospital"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="hospital-code" className="block text-xs font-semibold text-slate-700 mb-1">
                Short Code
              </label>
              <input
                id="hospital-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. FAC-D"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="hospital-region" className="block text-xs font-semibold text-slate-700 mb-1">
                Area / Region
              </label>
              <input
                id="hospital-region"
                type="text"
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="e.g. South Zone"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="hospital-transit" className="block text-xs font-semibold text-slate-700 mb-1">
                Delivery Time (days)
              </label>
              <input
                id="hospital-transit"
                type="number"
                min={1}
                max={7}
                value={defaultTransitDays}
                onChange={(e) => setDefaultTransitDays(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <select
                value={facilityType}
                onChange={(e) => setFacilityType(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                aria-label="Hospital type"
              >
                <option value="General Hospital Pharmacy">General Hospital Pharmacy</option>
                <option value="Outpatient & Trauma Clinic">Outpatient &amp; Trauma Clinic</option>
                <option value="Regional Distribution Hub">Regional Distribution Hub</option>
                <option value="Community Health Center">Community Health Center</option>
              </select>

              <label htmlFor="hospital-fridge" className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  id="hospital-fridge"
                  type="checkbox"
                  checked={coldChainCertified}
                  onChange={(e) => setColdChainCertified(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Has Medical Fridge (2–8°C)
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {saving ? 'Adding Hospital...' : 'Add Hospital'}
            </button>
          </div>

          {formError && <p role="alert" className="text-xs text-red-700">{formError}</p>}
        </form>
      )}

      {/* Connected Hospitals List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {snapshot.facilities.map((fac) => (
          <div key={fac.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
            <div className="text-xs font-mono text-teal-700">
              {fac.code} · {fac.region}
            </div>
            <h3 className="text-sm font-semibold text-slate-900">{fac.name}</h3>
            <p className="text-xs text-slate-600">{fac.facilityType}</p>
            <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1.5">
              <div>
                Medical Fridge (2–8°C):{' '}
                <strong className="text-slate-900">{fac.coldChainCertified ? 'Available' : 'Not Available'}</strong>
              </div>
              <div>
                Delivery Time to Other Hospitals:
                <ul className="mt-1 space-y-0.5 font-mono tabular-nums text-slate-800">
                  {Object.entries(fac.transitDays).map(([peerId, d]) => (
                    <li key={peerId}>
                      {facilityShortName(peerId)}: {d} {d === 1 ? 'day' : 'days'}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
