import React, { useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  Circle,
  Download,
  FileSpreadsheet,
  Sparkles,
  X,
} from 'lucide-react';
import {
  WorkspaceData,
  generateMonthlyRentCharges,
  queueRentReminders,
  seedSamplePortfolio,
} from '../services/rmsService';
import { Tenancy, UserProfile } from '../types/rms';
import { currentRentPeriod, downloadCsv, formatKES, formatPeriodLabel } from '../lib/currency';
import { AdminTab } from '../App';
import { TenancyStatementModal } from './TenancyStatementModal';

interface OverviewAndReportsProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate?: (tab: AdminTab) => void;
}

export const OverviewAndReports: React.FC<OverviewAndReportsProps> = ({
  profile,
  data,
  onRefresh,
  onNavigate,
}) => {
  const [period, setPeriod] = useState(currentRentPeriod());
  const [reminderType, setReminderType] = useState<'rent_upcoming' | 'rent_due' | 'rent_overdue'>('rent_due');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showBillingModal, setShowBillingModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [statementTenancy, setStatementTenancy] = useState<Tenancy | null>(null);
  const [hideChecklist, setHideChecklist] = useState(false);

  const totalUnits = data.units.length;
  const occupiedUnits = data.units.filter((u) => u.occupancyStatus === 'occupied').length;
  const vacantUnits = data.units.filter((u) => u.occupancyStatus === 'vacant').length;
  const occupancyPct = totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0;

  const activeTenancies = data.tenancies.filter((t) => t.status === 'active');
  const totalBilled = data.rentCharges.reduce((sum, c) => sum + (c.status === 'waived' ? 0 : c.amount), 0);
  const totalAllocated = data.rentCharges.reduce((sum, c) => sum + c.allocatedAmount, 0);
  const totalArrears = data.rentCharges.reduce((sum, c) => sum + c.balance, 0);
  const totalDepositHeld = data.deposits.reduce((sum, d) => sum + d.refundableBalance, 0);

  const pendingDepositApprovals = data.depositTransactions.filter(
    (tx) => tx.approvalStatus === 'pending_approval'
  ).length;
  const openMaintenance = data.maintenanceRequests.filter(
    (m) => m.status !== 'resolved' && m.status !== 'closed'
  ).length;
  const newEnquiries = data.enquiries.filter((e) => e.status === 'new').length;

  const hasProperties = data.properties.length > 0 && data.units.length > 0;
  const hasTenancies = data.tenancies.length > 0;
  const hasCharges = data.rentCharges.length > 0;
  const hasPayments = data.payments.some((p) => p.status === 'confirmed');
  const setupComplete = hasProperties && hasTenancies && hasCharges && hasPayments;

  const handleSeedPortfolio = async () => {
    setBusyAction('seed');
    setBannerMsg(null);
    setErrorMsg(null);
    try {
      const res = await seedSamplePortfolio(profile);
      setBannerMsg(res.message);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not populate sample portfolio.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateCharges = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('charges');
    setBannerMsg(null);
    setErrorMsg(null);
    try {
      const res = await generateMonthlyRentCharges({
        actor: profile,
        tenancies: data.tenancies,
        period,
      });
      setShowBillingModal(false);
      setBannerMsg(
        `Monthly rent billed for ${formatPeriodLabel(period)}: ${res.createdCount} new bill(s) created` +
          (res.skippedCount > 0 ? `, ${res.skippedCount} already billed.` : '.')
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate rent bills.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendReminders = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('reminders');
    setBannerMsg(null);
    setErrorMsg(null);
    try {
      const count = await queueRentReminders({
        actor: profile,
        tenancies: data.tenancies,
        charges: data.rentCharges,
        reminderType,
        settings: data.systemSettings,
      });
      setShowReminderModal(false);
      setBannerMsg(
        count > 0
          ? `Sent ${count} rent reminder notification(s) to tenants.`
          : 'No active tenancies matched that reminder rule right now.'
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send rent reminders.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportArrearsCsv = () => {
    const rows = data.tenancies
      .filter((t) => t.status === 'active')
      .map((t) => {
        const charges = data.rentCharges.filter((c) => c.tenancyId === t.id);
        const billed = charges.reduce((s, c) => s + (c.status === 'waived' ? 0 : c.amount), 0);
        const paid = charges.reduce((s, c) => s + c.allocatedAmount, 0);
        const balance = charges.reduce((s, c) => s + c.balance, 0);
        return [
          t.id,
          t.propertyName,
          t.unitCode,
          t.tenantNames.join(' / '),
          t.agreedRent,
          billed,
          paid,
          balance,
        ];
      });
    downloadCsv(
      `makazi-rent-balances-${period}.csv`,
      ['Lease ID', 'Property', 'Unit', 'Tenants', 'Monthly Rent (KES)', 'Total Billed', 'Paid', 'Balance Due'],
      rows
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Portfolio Overview</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            See occupancy, unpaid rent, and monthly billing status across your properties.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {profile.role === 'admin' && data.properties.length === 0 && (
            <button
              type="button"
              onClick={handleSeedPortfolio}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {busyAction === 'seed' ? 'Loading Sample...' : 'Load Sample Portfolio'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowReminderModal(true)}
            disabled={activeTenancies.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5" />
            Send Rent Reminders
          </button>
          <button
            type="button"
            onClick={() => setShowBillingModal(true)}
            disabled={activeTenancies.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <CalendarCheck2 className="w-3.5 h-3.5" />
            Bill Monthly Rent
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{bannerMsg}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            aria-label="Dismiss message"
            className="text-teal-700 hover:text-teal-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-xl px-5 py-3 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="text-red-700 hover:text-red-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Guided Getting Started Checklist */}
      {!setupComplete && !hideChecklist && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                How to Get Started
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Follow these four steps to set up your rentals and start tracking payments, or click &ldquo;Load Sample Portfolio&rdquo; to explore with demo data.
              </p>
            </div>
            {data.properties.length > 0 && (
              <button
                type="button"
                onClick={() => setHideChecklist(true)}
                className="text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap"
              >
                Hide guide
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate?.('properties')}
              className="text-left p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-slate-50 transition-colors space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>1. Properties & Units</span>
                {hasProperties ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300" />
                )}
              </div>
              <p className="text-xs text-slate-600">
                {hasProperties ? `${data.units.length} unit(s) ready` : 'Add your buildings and rental units.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('tenancies')}
              className="text-left p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-slate-50 transition-colors space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>2. Tenants & Leases</span>
                {hasTenancies ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300" />
                )}
              </div>
              <p className="text-xs text-slate-600">
                {hasTenancies ? `${data.tenancies.length} lease(s) recorded` : 'Register tenants and link them to a unit.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => (activeTenancies.length > 0 ? setShowBillingModal(true) : onNavigate?.('tenancies'))}
              className="text-left p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-slate-50 transition-colors space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>3. Bill Monthly Rent</span>
                {hasCharges ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300" />
                )}
              </div>
              <p className="text-xs text-slate-600">
                {hasCharges ? `${data.rentCharges.length} rent bill(s) generated` : 'Create monthly rent bills for active leases.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('finance')}
              className="text-left p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-slate-50 transition-colors space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                <span>4. Record Payments</span>
                {hasPayments ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300" />
                )}
              </div>
              <p className="text-xs text-slate-600">
                {hasPayments ? 'Payments and receipts active' : 'Log cash, bank, or M-Pesa rent payments.'}
              </p>
            </button>
          </div>
        </div>
      )}

      {/* Action Needed Summary Strip */}
      {(pendingDepositApprovals > 0 || openMaintenance > 0 || newEnquiries > 0) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-amber-950">
            <span className="font-semibold">Needs Your Attention:</span>
            {pendingDepositApprovals > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.('finance')}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-amber-800"
              >
                {pendingDepositApprovals} deposit deduction(s) waiting for approval
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
            {openMaintenance > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.('operations')}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-amber-800"
              >
                {openMaintenance} open repair ticket(s)
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
            {newEnquiries > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.('operations')}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-amber-800"
              >
                {newEnquiries} new viewing enquiry(s)
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate?.('properties')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors"
        >
          <p className="text-xs text-slate-500 mb-1">Occupancy Rate</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">{occupancyPct}%</p>
          <p className="text-xs text-slate-600 mt-1 tabular-nums">
            {occupiedUnits} occupied · {vacantUnits} vacant of {totalUnits} units
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('finance')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors"
        >
          <p className="text-xs text-slate-500 mb-1">Rent Collected</p>
          <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {formatKES(totalAllocated)}
          </p>
          <p className="text-xs text-slate-600 mt-1 tabular-nums">
            Out of {formatKES(totalBilled)} billed
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('finance')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors"
        >
          <p className="text-xs text-slate-500 mb-1">Unpaid Rent Balance</p>
          <p
            className={`font-mono text-2xl font-bold tabular-nums ${
              totalArrears > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatKES(totalArrears)}
          </p>
          <p className="text-xs text-slate-600 mt-1">
            Across {activeTenancies.length} active lease(s)
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('finance')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-5 transition-colors"
        >
          <p className="text-xs text-slate-500 mb-1">Security Deposits Held</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatKES(totalDepositHeld)}
          </p>
          <p className="text-xs text-slate-600 mt-1">Kept separate from rent</p>
        </button>
      </div>

      {/* Rent Balances by Lease */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Rent Balances by Lease
            </h3>
            <p className="text-xs text-slate-500">
              Shared units have one combined balance—payments from any co-tenant reduce the amount owed.
            </p>
          </div>
          {data.tenancies.length > 0 && (
            <button
              type="button"
              onClick={handleExportArrearsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
        </div>

        {data.tenancies.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">No leases have been created yet.</p>
            <button
              type="button"
              onClick={() => onNavigate?.('tenancies')}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              Go to Tenants & Leases
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-3 px-6 font-medium">Unit & Property</th>
                  <th className="py-3 px-4 font-medium">Tenants</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Monthly Rent</th>
                  <th className="py-3 px-4 font-medium text-right">Paid</th>
                  <th className="py-3 px-4 font-medium text-right">Balance Due</th>
                  <th className="py-3 px-6 font-medium text-right">Statement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.tenancies.map((tenancy) => {
                  const charges = data.rentCharges.filter((c) => c.tenancyId === tenancy.id);
                  const paid = charges.reduce((s, c) => s + c.allocatedAmount, 0);
                  const balance = charges.reduce((s, c) => s + c.balance, 0);
                  return (
                    <tr key={tenancy.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <span className="font-mono font-semibold text-slate-900">{tenancy.unitCode}</span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="text-slate-700">{tenancy.propertyName}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{tenancy.tenantNames.join(', ')}</td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-600">{tenancy.status}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatKES(tenancy.agreedRent)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700 tabular-nums">
                        {formatKES(paid)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                          balance > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatKES(balance)}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => setStatementTenancy(tenancy)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Occupancy Summary by Property */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Occupancy by Property
            </h3>
            <p className="text-xs text-slate-500">How many units are rented vs. available in each building.</p>
          </div>
        </div>
        {data.properties.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No properties added yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-3 px-6 font-medium">Property</th>
                  <th className="py-3 px-4 font-medium">Location</th>
                  <th className="py-3 px-4 font-medium text-right">Units</th>
                  <th className="py-3 px-4 font-medium text-right">Occupied</th>
                  <th className="py-3 px-4 font-medium text-right">Vacant</th>
                  <th className="py-3 px-6 font-medium text-right">Occupancy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.properties.map((prop) => {
                  const pUnits = data.units.filter((u) => u.propertyId === prop.id);
                  const occ = pUnits.filter((u) => u.occupancyStatus === 'occupied').length;
                  const vac = pUnits.filter((u) => u.occupancyStatus === 'vacant').length;
                  const rate = pUnits.length > 0 ? Math.round((occ / pUnits.length) * 100) : 0;
                  return (
                    <tr key={prop.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-medium text-slate-900">
                        {prop.name} <span className="font-mono text-xs text-slate-500">({prop.propertyCode})</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{prop.location}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{pUnits.length}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{occ}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{vac}</td>
                      <td className="py-3 px-6 text-right font-mono font-semibold tabular-nums">{rate}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bill Monthly Rent Modal */}
      {showBillingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleGenerateCharges}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Bill Monthly Rent
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Creates one monthly rent bill per active lease. Leases already billed for this month are safely skipped.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBillingModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Month to Bill</label>
              <input
                type="month"
                required
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-600">
              Active leases to check: <strong className="text-slate-900">{activeTenancies.length}</strong>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowBillingModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {busyAction === 'charges' ? 'Creating Bills...' : `Bill ${formatPeriodLabel(period)}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Send Rent Reminders Modal */}
      {showReminderModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSendReminders}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Send Rent Reminders
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Send portal notifications to tenants based on your reminder rules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Which reminder should be sent?</label>
              <select
                value={reminderType}
                onChange={(e) =>
                  setReminderType(e.target.value as 'rent_upcoming' | 'rent_due' | 'rent_overdue')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="rent_upcoming">
                  Upcoming Rent ({data.systemSettings.reminderDaysBefore} days before due date)
                </option>
                <option value="rent_due">
                  Due Today (Day {data.systemSettings.defaultRentDueDay} of the month)
                </option>
                <option value="rent_overdue">
                  Overdue Balance Notice (only leases with unpaid rent)
                </option>
              </select>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowReminderModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {busyAction === 'reminders' ? 'Sending...' : 'Send Reminders'}
              </button>
            </div>
          </form>
        </div>
      )}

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
