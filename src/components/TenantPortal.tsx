import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  FileSpreadsheet,
  Paperclip,
  PhoneCall,
  Plus,
  Receipt,
  Upload,
  UserCog,
  Wrench,
  X,
} from 'lucide-react';
import {
  WorkspaceData,
  createMaintenanceRequest,
  initiateMpesaStkPush,
  markNotificationRead,
  reconcileMpesaCallbackOutcome,
  updateTenantSelfProfile,
  uploadAttachment,
} from '../services/rmsService';
import { MaintenancePriority, Payment, UserProfile } from '../types/rms';
import { formatKES, formatPeriodLabel, formatShortDate, isSafeAssetUrl } from '../lib/currency';
import { ReceiptModal } from './ReceiptModal';
import { TenancyStatementModal } from './TenancyStatementModal';

interface TenantPortalProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

export const TenantPortal: React.FC<TenantPortalProps> = ({
  profile,
  data,
  onRefresh,
}) => {
  const ownTenantProfile = data.tenants.find((t) => t.userId === profile.uid);

  const [selectedTenancyIdx, setSelectedTenancyIdx] = useState(0);
  const [mpesaPhone, setMpesaPhone] = useState(profile.phone || ownTenantProfile?.phone || '0712345678');
  const [mpesaAmount, setMpesaAmount] = useState('');
  const [stkBusy, setStkBusy] = useState(false);
  const [pendingPayment, setPendingPayment] = useState<Payment | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Payment | null>(null);
  const [showStatement, setShowStatement] = useState(false);

  // Repair modal
  const [showRepairModal, setShowRepairModal] = useState(false);
  const [mTitle, setMTitle] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mPriority, setMPriority] = useState<MaintenancePriority>('medium');
  const [mEvidenceUrl, setMEvidenceUrl] = useState('');
  const [uploadingEvidence, setUploadingEvidence] = useState(false);

  // Self-service profile editor
  const [editingProfile, setEditingProfile] = useState(false);
  const [selfPhone, setSelfPhone] = useState(ownTenantProfile?.phone || profile.phone || '');
  const [selfEmergency, setSelfEmergency] = useState(ownTenantProfile?.emergencyContact || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const activeTenancy = data.tenancies[selectedTenancyIdx] || data.tenancies[0];

  const handleSaveSelfProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setErrorMsg(null);
    try {
      await updateTenantSelfProfile({
        actor: profile,
        tenantProfiles: data.tenants,
        phone: selfPhone,
        emergencyContact: selfEmergency,
      });
      setEditingProfile(false);
      setStatusBanner('Your contact details have been updated.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update your profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  if (!activeTenancy) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto my-8 space-y-3">
        <h2 className="font-display text-xl font-bold text-slate-900">
          Your Lease Has Not Been Linked Yet
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          You are signed in as <span className="font-medium text-slate-900">{profile.email}</span>. Once your property manager links your account to your unit lease, you will see your rent balance, M-Pesa payment option, receipts, and repair requests here.
        </p>
      </div>
    );
  }

  const tenancyCharges = data.rentCharges
    .filter((c) => c.tenancyId === activeTenancy.id)
    .sort((a, b) => a.period.localeCompare(b.period));
  const tenancyPayments = data.payments.filter((p) => p.tenancyId === activeTenancy.id);
  const tenancyDeposit = data.deposits.find((d) => d.tenancyId === activeTenancy.id);
  const tenancyMaint = data.maintenanceRequests.filter((m) => m.tenancyId === activeTenancy.id);

  const totalBilled = tenancyCharges.reduce((s, c) => s + (c.status === 'waived' ? 0 : c.amount), 0);
  const totalAllocated = tenancyCharges.reduce((s, c) => s + c.allocatedAmount, 0);
  const currentOutstanding = tenancyCharges.reduce((s, c) => s + c.balance, 0);

  const handleInitiateStkPush = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(mpesaAmount) || currentOutstanding || activeTenancy.agreedRent;
    if (amt <= 0) {
      setErrorMsg('Please enter an amount greater than zero.');
      return;
    }
    setStkBusy(true);
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const res = await initiateMpesaStkPush({
        actor: profile,
        tenancy: activeTenancy,
        phoneNumber: mpesaPhone,
        amount: amt,
      });
      setPendingPayment(res.payment);
      setStatusBanner(`${res.message} Check your phone to enter your M-Pesa PIN.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send M-Pesa prompt.');
    } finally {
      setStkBusy(false);
    }
  };

  const handleSimulateCallback = async (
    scenario: 'success' | 'cancelled' | 'timeout' | 'duplicate_replay'
  ) => {
    if (!pendingPayment) return;
    setStkBusy(true);
    setErrorMsg(null);
    try {
      const result = await reconcileMpesaCallbackOutcome({
        actor: profile,
        payment: pendingPayment,
        tenancy: activeTenancy,
        charges: data.rentCharges,
        scenario,
      });
      setStatusBanner(result.detail);
      if (result.outcome === 'confirmed') {
        setPendingPayment({ ...pendingPayment, status: 'confirmed' });
      } else if (result.outcome === 'cancelled' || result.outcome === 'failed') {
        setPendingPayment(null);
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment confirmation error.');
    } finally {
      setStkBusy(false);
    }
  };

  const handleEvidenceUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingEvidence(true);
    setErrorMsg(null);
    try {
      const res = await uploadAttachment(file);
      setMEvidenceUrl(res.url);
      setStatusBanner(`Attached ${file.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload photo.');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const handleSubmitMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await createMaintenanceRequest({
        actor: profile,
        propertyId: activeTenancy.propertyId,
        propertyName: activeTenancy.propertyName,
        unitId: activeTenancy.unitId,
        unitCode: activeTenancy.unitCode,
        tenancyId: activeTenancy.id,
        linkedUserIds: activeTenancy.linkedUserIds,
        title: mTitle,
        description: mDesc,
        priority: mPriority,
        evidenceUrl: mEvidenceUrl || undefined,
      });
      setMTitle('');
      setMDesc('');
      setMEvidenceUrl('');
      setShowRepairModal(false);
      setStatusBanner('Your repair request has been sent to the property team.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit repair request.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Unit {activeTenancy.unitCode} · {activeTenancy.propertyName}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            View your rent balance, pay with M-Pesa, download receipts, and request repairs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data.tenancies.length > 1 && (
            <select
              value={selectedTenancyIdx}
              onChange={(e) => setSelectedTenancyIdx(Number(e.target.value))}
              aria-label="Switch unit lease"
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {data.tenancies.map((t, idx) => (
                <option key={t.id} value={idx}>
                  {t.unitCode} · {t.propertyName} ({t.status})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setEditingProfile((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <UserCog className="w-3.5 h-3.5" />
            My Contact Info
          </button>
          <button
            type="button"
            onClick={() => setShowStatement(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Full Statement
          </button>
          <button
            type="button"
            onClick={() => setShowRepairModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Request Repair
          </button>
        </div>
      </div>

      {editingProfile && (
        <form
          onSubmit={handleSaveSelfProfile}
          className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-end gap-4"
        >
          <div className="min-w-[200px] flex-1">
            <label className="block text-xs font-medium text-slate-700 mb-1">My Phone Number</label>
            <input
              type="text"
              required
              value={selfPhone}
              onChange={(e) => setSelfPhone(e.target.value)}
              placeholder="+254 712 345 678"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div className="min-w-[240px] flex-1">
            <label className="block text-xs font-medium text-slate-700 mb-1">Emergency Contact</label>
            <input
              type="text"
              value={selfEmergency}
              onChange={(e) => setSelfEmergency(e.target.value)}
              placeholder="Next of kin & phone"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditingProfile(false)}
              className="px-3 py-2 text-xs text-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              {savingProfile ? 'Saving...' : 'Save Info'}
            </button>
          </div>
        </form>
      )}

      {statusBanner && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{statusBanner}</span>
          <button type="button" onClick={() => setStatusBanner(null)} className="text-teal-700">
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

      {/* Balance Overview & M-Pesa Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">
                {activeTenancy.tenantIds.length > 1 ? 'Shared Unit Account' : 'Your Unit Account'}
              </p>
              <h2 className="font-display text-2xl font-bold text-slate-900 mt-1">
                {currentOutstanding > 0 ? `${formatKES(currentOutstanding)} Due` : 'Rent Paid in Full'}
              </h2>
            </div>
            <div className="text-right text-xs">
              <p className="text-slate-500">Due Day</p>
              <p className="font-semibold text-slate-900">Day {activeTenancy.rentDueDay} monthly</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 py-4 border-t border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Monthly Rent</p>
              <p className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {formatKES(activeTenancy.agreedRent)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Paid</p>
              <p className="font-mono text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                {formatKES(totalAllocated)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Balance Left</p>
              <p
                className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
                  currentOutstanding > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {formatKES(currentOutstanding)}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
            <p>
              <span className="font-medium text-slate-900">Tenants on this lease:</span>{' '}
              {activeTenancy.tenantNames.join(' · ')}
            </p>
            {activeTenancy.tenantIds.length > 1 && (
              <p className="text-slate-500">
                You and your co-tenants share one combined rent balance. Any payment made by anyone on this lease reduces the remaining balance.
              </p>
            )}
            <p className="text-slate-500">
              Total rent billed to date: <span className="font-mono text-slate-800">{formatKES(totalBilled)}</span>
            </p>
          </div>
        </div>

        {/* M-Pesa Payment Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Pay Rent via M-Pesa
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter your Safaricom number to receive an M-Pesa PIN prompt on your phone.
            </p>
          </div>

          <form onSubmit={handleInitiateStkPush} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">M-Pesa Phone Number</label>
              <input
                type="text"
                required
                value={mpesaPhone}
                onChange={(e) => setMpesaPhone(e.target.value)}
                placeholder="0712345678"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">Amount to Pay (KES)</label>
                <div className="flex items-center gap-2 text-[11px]">
                  {currentOutstanding > 0 && (
                    <button
                      type="button"
                      onClick={() => setMpesaAmount(String(currentOutstanding))}
                      className="text-teal-700 font-medium hover:underline"
                    >
                      Full balance
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMpesaAmount(String(activeTenancy.agreedRent))}
                    className="text-slate-600 hover:underline"
                  >
                    1 month
                  </button>
                  <button
                    type="button"
                    onClick={() => setMpesaAmount(String(Math.round(activeTenancy.agreedRent / 2)))}
                    className="text-slate-600 hover:underline"
                  >
                    Half
                  </button>
                </div>
              </div>
              <input
                type="number"
                required
                min={1}
                value={mpesaAmount}
                onChange={(e) => setMpesaAmount(e.target.value)}
                placeholder={String(currentOutstanding || activeTenancy.agreedRent)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={stkBusy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
            >
              <PhoneCall className="w-4 h-4" />
              {stkBusy ? 'Sending Prompt...' : 'Send M-Pesa Prompt'}
            </button>
          </form>

          {pendingPayment && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-900">
                  Demo Handset Response ({pendingPayment.status})
                </span>
                <span className="font-mono font-semibold text-slate-700">
                  {formatKES(pendingPayment.amount)}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Rent only updates after Safaricom confirms your PIN. Test each outcome below:
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={stkBusy}
                  onClick={() => handleSimulateCallback('success')}
                  className="px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                >
                  Confirm PIN Paid
                </button>
                <button
                  type="button"
                  disabled={stkBusy}
                  onClick={() => handleSimulateCallback('cancelled')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                >
                  Cancel on Phone
                </button>
                <button
                  type="button"
                  disabled={stkBusy}
                  onClick={() => handleSimulateCallback('timeout')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded"
                >
                  Prompt Timed Out
                </button>
                <button
                  type="button"
                  disabled={stkBusy}
                  onClick={() => handleSimulateCallback('duplicate_replay')}
                  className="px-2.5 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded"
                >
                  Test Duplicate Block
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Rent Bills & Payment Receipts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Monthly Rent Bills
            </h3>
          </div>
          {tenancyCharges.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No monthly bills have been generated yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-2.5 px-6 font-medium">Month</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Billed</th>
                    <th className="py-2.5 px-6 font-medium text-right">Left to Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tenancyCharges.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-6 font-medium text-slate-900">
                        {formatPeriodLabel(c.period)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-xs capitalize font-medium ${
                          c.status === 'paid'
                            ? 'text-emerald-700'
                            : c.status === 'partial'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {c.status}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatKES(c.amount)}</td>
                      <td className="py-2.5 px-6 text-right font-mono font-semibold tabular-nums">
                        {formatKES(c.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Payment Receipts
            </h3>
          </div>
          {tenancyPayments.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No payments recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-2.5 px-6 font-medium">Paid By</th>
                    <th className="py-2.5 px-4 font-medium">Method & Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-6 font-medium text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tenancyPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-6">
                        <div className="font-medium text-slate-900">{p.paidByName}</div>
                        <div className="text-xs text-slate-500 font-mono">{formatShortDate(p.receivedAt)}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <span className="uppercase font-medium">{p.method}</span> · {p.status}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatKES(p.amount)}
                      </td>
                      <td className="py-2.5 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => setReceiptPayment(p)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Security Deposit & Repair Requests */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {tenancyDeposit && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Your Security Deposit
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Held separately from rent and refundable when you move out.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <p className="text-xs text-slate-500">Agreed</p>
                <p className="font-mono font-semibold tabular-nums">{formatKES(tenancyDeposit.requiredAmount)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Held</p>
                <p className="font-mono font-semibold tabular-nums">{formatKES(tenancyDeposit.receivedAmount)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Deductions</p>
                <p className="font-mono font-semibold text-amber-700 tabular-nums">
                  {formatKES(tenancyDeposit.deductedAmount)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Refundable</p>
                <p className="font-mono font-bold text-teal-700 tabular-nums">
                  {formatKES(tenancyDeposit.refundableBalance)}
                </p>
              </div>
            </div>
            {data.depositTransactions.filter((tx) => tx.tenancyId === activeTenancy.id).length > 0 && (
              <div className="border-t border-slate-100 pt-3 space-y-2">
                {data.depositTransactions
                  .filter((tx) => tx.tenancyId === activeTenancy.id)
                  .map((tx) => (
                    <div key={tx.id} className="flex items-center justify-between text-xs text-slate-600">
                      <span>
                        <strong className="uppercase">{tx.type}</strong>: {tx.reason}
                        {tx.approvalStatus === 'pending_approval' ? ' (Pending Approval)' : ''}
                      </span>
                      <span className="font-mono font-medium text-slate-900 tabular-nums">
                        {formatKES(tx.amount)}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Your Repair Requests
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Track maintenance progress for your unit.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRepairModal(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg"
            >
              <Wrench className="w-3.5 h-3.5" />
              New Request
            </button>
          </div>
          {tenancyMaint.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No repair requests submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {tenancyMaint.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-800">{m.title}</span>
                    {m.evidenceUrl && isSafeAssetUrl(m.evidenceUrl) && (
                      <a
                        href={m.evidenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-teal-700 hover:underline"
                      >
                        <Paperclip className="w-3 h-3" />
                        Photo
                      </a>
                    )}
                  </div>
                  <span className="capitalize text-teal-700 font-medium">{m.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Notifications */}
      {data.notifications.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-slate-600" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Messages & Reminders
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {data.notifications.map((n) => (
              <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">{n.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                </div>
                {n.status !== 'read' ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await markNotificationRead(n.id);
                      await onRefresh();
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                  >
                    Mark Read
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Read
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Request Repair */}
      {showRepairModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitMaintenance}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Request a Repair
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tell us what needs fixing in Unit {activeTenancy.unitCode}.
                </p>
              </div>
              <button type="button" onClick={() => setShowRepairModal(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Summary</label>
              <input
                type="text"
                required
                value={mTitle}
                onChange={(e) => setMTitle(e.target.value)}
                placeholder="e.g. Kitchen tap dripping"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Urgency</label>
              <select
                value={mPriority}
                onChange={(e) => setMPriority(e.target.value as MaintenancePriority)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="low">Low — Can wait a few days</option>
                <option value="medium">Medium — Standard repair</option>
                <option value="high">High — Needs prompt attention</option>
                <option value="urgent">Urgent — Water leak, power, or security</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Details</label>
              <textarea
                required
                rows={3}
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Describe where the problem is..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingEvidence
                    ? 'Uploading...'
                    : mEvidenceUrl
                    ? 'Photo Attached'
                    : 'Attach Photo (Optional)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleEvidenceUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowRepairModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptPayment && (
        <ReceiptModal
          payment={receiptPayment}
          tenancy={activeTenancy}
          allocations={data.allocations}
          charges={data.rentCharges}
          onClose={() => setReceiptPayment(null)}
        />
      )}

      {showStatement && (
        <TenancyStatementModal
          tenancy={activeTenancy}
          charges={data.rentCharges}
          payments={data.payments}
          allocations={data.allocations}
          deposit={tenancyDeposit}
          onClose={() => setShowStatement(false)}
        />
      )}
    </div>
  );
};
