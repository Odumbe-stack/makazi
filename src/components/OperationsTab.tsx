import React, { useMemo, useState } from 'react';
import { Paperclip, Plus, Search, Upload, Wrench, X } from 'lucide-react';
import {
  WorkspaceData,
  createMaintenanceRequest,
  updateEnquiryResponse,
  updateMaintenanceStatus,
  updateUserRoleAndStatus,
  uploadAttachment,
} from '../services/rmsService';
import {
  Enquiry,
  EnquiryStatus,
  MaintenancePriority,
  MaintenanceRequest,
  MaintenanceStatus,
  UserProfile,
  UserRole,
} from '../types/rms';
import { formatShortDate, isSafeAssetUrl } from '../lib/currency';

interface OperationsTabProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

export const OperationsTab: React.FC<OperationsTabProps> = ({
  profile,
  data,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<'maintenance' | 'enquiries' | 'users' | 'audit'>('maintenance');
  const [searchQuery, setSearchQuery] = useState('');
  const [maintFilter, setMaintFilter] = useState<'all' | 'open' | 'done'>('all');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [showNewTicketModal, setShowNewTicketModal] = useState(false);

  // New maintenance request form
  const [mUnitId, setMUnitId] = useState('');
  const [mTitle, setMTitle] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mPriority, setMPriority] = useState<MaintenancePriority>('medium');
  const [mEvidenceUrl, setMEvidenceUrl] = useState('');

  const [editingMaint, setEditingMaint] = useState<MaintenanceRequest | null>(null);
  const [maintStatus, setMaintStatus] = useState<MaintenanceStatus>('assigned');
  const [maintAssignee, setMaintAssignee] = useState('');
  const [maintNotes, setMaintNotes] = useState('');
  const [maintEvidenceUrl, setMaintEvidenceUrl] = useState('');

  const [editingEnquiry, setEditingEnquiry] = useState<Enquiry | null>(null);
  const [enqStatus, setEnqStatus] = useState<EnquiryStatus>('contacted');
  const [enqNote, setEnqNote] = useState('');

  const filteredMaintenance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.maintenanceRequests.filter((req) => {
      const isDone = req.status === 'resolved' || req.status === 'closed';
      if (maintFilter === 'open' && isDone) return false;
      if (maintFilter === 'done' && !isDone) return false;
      if (q) {
        const hay = `${req.unitCode} ${req.propertyName} ${req.title} ${req.description} ${req.assignedToName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.maintenanceRequests, searchQuery, maintFilter]);

  const handleEvidenceUpload = async (file: File | undefined, onUrl: (url: string) => void) => {
    if (!file) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const res = await uploadAttachment(file);
      onUrl(res.url);
      setFeedback(`Uploaded ${file.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    const unit = data.units.find((u) => u.id === mUnitId);
    if (!unit) return;
    const tenancy = data.tenancies.find((t) => t.id === unit.activeTenancyId);
    setErrorMsg(null);
    try {
      await createMaintenanceRequest({
        actor: profile,
        propertyId: unit.propertyId,
        propertyName: unit.propertyName,
        unitId: unit.id,
        unitCode: unit.unitCode,
        tenancyId: tenancy?.id,
        linkedUserIds: tenancy?.linkedUserIds || [],
        title: mTitle,
        description: mDesc,
        priority: mPriority,
        evidenceUrl: mEvidenceUrl || undefined,
      });
      setMTitle('');
      setMDesc('');
      setMEvidenceUrl('');
      setShowNewTicketModal(false);
      setFeedback('Repair ticket submitted.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to log repair ticket.');
    }
  };

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMaint) return;
    setErrorMsg(null);
    try {
      await updateMaintenanceStatus({
        actor: profile,
        request: editingMaint,
        status: maintStatus,
        assignedToName: maintAssignee,
        resolutionNotes: maintNotes,
        evidenceUrl: maintEvidenceUrl || undefined,
      });
      setEditingMaint(null);
      setFeedback('Repair ticket updated.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update ticket.');
    }
  };

  const handleSaveEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEnquiry) return;
    setErrorMsg(null);
    try {
      await updateEnquiryResponse({
        actor: profile,
        enquiry: editingEnquiry,
        status: enqStatus,
        responseNote: enqNote,
      });
      setEditingEnquiry(null);
      setFeedback('Enquiry status saved.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update enquiry.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Maintenance & Inbox</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track unit repairs, respond to public viewing enquiries, and review user accounts and activity logs.
          </p>
        </div>

        {data.units.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setMUnitId(data.units[0]?.id || '');
              setShowNewTicketModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Repair Request
          </button>
        )}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setSubTab('maintenance')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'maintenance' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Repairs ({data.maintenanceRequests.length})
          </button>
          {profile.role !== 'maintenance' && (
            <button
              type="button"
              onClick={() => setSubTab('enquiries')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'enquiries' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Viewing Enquiries ({data.enquiries.length})
            </button>
          )}
          {profile.role === 'admin' && (
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Users & Roles ({data.users.length})
            </button>
          )}
          {profile.role !== 'maintenance' && (
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                subTab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Activity Log ({data.auditLogs.length})
            </button>
          )}
        </div>

        {subTab === 'maintenance' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search issue, unit, or technician..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-56"
              />
            </div>
            <select
              value={maintFilter}
              onChange={(e) => setMaintFilter(e.target.value as 'all' | 'open' | 'done')}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Tickets</option>
              <option value="open">Open & In Progress</option>
              <option value="done">Resolved & Closed</option>
            </select>
          </div>
        )}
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

      {/* TAB 1: MAINTENANCE */}
      {subTab === 'maintenance' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filteredMaintenance.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Wrench className="w-7 h-7 mx-auto text-slate-400" />
              <p className="text-sm font-medium text-slate-800">No repair tickets here</p>
              <p className="text-xs text-slate-500">
                Tenants can submit repair requests from their portal, or you can log one using the button above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Unit & Property</th>
                    <th className="py-3 px-4 font-medium">Repair Issue</th>
                    <th className="py-3 px-4 font-medium">Urgency</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Assigned To & Notes</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMaintenance.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <div className="font-mono text-xs font-semibold text-slate-900">{req.unitCode}</div>
                        <div className="text-xs text-slate-500">{req.propertyName}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{req.title}</div>
                        <div className="text-xs text-slate-600 line-clamp-1">{req.description}</div>
                        {req.evidenceUrl && isSafeAssetUrl(req.evidenceUrl) && (
                          <a
                            href={req.evidenceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline mt-0.5"
                          >
                            <Paperclip className="w-3 h-3" />
                            View Photo / PDF
                          </a>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs capitalize font-semibold ${
                          req.priority === 'urgent' || req.priority === 'high'
                            ? 'text-red-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {req.priority}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize font-semibold text-teal-700">
                        {req.status.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {req.assignedToName || 'Unassigned'}
                        {req.resolutionNotes ? ` · ${req.resolutionNotes}` : ''}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMaint(req);
                            setMaintStatus(req.status);
                            setMaintAssignee(req.assignedToName);
                            setMaintNotes(req.resolutionNotes);
                            setMaintEvidenceUrl(req.evidenceUrl || '');
                          }}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Update Progress
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ENQUIRIES */}
      {subTab === 'enquiries' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Public Viewing Enquiries
            </h2>
            <p className="text-xs text-slate-500">
              Messages submitted by prospective tenants browsing vacant units on the public site.
            </p>
          </div>
          {data.enquiries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No public enquiries received yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Prospective Tenant</th>
                    <th className="py-3 px-4 font-medium">Interested In</th>
                    <th className="py-3 px-4 font-medium">Message</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.enquiries.map((enq) => (
                    <tr key={enq.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900">{enq.visitorName}</div>
                        <div className="text-xs text-slate-500">{enq.visitorContact}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span className="font-mono font-semibold text-slate-900">{enq.unitCode}</span> · {enq.propertyName}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-md">{enq.message}</td>
                      <td className="py-3 px-4 text-xs capitalize font-semibold text-slate-700">
                        {enq.status}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEnquiry(enq);
                            setEnqStatus(enq.status);
                            setEnqNote(enq.responseNote);
                          }}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Update Follow-up
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: USERS & ROLES */}
      {subTab === 'users' && profile.role === 'admin' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              User Accounts & Permissions
            </h2>
            <p className="text-xs text-slate-500">
              Control who signs in as an Admin, Property Manager, Tenant, or Maintenance technician.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                  <th className="py-3 px-6 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Account Status</th>
                  <th className="py-3 px-6 font-medium">Assigned Properties</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.users.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50">
                    <td className="py-3 px-6">
                      <div className="font-medium text-slate-900">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          await updateUserRoleAndStatus({
                            actor: profile,
                            targetUser: u,
                            role: e.target.value as UserRole,
                            status: u.status,
                            assignedPropertyIds: u.assignedPropertyIds,
                          });
                          await onRefresh();
                        }}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white capitalize"
                      >
                        <option value="admin">Admin</option>
                        <option value="manager">Property Manager</option>
                        <option value="tenant">Tenant</option>
                        <option value="maintenance">Maintenance</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.status}
                        onChange={async (e) => {
                          await updateUserRoleAndStatus({
                            actor: profile,
                            targetUser: u,
                            role: u.role,
                            status: e.target.value as 'active' | 'suspended',
                            assignedPropertyIds: u.assignedPropertyIds,
                          });
                          await onRefresh();
                        }}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white capitalize"
                      >
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </td>
                    <td className="py-3 px-6 font-mono text-xs text-slate-600">
                      {u.assignedPropertyIds.length > 0 ? u.assignedPropertyIds.join(', ') : 'None'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ACTIVITY LOG */}
      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Audit & Activity History
            </h2>
            <p className="text-xs text-slate-500">
              Permanent record of key financial, lease, and account changes across the system.
            </p>
          </div>
          {data.auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No activity recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">When</th>
                    <th className="py-3 px-4 font-medium">Who</th>
                    <th className="py-3 px-4 font-medium">Action</th>
                    <th className="py-3 px-6 font-medium">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-mono text-xs text-slate-500">
                        {formatShortDate(log.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span className="font-medium text-slate-900">{log.actorName}</span> · {log.actorRole}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-teal-800">{log.action}</td>
                      <td className="py-3 px-6 text-xs text-slate-700">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Log New Repair Request */}
      {showNewTicketModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMaintenance}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Log Repair Request
              </h3>
              <button type="button" onClick={() => setShowNewTicketModal(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                <select
                  required
                  value={mUnitId}
                  onChange={(e) => setMUnitId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select unit...</option>
                  {data.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unitCode} · {u.propertyName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Urgency</label>
                <select
                  value={mPriority}
                  onChange={(e) => setMPriority(e.target.value as MaintenancePriority)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Summary</label>
              <input
                type="text"
                required
                value={mTitle}
                onChange={(e) => setMTitle(e.target.value)}
                placeholder="e.g. Bathroom sink leak"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Details</label>
              <textarea
                rows={3}
                required
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Describe where the issue is and what needs fixing..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading ? 'Uploading...' : mEvidenceUrl ? 'Photo / PDF Attached' : 'Attach Photo or PDF (Optional)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleEvidenceUpload(e.target.files?.[0], setMEvidenceUrl)}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowNewTicketModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Submit Ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Maintenance Update Modal */}
      {editingMaint && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMaintenance}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Update Repair Progress
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={maintStatus}
                onChange={(e) => setMaintStatus(e.target.value as MaintenanceStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="submitted">Submitted</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Technician / Plumber</label>
              <input
                type="text"
                value={maintAssignee}
                onChange={(e) => setMaintAssignee(e.target.value)}
                placeholder="Technician name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work Notes</label>
              <textarea
                rows={3}
                value={maintNotes}
                onChange={(e) => setMaintNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading
                    ? 'Uploading...'
                    : maintEvidenceUrl
                    ? 'Replace Completion Photo'
                    : 'Upload Completion Photo / PDF'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleEvidenceUpload(e.target.files?.[0], setMaintEvidenceUrl)}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingMaint(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Enquiry Response Modal */}
      {editingEnquiry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEnquiry}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Follow Up with {editingEnquiry.visitorName}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={enqStatus}
                onChange={(e) => setEnqStatus(e.target.value as EnquiryStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="new">New</option>
                <option value="contacted">Contacted</option>
                <option value="scheduled">Viewing Scheduled</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Note</label>
              <textarea
                rows={3}
                value={enqNote}
                onChange={(e) => setEnqNote(e.target.value)}
                placeholder="Viewing confirmed for Saturday at 10:00 AM..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingEnquiry(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Note
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
