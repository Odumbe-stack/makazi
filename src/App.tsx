import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  Bell,
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  DEFAULT_SYSTEM_SETTINGS,
  WorkspaceData,
  fetchPublicVacantListings,
  loadWorkspaceData,
  markNotificationRead,
  syncCurrentUser,
} from './services/rmsService';
import { Unit, UserProfile } from './types/rms';
import { formatShortDate } from './lib/currency';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicListingsView } from './components/PublicListingsView';
import { OverviewAndReports } from './components/OverviewAndReports';
import { PropertiesAndUnitsTab } from './components/PropertiesAndUnitsTab';
import { TenantsAndTenanciesTab } from './components/TenantsAndTenanciesTab';
import { FinanceAndDepositsTab } from './components/FinanceAndDepositsTab';
import { OperationsTab } from './components/OperationsTab';
import { SettingsTab } from './components/SettingsTab';
import { TenantPortal } from './components/TenantPortal';

export type AdminTab = 'overview' | 'properties' | 'tenancies' | 'finance' | 'operations' | 'settings';

const EMPTY_WORKSPACE: WorkspaceData = {
  users: [],
  properties: [],
  buildings: [],
  units: [],
  managerAssignments: [],
  tenants: [],
  tenancies: [],
  rentCharges: [],
  payments: [],
  allocations: [],
  deposits: [],
  depositTransactions: [],
  maintenanceRequests: [],
  enquiries: [],
  notifications: [],
  auditLogs: [],
  systemSettings: DEFAULT_SYSTEM_SETTINGS,
};

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [publicListings, setPublicListings] = useState<Unit[]>([]);
  const [publicLoading, setPublicLoading] = useState(true);

  const [workspace, setWorkspace] = useState<WorkspaceData>(EMPTY_WORKSPACE);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);

  const [viewMode, setViewMode] = useState<'public' | 'workspace'>('public');
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [adminPreviewRole, setAdminPreviewRole] = useState<'staff' | 'tenant'>('staff');
  const [authError, setAuthError] = useState<string | null>(null);
  const [showNotifInbox, setShowNotifInbox] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const refreshPublicListings = useCallback(async () => {
    setPublicLoading(true);
    try {
      const units = await fetchPublicVacantListings();
      setPublicListings(units);
    } catch (err) {
      console.error('Public listings load error:', err);
    } finally {
      setPublicLoading(false);
    }
  }, []);

  const refreshWorkspace = useCallback(
    async (activeProfile?: UserProfile | null) => {
      const target = activeProfile ?? profile;
      if (!target) return;
      setWorkspaceLoading(true);
      try {
        const data = await loadWorkspaceData(target);
        setWorkspace(data);
        const units = await fetchPublicVacantListings();
        setPublicListings(units);
      } finally {
        setWorkspaceLoading(false);
      }
    },
    [profile]
  );

  useEffect(() => {
    void refreshPublicListings();
  }, [refreshPublicListings]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const synced = await syncCurrentUser(user);
          setProfile(synced);
          setViewMode('workspace');
          const data = await loadWorkspaceData(synced);
          setWorkspace(data);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to sign in to your account.');
        }
      } else {
        setProfile(null);
        setWorkspace(EMPTY_WORKSPACE);
        setViewMode('public');
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setViewMode('public');
    setMobileMenuOpen(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600">Loading Makazi Rental Management...</div>
      </div>
    );
  }

  if (viewMode === 'public' || !firebaseUser || !profile) {
    return (
      <div>
        {authError && (
          <div className="bg-red-50 border-b border-red-200 text-red-800 text-xs px-6 py-2.5 text-center">
            {authError}
          </div>
        )}
        <PublicListingsView
          listings={publicListings}
          loading={publicLoading}
          isAuthenticated={Boolean(firebaseUser && profile)}
          userEmail={profile?.email}
          onSignIn={handleSignIn}
          onOpenWorkspace={() => setViewMode('workspace')}
        />
      </div>
    );
  }

  if (profile.status === 'suspended') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-8 text-center space-y-4">
          <h2 className="font-display text-xl font-bold text-slate-900">Account Suspended</h2>
          <p className="text-sm text-slate-600">
            Your account ({profile.email}) is currently paused. Please contact your system administrator to restore access.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const isStaff = profile.role === 'admin' || profile.role === 'manager';
  const showTenantPortal =
    profile.role === 'tenant' || (profile.role === 'admin' && adminPreviewRole === 'tenant');

  const pendingDepositCount = workspace.depositTransactions.filter(
    (tx) => tx.approvalStatus === 'pending_approval'
  ).length;
  const openMaintenanceCount = workspace.maintenanceRequests.filter(
    (m) => m.status !== 'resolved' && m.status !== 'closed'
  ).length;
  const newEnquiryCount = workspace.enquiries.filter((e) => e.status === 'new').length;
  const opsBadgeCount = openMaintenanceCount + newEnquiryCount;

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    {
      id: 'properties',
      label: 'Properties & Units',
      icon: <Building2 className="w-4 h-4 shrink-0" />,
      count: workspace.units.length || undefined,
    },
    {
      id: 'tenancies',
      label: 'Tenants & Leases',
      icon: <Users className="w-4 h-4 shrink-0" />,
      count: workspace.tenancies.filter((t) => t.status === 'active').length || undefined,
    },
    {
      id: 'finance',
      label: 'Rent & Deposits',
      icon: <CreditCard className="w-4 h-4 shrink-0" />,
      count: pendingDepositCount > 0 ? pendingDepositCount : undefined,
    },
    {
      id: 'operations',
      label: 'Maintenance & Inbox',
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
      count: opsBadgeCount > 0 ? opsBadgeCount : undefined,
    },
    ...(profile.role === 'admin'
      ? [{ id: 'settings' as AdminTab, label: 'Settings & Policies', icon: <Settings className="w-4 h-4 shrink-0" /> }]
      : []),
  ];

  const activeTitle = showTenantPortal
    ? 'Tenant Portal'
    : profile.role === 'maintenance'
    ? 'Maintenance Tasks'
    : navItems.find((n) => n.id === activeTab)?.label || 'Workspace';

  const unreadNotifs = workspace.notifications.filter((n) => n.status !== 'read');

  const handleSelectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      <div>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 block">
              Makazi
            </span>
            <span className="text-xs text-slate-500">
              {showTenantPortal ? 'Tenant Portal' : 'Property Operations'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="p-3 space-y-1" aria-label="Workspace navigation">
          {isStaff && !showTenantPortal && (
            <>
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left whitespace-nowrap ${
                    activeTab === item.id
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        activeTab === item.id ? 'text-teal-800 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              ))}
            </>
          )}

          {showTenantPortal && (
            <div className="px-3 py-2.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg">
              My Home, Rent & Maintenance
            </div>
          )}

          {profile.role === 'maintenance' && (
            <div className="px-3 py-2.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-lg">
              Assigned Repair Tasks
            </div>
          )}

          <div className="pt-3 mt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setViewMode('public');
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 rounded-lg transition-colors text-left whitespace-nowrap"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>Public Listings</span>
            </button>
          </div>
        </nav>
      </div>

      <div className="p-4 border-t border-slate-200 space-y-3">
        {profile.role === 'admin' && (
          <div className="space-y-1.5">
            <p className="text-xs text-slate-500">Switch View</p>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setAdminPreviewRole('staff')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  adminPreviewRole === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Staff
              </button>
              <button
                type="button"
                onClick={() => setAdminPreviewRole('tenant')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  adminPreviewRole === 'tenant' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Tenant
              </button>
            </div>
          </div>
        )}

        <div className="text-xs space-y-0.5">
          <p className="font-medium text-slate-900 truncate">{profile.fullName}</p>
          <p className="text-slate-500 truncate capitalize">
            {profile.role} · {profile.email}
          </p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 bg-white border-r border-slate-200 shrink-0 sticky top-0 h-screen overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 z-10 overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span className="hidden sm:inline">Workspace</span>
              <span className="hidden sm:inline mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{activeTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotifInbox((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Alerts ({unreadNotifs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => refreshWorkspace()}
              disabled={workspaceLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${workspaceLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>

          {showNotifInbox && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setShowNotifInbox(false)}
              />
              <div className="absolute right-4 sm:right-6 top-14 z-40 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Notifications ({workspace.notifications.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNotifInbox(false)}
                    className="text-xs text-slate-500 hover:text-slate-900"
                  >
                    Close
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {workspace.notifications.length === 0 ? (
                    <p className="p-6 text-xs text-slate-500 text-center">
                      No notifications yet. Rent reminders and payment alerts appear here.
                    </p>
                  ) : (
                    workspace.notifications.slice(0, 15).map((n) => (
                      <div key={n.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{n.title}</span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatShortDate(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-600 leading-relaxed">{n.message}</p>
                        {n.status !== 'read' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await markNotificationRead(n.id);
                              await refreshWorkspace();
                            }}
                            className="text-teal-700 font-medium hover:underline"
                          >
                            Mark as read
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <CheckCircle2 className="w-3 h-3" /> Read
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </header>

        <main className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto flex-1">
          {profile.role === 'manager' && profile.assignedPropertyIds.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto my-8 space-y-3">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Waiting for Property Assignment
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your account ({profile.email}) is set up as a Property Manager. For privacy and security, managers only see properties assigned to them. Please ask your administrator to assign a property to your account.
              </p>
            </div>
          ) : showTenantPortal ? (
            <TenantPortal
              profile={profile}
              data={workspace}
              onRefresh={() => refreshWorkspace()}
            />
          ) : profile.role === 'maintenance' ? (
            <OperationsTab
              profile={profile}
              data={workspace}
              onRefresh={() => refreshWorkspace()}
            />
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewAndReports
                  profile={profile}
                  data={workspace}
                  onRefresh={() => refreshWorkspace()}
                  onNavigate={handleSelectTab}
                />
              )}
              {activeTab === 'properties' && (
                <PropertiesAndUnitsTab
                  profile={profile}
                  data={workspace}
                  onRefresh={() => refreshWorkspace()}
                />
              )}
              {activeTab === 'tenancies' && (
                <TenantsAndTenanciesTab
                  profile={profile}
                  data={workspace}
                  onRefresh={() => refreshWorkspace()}
                />
              )}
              {activeTab === 'finance' && (
                <FinanceAndDepositsTab
                  profile={profile}
                  data={workspace}
                  onRefresh={() => refreshWorkspace()}
                />
              )}
              {activeTab === 'operations' && (
                <OperationsTab
                  profile={profile}
                  data={workspace}
                  onRefresh={() => refreshWorkspace()}
                />
              )}
              {activeTab === 'settings' && profile.role === 'admin' && (
                <SettingsTab
                  profile={profile}
                  settings={workspace.systemSettings}
                  onRefresh={() => refreshWorkspace()}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
