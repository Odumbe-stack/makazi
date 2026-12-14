import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Plus, Search, Upload, UserPlus, Users, X } from 'lucide-react';
import {
  WorkspaceData,
  amendTenancyCoTenants,
  createTenancy,
  createTenant,
  updateTenancyStatus,
  uploadAttachment,
} from '../services/rmsService';
import { Tenancy, UserProfile } from '../types/rms';
import { formatKES, isSafeAssetUrl } from '../lib/currency';
import { TenancyStatementModal } from './TenancyStatementModal';
import { ConfirmModal } from './ConfirmModal';

interface TenantsAndTenanciesTabProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

export const TenantsAndTenanciesTab: React.FC<TenantsAndTenanciesTabProps> = ({
  profile,
  data,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'leases' | 'tenants'>('leases');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'ended'>('all');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Creation modals
  const [showRegisterTenant, setShowRegisterTenant] = useState(false);
  const [showCreateLease, setShowCreateLease] = useState(false);
  const [endingTarget, setEndingTarget] = useState<Tenancy | null>(null);

  // Tenant registration form
  const [tPropertyId, setTPropertyId] = useState('');
  const [tName, setTName] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tIdRef, setTIdRef] = useState('');
  const [tEmergency, setTEmergency] = useState('');
  const [tLinkedUid, setTLinkedUid] = useState('');

  // Tenancy registration form
  const [tenancyUnitId, setTenancyUnitId] = useState('');
  const [selectedTenantIds, setSelectedTenantIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [agreedRent, setAgreedRent] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [rentDueDay, setRentDueDay] = useState(String(data.systemSettings.defaultRentDueDay));
  const [tenancyStatus, setTenancyStatus] = useState<'active' | 'pending'>('active');
  const [termsNotes, setTermsNotes] = useState(
    'Shared lease: co-tenants share one combined monthly rent balance.'
  );
  const [agreementDocUrl, setAgreementDocUrl] = useState('');

  // Amendment modal state
  const [amendingTenancy, setAmendingTenancy] = useState<Tenancy | null>(null);
  const [amendRent, setAmendRent] = useState('');
  const [amendEndDate, setAmendEndDate] = useState('');
  const [amendNotes, setAmendNotes] = useState('');

  // Co-tenants amendment modal state
  const [coTenantsTarget, setCoTenantsTarget] = useState<Tenancy | null>(null);
  const [coTenantIds, setCoTenantIds] = useState<string[]>([]);
  const [coTenantNote, setCoTenantNote] = useState('');

  // Statement modal
  const [statementTenancy, setStatementTenancy] = useState<Tenancy | null>(null);

  const selectedUnit = data.units.find((u) => u.id === tenancyUnitId);
  const eligibleTenants = selectedUnit
    ? data.tenants.filter((t) => t.propertyId === selectedUnit.propertyId && t.status === 'active')
    : data.tenants;

  const filteredLeases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.tenancies.filter((ten) => {
      if (statusFilter !== 'all' && ten.status !== statusFilter) return false;
      if (q) {
        const hay = `${ten.unitCode} ${ten.propertyName} ${ten.tenantNames.join(' ')} ${ten.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.tenancies, searchQuery, statusFilter]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.tenants.filter((t) => {
      if (!q) return true;
      return `${t.fullName} ${t.phone} ${t.email} ${t.identificationRef}`.toLowerCase().includes(q);
    });
  }, [data.tenants, searchQuery]);

  const handleSelectUnit = (uid: string) => {
    setTenancyUnitId(uid);
    const unit = data.units.find((u) => u.id === uid);
    if (unit) {
      setAgreedRent(String(unit.defaultRent));
      setDepositAmount(
        String(Math.round(unit.defaultRent * (unit.depositPolicyMonths || data.systemSettings.depositMonths)))
      );
      setSelectedTenantIds([]);
    }
  };

  const toggleTenantChoice = (tenantId: string) => {
    setSelectedTenantIds((prev) =>
      prev.includes(tenantId) ? prev.filter((id) => id !== tenantId) : [...prev, tenantId]
    );
  };

  const handleAgreementUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingDoc(true);
    setErrorMsg(null);
    try {
      const res = await uploadAttachment(file);
      setAgreementDocUrl(res.url);
      setFeedback(`Uploaded lease document ${file.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Agreement upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    try {
      await createTenant({
        actor: profile,
        propertyId: tPropertyId,
        userId: tLinkedUid,
        fullName: tName,
        email: tEmail,
        phone: tPhone,
        identificationRef: tIdRef,
        emergencyContact: tEmergency,
      });
      setTName('');
      setTEmail('');
      setTPhone('');
      setTIdRef('');
      setTEmergency('');
      setTLinkedUid('');
      setShowRegisterTenant(false);
      setFeedback('Tenant profile saved. You can now link them to a lease.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register tenant.');
    }
  };

  const handleCreateTenancy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) {
      setErrorMsg('Please select a unit for this lease.');
      return;
    }
    const chosenTenants = data.tenants.filter((t) => selectedTenantIds.includes(t.id));
    if (chosenTenants.length === 0) {
      setErrorMsg('Select at least one tenant for the lease.');
      return;
    }
    setErrorMsg(null);
    setFeedback(null);
    try {
      await createTenancy({
        actor: profile,
        unit: selectedUnit,
        tenants: chosenTenants,
        startDate,
        endDate,
        agreedRent: Number(agreedRent),
        rentDueDay: Number(rentDueDay) || data.systemSettings.defaultRentDueDay,
        depositAmount: Number(depositAmount),
        status: tenancyStatus,
        termsNotes,
        agreementDocUrl: agreementDocUrl || undefined,
      });
      setSelectedTenantIds([]);
      setTenancyUnitId('');
      setAgreementDocUrl('');
      setShowCreateLease(false);
      setFeedback(
        `Created ${tenancyStatus} lease for Unit ${selectedUnit.unitCode} (${chosenTenants.length} tenant(s)).`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create lease.');
    }
  };

  const handleSaveAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendingTenancy) return;
    setErrorMsg(null);
    try {
      await updateTenancyStatus({
        actor: profile,
        tenancy: amendingTenancy,
        nextStatus: amendingTenancy.status,
        agreedRent: Number(amendRent) || amendingTenancy.agreedRent,
        endDate: amendEndDate,
        termsNotes: amendNotes,
      });
      setAmendingTenancy(null);
      setFeedback('Lease terms updated.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update lease.');
    }
  };

  const handleSaveCoTenants = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coTenantsTarget) return;
    const chosen = data.tenants.filter((t) => coTenantIds.includes(t.id));
    if (chosen.length === 0) {
      setErrorMsg('At least one tenant must stay linked to the lease.');
      return;
    }
    setErrorMsg(null);
    try {
      await amendTenancyCoTenants({
        actor: profile,
        tenancy: coTenantsTarget,
        tenants: chosen,
        rentCharges: data.rentCharges,
        deposit: data.deposits.find((d) => d.tenancyId === coTenantsTarget.id),
        note: coTenantNote,
      });
      setCoTenantsTarget(null);
      setFeedback('Co-tenants updated and portal access synchronized.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update co-tenants.');
    }
  };

  const handleConfirmEndLease = async () => {
    if (!endingTarget) return;
    setErrorMsg(null);
    try {
      await updateTenancyStatus({
        actor: profile,
        tenancy: endingTarget,
        nextStatus: 'ended',
        endDate: new Date().toISOString().slice(0, 10),
      });
      setEndingTarget(null);
      setFeedback(`Lease for Unit ${endingTarget.unitCode} has ended. The unit is now marked vacant.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to end lease.');
      setEndingTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Tenants & Leases</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Register tenants, start single or shared leases, and view lease statements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={data.properties.length === 0}
            onClick={() => {
              setTPropertyId(data.properties[0]?.id || '');
              setShowRegisterTenant(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Register Tenant
          </button>
          <button
            type="button"
            disabled={data.units.length === 0}
            onClick={() => setShowCreateLease(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Start New Lease
          </button>
        </div>
      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubTab('leases')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'leases' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Leases ({data.tenancies.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tenants')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'tenants' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tenant Directory ({data.tenants.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={subTab === 'leases' ? 'Search tenant, unit, or property...' : 'Search name, phone, or ID...'}
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-56"
            />
          </div>
          {subTab === 'leases' && (
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'active' | 'pending' | 'ended')
              }
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Leases</option>
              <option value="active">Active Only</option>
              <option value="pending">Pending Move-In</option>
              <option value="ended">Ended / Historical</option>
            </select>
          )}
        </div>
      </div>

      {feedback && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-teal-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: LEASES */}
      {subTab === 'leases' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Lease Agreements
            </h2>
            <p className="text-xs text-slate-500">
              Each unit can have one active lease at a time. Past leases remain saved for audit history.
            </p>
          </div>

          {data.tenancies.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Users className="w-8 h-8 mx-auto text-slate-400" />
              <p className="text-sm font-medium text-slate-800">No leases started yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                First register your tenant profiles, then link one or more tenants to a vacant unit to start a lease.
              </p>
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={data.properties.length === 0}
                  onClick={() => {
                    setTPropertyId(data.properties[0]?.id || '');
                    setShowRegisterTenant(true);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  1. Register Tenant
                </button>
                <button
                  type="button"
                  disabled={data.units.length === 0}
                  onClick={() => setShowCreateLease(true)}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  2. Start Lease
                </button>
              </div>
            </div>
          ) : filteredLeases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No leases match your filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Unit & Property</th>
                    <th className="py-3 px-4 font-medium">Tenants</th>
                    <th className="py-3 px-4 font-medium">Dates & Agreement</th>
                    <th className="py-3 px-4 font-medium text-right">Monthly Rent</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLeases.map((ten) => (
                    <tr key={ten.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900">
                          <span className="font-mono font-semibold">{ten.unitCode}</span> · {ten.propertyName}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">{ten.id}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900">{ten.tenantNames.join(', ')}</div>
                        <div className="text-xs text-slate-500">
                          {ten.tenantIds.length > 1
                            ? `Shared lease (${ten.tenantIds.length} co-tenants)`
                            : 'Single tenant'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-600">
                        <div>
                          {ten.startDate} → {ten.endDate || 'Ongoing'}
                        </div>
                        {ten.agreementDocUrl && isSafeAssetUrl(ten.agreementDocUrl) && (
                          <a
                            href={ten.agreementDocUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-teal-700 hover:underline font-sans mt-0.5"
                          >
                            <FileText className="w-3 h-3" />
                            Signed PDF
                          </a>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium tabular-nums">
                        {formatKES(ten.agreedRent)}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs capitalize font-semibold ${
                          ten.status === 'active'
                            ? 'text-emerald-700'
                            : ten.status === 'pending'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {ten.status}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-3 text-xs">
                          <button
                            type="button"
                            onClick={() => setStatementTenancy(ten)}
                            className="inline-flex items-center gap-1 text-teal-700 font-medium hover:underline"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            Statement
                          </button>
                          {ten.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await updateTenancyStatus({
                                    actor: profile,
                                    tenancy: ten,
                                    nextStatus: 'active',
                                  });
                                  await onRefresh();
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Activation blocked.');
                                }
                              }}
                              className="text-emerald-700 font-medium hover:underline"
                            >
                              Activate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCoTenantsTarget(ten);
                              setCoTenantIds(ten.tenantIds);
                              setCoTenantNote(ten.termsNotes);
                            }}
                            className="text-slate-700 hover:underline"
                          >
                            Co-Tenants
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAmendingTenancy(ten);
                              setAmendRent(String(ten.agreedRent));
                              setAmendEndDate(ten.endDate);
                              setAmendNotes(ten.termsNotes);
                            }}
                            className="text-slate-700 hover:underline"
                          >
                            Renew / Edit
                          </button>
                          {ten.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => setEndingTarget(ten)}
                              className="text-red-700 hover:underline"
                            >
                              End Lease
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TENANT DIRECTORY */}
      {subTab === 'tenants' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Tenant Directory
            </h2>
            <p className="text-xs text-slate-500">
              Verified tenant contact details and national ID references.
            </p>
          </div>
          {filteredTenants.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No tenant profiles recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Full Name</th>
                    <th className="py-3 px-4 font-medium">Phone & Email</th>
                    <th className="py-3 px-4 font-medium">ID / Passport Ref</th>
                    <th className="py-3 px-6 font-medium">Emergency Contact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTenants.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-medium text-slate-900">{t.fullName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {t.phone} {t.email ? `· ${t.email}` : ''}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">{t.identificationRef}</td>
                      <td className="py-3 px-6 text-xs text-slate-600">{t.emergencyContact || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Register Tenant */}
      {showRegisterTenant && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateTenant}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Register Tenant</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Save a tenant&apos;s profile so you can add them to a new or shared lease.
                </p>
              </div>
              <button type="button" onClick={() => setShowRegisterTenant(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Property</label>
                <select
                  required
                  value={tPropertyId}
                  onChange={(e) => setTPropertyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select property...</option>
                  {data.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="e.g. Samuel Mwangi"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  type="text"
                  required
                  value={tPhone}
                  onChange={(e) => setTPhone(e.target.value)}
                  placeholder="+254 712 345 678"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">National ID / Passport</label>
                <input
                  type="text"
                  required
                  value={tIdRef}
                  onChange={(e) => setTIdRef(e.target.value)}
                  placeholder="ID-28391042"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email (Optional)</label>
                <input
                  type="email"
                  value={tEmail}
                  onChange={(e) => setTEmail(e.target.value)}
                  placeholder="tenant@example.co.ke"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Emergency Contact</label>
                <input
                  type="text"
                  value={tEmergency}
                  onChange={(e) => setTEmergency(e.target.value)}
                  placeholder="Name & phone"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {data.users.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Link Portal Login Account (Optional)
                </label>
                <select
                  value={tLinkedUid}
                  onChange={(e) => setTLinkedUid(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">None linked yet</option>
                  {data.users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowRegisterTenant(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Save Tenant Profile
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Start New Lease */}
      {showCreateLease && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateTenancy}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Start New Lease</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pick a unit, choose one or more tenants, and confirm monthly rent and deposit.
                </p>
              </div>
              <button type="button" onClick={() => setShowCreateLease(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">1. Choose Rental Unit</label>
                <select
                  required
                  value={tenancyUnitId}
                  onChange={(e) => handleSelectUnit(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select unit...</option>
                  {data.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unitCode} · {u.propertyName} ({u.occupancyStatus}) — {formatKES(u.defaultRent)}/mo
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    2. Select Tenant(s) — Co-tenants share one rent balance
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateLease(false);
                      setTPropertyId(selectedUnit?.propertyId || data.properties[0]?.id || '');
                      setShowRegisterTenant(true);
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    + New Tenant
                  </button>
                </div>
                {eligibleTenants.length === 0 ? (
                  <p className="text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg p-3">
                    {selectedUnit
                      ? `No registered tenants in ${selectedUnit.propertyName} yet. Click "+ New Tenant" above first.`
                      : 'Select a unit first to see available tenants for that property.'}
                  </p>
                ) : (
                  <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-slate-50">
                    {eligibleTenants.map((t) => (
                      <label key={t.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedTenantIds.includes(t.id)}
                          onChange={() => toggleTenantChoice(t.id)}
                          className="rounded border-slate-300"
                        />
                        <span className="font-medium">{t.fullName}</span>
                        <span className="text-slate-500 font-mono">({t.identificationRef})</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Move-In / Start Date</label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">End Date (Optional)</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Agreed Monthly Rent (KES)</label>
                <input
                  type="number"
                  required
                  min={500}
                  value={agreedRent}
                  onChange={(e) => setAgreedRent(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Security Deposit (KES)</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Monthly Due Day (1–28)</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={rentDueDay}
                  onChange={(e) => setRentDueDay(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lease Status</label>
                <select
                  value={tenancyStatus}
                  onChange={(e) => setTenancyStatus(e.target.value as 'active' | 'pending')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">Active (Move-in now)</option>
                  <option value="pending">Pending (Upcoming move-in)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingDoc
                    ? 'Uploading...'
                    : agreementDocUrl
                    ? 'Signed Agreement Attached'
                    : 'Attach Signed Agreement (Optional PDF/Img)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleAgreementUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateLease(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Create Lease
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Renew / Amend Modal */}
      {amendingTenancy && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAmendment}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Renew or Edit Lease ({amendingTenancy.unitCode})
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Agreed Monthly Rent (KES)</label>
              <input
                type="number"
                required
                min={500}
                value={amendRent}
                onChange={(e) => setAmendRent(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
              <input
                type="date"
                value={amendEndDate}
                onChange={(e) => setAmendEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Terms / Renewal Notes</label>
              <textarea
                rows={3}
                value={amendNotes}
                onChange={(e) => setAmendNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAmendingTenancy(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Joint Co-Tenant Amendment Modal */}
      {coTenantsTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCoTenants}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Update Co-Tenants ({coTenantsTarget.unitCode})
            </h3>
            <p className="text-xs text-slate-600">
              Add or remove roommates on this lease. All linked co-tenants share the same balance and portal access.
            </p>
            <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50">
              {data.tenants
                .filter((t) => t.propertyId === coTenantsTarget.propertyId)
                .map((t) => (
                  <label key={t.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={coTenantIds.includes(t.id)}
                      onChange={() =>
                        setCoTenantIds((prev) =>
                          prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                        )
                      }
                      className="rounded border-slate-300"
                    />
                    <span className="font-medium">{t.fullName}</span>
                    <span className="text-slate-500 font-mono">({t.identificationRef})</span>
                  </label>
                ))}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Change</label>
              <textarea
                rows={2}
                value={coTenantNote}
                onChange={(e) => setCoTenantNote(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCoTenantsTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Co-Tenants
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(endingTarget)}
        title={endingTarget ? `End Lease for Unit ${endingTarget.unitCode}?` : 'End Lease?'}
        description="This marks the unit as vacant and stops future monthly rent charges. Past bills, payment receipts, and deposit records remain preserved."
        confirmLabel="End Lease"
        tone="danger"
        onConfirm={handleConfirmEndLease}
        onCancel={() => setEndingTarget(null)}
      />

      {statementTenancy && (
        <TenancyStatementModal
          tenancy={statementTenancy}
          charges={data.rentCharges}
          payments={data.payments}
          allocations={data.allocations}
          deposit={data.deposits.find((d) => d.tenancyId === statementTenancy.id)}
          onClose={() => setStatementTenancy(null)}
        />
      )}
    </div>
  );
};
