import React, { useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import { saveSystemSettings } from '../services/rmsService';
import { SystemSettings, UserProfile } from '../types/rms';

interface SettingsTabProps {
  profile: UserProfile;
  settings: SystemSettings;
  onRefresh: () => Promise<void>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  profile,
  settings,
  onRefresh,
}) => {
  const [defaultRentDueDay, setDefaultRentDueDay] = useState(String(settings.defaultRentDueDay));
  const [depositMonths, setDepositMonths] = useState(String(settings.depositMonths));
  const [reminderDaysBefore, setReminderDaysBefore] = useState(String(settings.reminderDaysBefore));
  const [reminderDaysAfterText, setReminderDaysAfterText] = useState(
    settings.reminderDaysAfter.join(', ')
  );
  const [overpaymentPolicy, setOverpaymentPolicy] = useState<'retain_advance_credit' | 'manual_refund'>(
    settings.overpaymentPolicy
  );
  const [requireAdminDepositApproval, setRequireAdminDepositApproval] = useState(
    settings.requireAdminDepositApproval
  );
  const [unitCategories, setUnitCategories] = useState<string[]>(settings.unitCategories);
  const [newCategory, setNewCategory] = useState('');
  const [retentionMonths, setRetentionMonths] = useState(String(settings.retentionMonths));
  const [privacyContactEmail, setPrivacyContactEmail] = useState(settings.privacyContactEmail);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAddCategory = () => {
    const clean = newCategory.trim();
    if (!clean) return;
    if (unitCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setErrorMsg('That unit type already exists.');
      return;
    }
    setUnitCategories((prev) => [...prev, clean]);
    setNewCategory('');
    setErrorMsg(null);
  };

  const handleRemoveCategory = (cat: string) => {
    if (unitCategories.length <= 1) {
      setErrorMsg('Keep at least one unit type in your list.');
      return;
    }
    setUnitCategories((prev) => prev.filter((c) => c !== cat));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);

    const parsedAfter = reminderDaysAfterText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 60);

    try {
      await saveSystemSettings({
        actor: profile,
        settings: {
          defaultRentDueDay: Number(defaultRentDueDay) || 1,
          depositMonths: Number(depositMonths) || 1,
          reminderDaysBefore: Number(reminderDaysBefore) || 3,
          reminderDaysAfter: parsedAfter.length > 0 ? parsedAfter : [3, 7],
          overpaymentPolicy,
          requireAdminDepositApproval,
          unitCategories,
          retentionMonths: Number(retentionMonths) || 84,
          privacyContactEmail: privacyContactEmail.trim() || profile.email,
        },
      });
      setFeedback('Settings saved.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Settings & Policies</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Set company defaults for rent due dates, reminder timing, security deposit approvals, and unit types.
        </p>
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

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Rent Billing & Deposit Rules
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Monthly Due Day (1–28)
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  required
                  value={defaultRentDueDay}
                  onChange={(e) => setDefaultRentDueDay(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Standard Security Deposit (Months)
                </label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  step="0.5"
                  required
                  value={depositMonths}
                  onChange={(e) => setDepositMonths(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Remind Before Due Date (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  required
                  value={reminderDaysBefore}
                  onChange={(e) => setReminderDaysBefore(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Overdue Reminders (Days After Due)
                </label>
                <input
                  type="text"
                  required
                  value={reminderDaysAfterText}
                  onChange={(e) => setReminderDaysAfterText(e.target.value)}
                  placeholder="3, 7"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                When a Tenant Pays More Than Owed
              </label>
              <select
                value={overpaymentPolicy}
                onChange={(e) =>
                  setOverpaymentPolicy(e.target.value as 'retain_advance_credit' | 'manual_refund')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="retain_advance_credit">
                  Keep as advance credit for next month&apos;s rent
                </option>
                <option value="manual_refund">
                  Hold for manual refund review
                </option>
              </select>
            </div>

            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={requireAdminDepositApproval}
                onChange={(e) => setRequireAdminDepositApproval(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                Require Admin sign-off before manager-submitted deposit deductions take effect
              </span>
            </label>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Unit Types & Data Privacy
            </h2>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">
                Available Unit Types
              </label>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto mb-3">
                {unitCategories.map((cat) => (
                  <div key={cat} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="text-slate-800">{cat}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCategory(cat)}
                      className="text-xs text-red-700 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="e.g. Maisonette or Warehouse"
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Type
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Record Retention (Months)
                </label>
                <input
                  type="number"
                  min={12}
                  max={240}
                  required
                  value={retentionMonths}
                  onChange={(e) => setRetentionMonths(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Privacy Contact Email
                </label>
                <input
                  type="email"
                  required
                  value={privacyContactEmail}
                  onChange={(e) => setPrivacyContactEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};
