import React, { useMemo, useState } from 'react';
import {
  Building2,
  FileText,
  History,
  Layers,
  Pencil,
  Plus,
  Search,
  Upload,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import {
  WorkspaceData,
  assignManagerToProperty,
  createBuilding,
  createProperty,
  createUnit,
  revokeManagerFromProperty,
  updateProperty,
  updateUnitListingAndRent,
  uploadAttachment,
} from '../services/rmsService';
import { DEFAULT_UNIT_CATEGORIES, Property, PropertyManagerAssignment, Unit, UnitCategory, UserProfile } from '../types/rms';
import { formatKES, formatShortDate, isSafeAssetUrl } from '../lib/currency';
import { ConfirmModal } from './ConfirmModal';

interface PropertiesAndUnitsTabProps {
  profile: UserProfile;
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

const UNIT_IMAGE_PRESETS = [
  { label: '1-Bedroom Interior', url: '/src/assets/images/unit_one_bedroom_1796702295365.jpg' },
  { label: '2-Bedroom Interior', url: '/src/assets/images/unit_two_bedroom_1796702296506.jpg' },
  { label: 'Bedsitter Studio', url: '/src/assets/images/unit_bedsitter_studio_1796702295130.jpg' },
  { label: 'Commercial Space', url: '/src/assets/images/unit_commercial_space_1796702295102.jpg' },
];

export const PropertiesAndUnitsTab: React.FC<PropertiesAndUnitsTabProps> = ({
  profile,
  data,
  onRefresh,
}) => {
  const categories =
    data.systemSettings.unitCategories.length > 0
      ? data.systemSettings.unitCategories
      : DEFAULT_UNIT_CATEGORIES;

  const [subTab, setSubTab] = useState<'units' | 'properties' | 'managers'>('units');
  const [searchQuery, setSearchQuery] = useState('');
  const [occupancyFilter, setOccupancyFilter] = useState<'all' | 'vacant' | 'occupied'>('all');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Modals
  const [showAddProperty, setShowAddProperty] = useState(false);
  const [showAddBuilding, setShowAddBuilding] = useState(false);
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<PropertyManagerAssignment | null>(null);

  // Property form
  const [propName, setPropName] = useState('');
  const [propCode, setPropCode] = useState('');
  const [propLocation, setPropLocation] = useState('');
  const [propAddress, setPropAddress] = useState('');
  const [propDesc, setPropDesc] = useState('');
  const [propDocUrl, setPropDocUrl] = useState('');

  // Property edit modal
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [editPropName, setEditPropName] = useState('');
  const [editPropLocation, setEditPropLocation] = useState('');
  const [editPropAddress, setEditPropAddress] = useState('');
  const [editPropDesc, setEditPropDesc] = useState('');
  const [editPropPhone, setEditPropPhone] = useState('');
  const [editPropEmail, setEditPropEmail] = useState('');
  const [editPropStatus, setEditPropStatus] = useState<'active' | 'inactive'>('active');
  const [editPropPublished, setEditPropPublished] = useState(true);
  const [editPropDocUrl, setEditPropDocUrl] = useState('');

  // Building form
  const [bldPropertyId, setBldPropertyId] = useState('');
  const [bldName, setBldName] = useState('');
  const [bldCode, setBldCode] = useState('');
  const [bldFloors, setBldFloors] = useState('3');

  // Unit form
  const [unitPropertyId, setUnitPropertyId] = useState('');
  const [unitBuildingId, setUnitBuildingId] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [unitTitle, setUnitTitle] = useState('');
  const [unitCategory, setUnitCategory] = useState<UnitCategory>(categories[2] || categories[0]);
  const [unitRent, setUnitRent] = useState('25000');
  const [unitImageUrl, setUnitImageUrl] = useState(UNIT_IMAGE_PRESETS[0].url);
  const [unitDesc, setUnitDesc] = useState('');
  const [unitPublished, setUnitPublished] = useState(true);

  // Manager Assignment form
  const [assignPropertyId, setAssignPropertyId] = useState('');
  const [assignUserId, setAssignUserId] = useState('');

  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editRentVal, setEditRentVal] = useState('');
  const [historyUnit, setHistoryUnit] = useState<Unit | null>(null);

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.units.filter((u) => {
      if (occupancyFilter !== 'all' && u.occupancyStatus !== occupancyFilter) return false;
      if (q) {
        const hay = `${u.unitCode} ${u.title} ${u.propertyName} ${u.buildingName || ''} ${u.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.units, searchQuery, occupancyFilter]);

  const handleFileUpload = async (
    file: File | undefined,
    fieldKey: string,
    onUrl: (url: string) => void
  ) => {
    if (!file) return;
    setUploadingField(fieldKey);
    setErrorMsg(null);
    try {
      const res = await uploadAttachment(file);
      onUrl(res.url);
      setFeedback(`Uploaded ${file.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleCreateProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    try {
      await createProperty({
        actor: profile,
        name: propName,
        propertyCode: propCode,
        location: propLocation,
        address: propAddress || propLocation,
        description: propDesc || 'Managed residential and commercial property.',
        contactPhone: '+254 700 000 000',
        contactEmail: profile.email,
        imageUrl: '/src/assets/images/hero_modern_apartments_1796702294022.jpg',
        documentUrl: propDocUrl || undefined,
        isPublished: true,
      });
      setPropName('');
      setPropCode('');
      setPropLocation('');
      setPropAddress('');
      setPropDesc('');
      setPropDocUrl('');
      setShowAddProperty(false);
      setFeedback('New property added. Now add rental units to it.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create property.');
    }
  };

  const handleSavePropertyEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProperty) return;
    setErrorMsg(null);
    try {
      await updateProperty({
        actor: profile,
        property: editingProperty,
        updates: {
          name: editPropName,
          location: editPropLocation,
          address: editPropAddress,
          description: editPropDesc,
          contactPhone: editPropPhone,
          contactEmail: editPropEmail,
          status: editPropStatus,
          isPublished: editPropPublished,
          documentUrl: editPropDocUrl,
        },
      });
      setEditingProperty(null);
      setFeedback('Property details saved.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update property.');
    }
  };

  const handleCreateBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bldPropertyId) return;
    setErrorMsg(null);
    try {
      await createBuilding({
        actor: profile,
        propertyId: bldPropertyId,
        name: bldName,
        buildingCode: bldCode,
        floors: Number(bldFloors) || 1,
      });
      setBldName('');
      setBldCode('');
      setShowAddBuilding(false);
      setFeedback('Building added to property.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add building.');
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prop = data.properties.find((p) => p.id === unitPropertyId);
    if (!prop) {
      setErrorMsg('Please select a property.');
      return;
    }
    const bld = data.buildings.find((b) => b.id === unitBuildingId);
    setErrorMsg(null);
    try {
      await createUnit({
        actor: profile,
        property: prop,
        building: bld,
        unitCode,
        title: unitTitle,
        category: unitCategory,
        defaultRent: Number(unitRent),
        depositPolicyMonths: data.systemSettings.depositMonths,
        description: unitDesc || `${unitCategory} rental unit in ${prop.name}.`,
        imageUrl: unitImageUrl,
        isPublished: unitPublished,
      });
      setUnitCode('');
      setUnitTitle('');
      setUnitDesc('');
      setShowAddUnit(false);
      setFeedback('Rental unit added successfully.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create unit.');
    }
  };

  const handleAssignManager = async (e: React.FormEvent) => {
    e.preventDefault();
    const prop = data.properties.find((p) => p.id === assignPropertyId);
    const mgr = data.users.find((u) => u.uid === assignUserId);
    if (!prop || !mgr) {
      setErrorMsg('Select both a property and a team member.');
      return;
    }
    setErrorMsg(null);
    try {
      await assignManagerToProperty({ actor: profile, manager: mgr, property: prop });
      setFeedback(`${mgr.fullName} now manages ${prop.name}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to assign manager.');
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    const mgrUser = data.users.find((u) => u.uid === revokeTarget.userId);
    if (!mgrUser) {
      setRevokeTarget(null);
      return;
    }
    try {
      await revokeManagerFromProperty({
        actor: profile,
        manager: mgrUser,
        assignment: revokeTarget,
      });
      setRevokeTarget(null);
      setFeedback(`Removed ${revokeTarget.managerName} from ${revokeTarget.propertyName}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove manager access.');
      setRevokeTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Properties & Units</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage your buildings, unit pricing, public listing visibility, and property managers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data.properties.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setBldPropertyId(data.properties[0]?.id || '');
                setShowAddBuilding(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Add Building
            </button>
          )}
          {profile.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowAddProperty(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Property
            </button>
          )}
          <button
            type="button"
            disabled={data.properties.length === 0}
            onClick={() => {
              setUnitPropertyId(data.properties[0]?.id || '');
              setShowAddUnit(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Rental Unit
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setSubTab('units')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'units' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Rental Units ({data.units.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('properties')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'properties' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Properties ({data.properties.length})
        </button>
        {profile.role === 'admin' && (
          <button
            type="button"
            onClick={() => setSubTab('managers')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'managers' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Manager Access
          </button>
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

      {/* TAB 1: UNITS */}
      {subTab === 'units' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                All Rental Units
              </h2>
              <p className="text-xs text-slate-500">
                Updating a unit&apos;s default rent applies to new leases only—active leases keep their agreed rent.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search unit or property..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52"
                />
              </div>
              <select
                value={occupancyFilter}
                onChange={(e) => setOccupancyFilter(e.target.value as 'all' | 'vacant' | 'occupied')}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="vacant">Vacant Only</option>
                <option value="occupied">Occupied Only</option>
              </select>
            </div>
          </div>

          {data.units.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Building2 className="w-8 h-8 mx-auto text-slate-400" />
              <p className="text-sm font-medium text-slate-800">No rental units yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {data.properties.length === 0
                  ? 'Start by adding your first property, then add apartments, bedsitters, or commercial units inside it.'
                  : 'Click "Add Rental Unit" above to list your first space.'}
              </p>
              {data.properties.length === 0 && profile.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => setShowAddProperty(true)}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Add Your First Property
                </button>
              )}
            </div>
          ) : filteredUnits.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No units match your search filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                    <th className="py-3 px-6 font-medium">Unit</th>
                    <th className="py-3 px-4 font-medium">Property & Building</th>
                    <th className="py-3 px-4 font-medium">Type</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Public Website</th>
                    <th className="py-3 px-4 font-medium text-right">Monthly Rent</th>
                    <th className="py-3 px-6 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUnits.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6">
                        <div className="font-mono font-semibold text-slate-900">{u.unitCode}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]">{u.title}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{u.propertyName}</div>
                        {u.buildingName && <div className="text-xs text-slate-500">{u.buildingName}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{u.category}</td>
                      <td
                        className={`py-3 px-4 text-xs capitalize font-semibold ${
                          u.occupancyStatus === 'vacant' ? 'text-emerald-700' : 'text-slate-700'
                        }`}
                      >
                        {u.occupancyStatus}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateUnitListingAndRent({
                              actor: profile,
                              unit: u,
                              defaultRent: u.defaultRent,
                              isPublished: !u.isPublished,
                            });
                            await onRefresh();
                          }}
                          className={`text-xs font-medium underline underline-offset-2 ${
                            u.isPublished ? 'text-teal-700' : 'text-slate-500'
                          }`}
                        >
                          {u.isPublished ? 'Visible publicly' : 'Hidden'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {editingUnitId === u.id ? (
                          <input
                            type="number"
                            value={editRentVal}
                            onChange={(e) => setEditRentVal(e.target.value)}
                            className="w-28 px-2 py-1 text-xs border border-slate-300 rounded text-right"
                          />
                        ) : (
                          formatKES(u.defaultRent)
                        )}
                      </td>
                      <td className="py-3 px-6 text-right">
                        {editingUnitId === u.id ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await updateUnitListingAndRent({
                                  actor: profile,
                                  unit: u,
                                  defaultRent: Number(editRentVal) || u.defaultRent,
                                  isPublished: u.isPublished,
                                });
                                setEditingUnitId(null);
                                await onRefresh();
                              }}
                              className="text-xs font-medium text-teal-700 hover:underline"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingUnitId(null)}
                              className="text-xs text-slate-500 hover:underline"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUnitId(u.id);
                                setEditRentVal(String(u.defaultRent));
                              }}
                              className="text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                            >
                              Change Rent
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryUnit(u)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                            >
                              <History className="w-3.5 h-3.5" />
                              Past Leases
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PROPERTIES */}
      {subTab === 'properties' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Properties & Supporting Documents
            </h2>
            <p className="text-xs text-slate-500">
              Each property groups one or more buildings and rental units.
            </p>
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
                    <th className="py-3 px-4 font-medium">Location & Contact</th>
                    <th className="py-3 px-4 font-medium">Buildings / Units</th>
                    <th className="py-3 px-4 font-medium">Visibility</th>
                    <th className="py-3 px-4 font-medium">Document</th>
                    <th className="py-3 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.properties.map((prop) => {
                    const bldCount = data.buildings.filter((b) => b.propertyId === prop.id).length;
                    const unitCount = data.units.filter((u) => u.propertyId === prop.id).length;
                    return (
                      <tr key={prop.id} className="hover:bg-slate-50">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{prop.name}</div>
                          <div className="font-mono text-xs text-slate-500">{prop.propertyCode}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <div className="font-medium text-slate-800">{prop.location}</div>
                          <div>{prop.contactPhone} · {prop.contactEmail}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 font-mono tabular-nums">
                          {bldCount} bld · {unitCount} units
                        </td>
                        <td className="py-3 px-4 text-xs capitalize text-slate-700">
                          {prop.status} · {prop.isPublished ? 'Published' : 'Hidden'}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {prop.documentUrl && isSafeAssetUrl(prop.documentUrl) ? (
                            <a
                              href={prop.documentUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              View File
                            </a>
                          ) : (
                            <span className="text-slate-400">None attached</span>
                          )}
                        </td>
                        <td className="py-3 px-6 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProperty(prop);
                              setEditPropName(prop.name);
                              setEditPropLocation(prop.location);
                              setEditPropAddress(prop.address);
                              setEditPropDesc(prop.description);
                              setEditPropPhone(prop.contactPhone);
                              setEditPropEmail(prop.contactEmail);
                              setEditPropStatus(prop.status);
                              setEditPropPublished(prop.isPublished);
                              setEditPropDocUrl(prop.documentUrl || '');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit Details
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
      )}

      {/* TAB 3: MANAGER ACCESS */}
      {subTab === 'managers' && profile.role === 'admin' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Assign Property Managers
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Property managers can only view and manage properties explicitly assigned to them here.
            </p>
          </div>

          <form onSubmit={handleAssignManager} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">Property</label>
              <select
                required
                value={assignPropertyId}
                onChange={(e) => setAssignPropertyId(e.target.value)}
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
            <div className="min-w-[220px] flex-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">Team Member</label>
              <select
                required
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select user account...</option>
                {data.users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName} ({u.email}) — {u.role}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Grant Access
            </button>
          </form>

          {data.managerAssignments.length > 0 && (
            <div className="overflow-x-auto border-t border-slate-200 pt-4">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 px-3 font-medium">Manager</th>
                    <th className="py-2 px-3 font-medium">Property</th>
                    <th className="py-2 px-3 font-medium">Assigned On</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.managerAssignments.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{a.managerName}</div>
                        <div className="text-xs text-slate-500">{a.managerEmail}</div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">{a.propertyName}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500 font-mono">
                        {formatShortDate(a.assignedAt)}
                      </td>
                      <td className="py-2.5 px-3 text-xs capitalize font-medium text-slate-700">
                        {a.status}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {a.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(a)}
                            className="inline-flex items-center gap-1 text-xs text-red-700 hover:underline"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                            Remove Access
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Add Property */}
      {showAddProperty && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProperty}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Add New Property</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create a residential or commercial property to group your rental units.
                </p>
              </div>
              <button type="button" onClick={() => setShowAddProperty(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Property Name</label>
                <input
                  type="text"
                  required
                  value={propName}
                  onChange={(e) => setPropName(e.target.value)}
                  placeholder="e.g. Lavington Green"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Short Code</label>
                <input
                  type="text"
                  required
                  value={propCode}
                  onChange={(e) => setPropCode(e.target.value)}
                  placeholder="e.g. LVG-03"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Neighborhood / City</label>
                <input
                  type="text"
                  required
                  value={propLocation}
                  onChange={(e) => setPropLocation(e.target.value)}
                  placeholder="e.g. Lavington, Nairobi"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Street Address</label>
                <input
                  type="text"
                  value={propAddress}
                  onChange={(e) => setPropAddress(e.target.value)}
                  placeholder="James Gichuru Rd"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <input
                type="text"
                value={propDesc}
                onChange={(e) => setPropDesc(e.target.value)}
                placeholder="Borehole water, 24/7 security, ample parking..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingField === 'propDoc'
                    ? 'Uploading...'
                    : propDocUrl
                    ? 'Document attached'
                    : 'Attach Supporting Document (Optional PDF/Image)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleFileUpload(e.target.files?.[0], 'propDoc', setPropDocUrl)}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAddProperty(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Property
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Building */}
      {showAddBuilding && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateBuilding}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Add Building / Block</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Optional grouping for properties with multiple blocks or wings.
                </p>
              </div>
              <button type="button" onClick={() => setShowAddBuilding(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Property</label>
              <select
                required
                value={bldPropertyId}
                onChange={(e) => setBldPropertyId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Choose property...</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Building Name</label>
                <input
                  type="text"
                  required
                  value={bldName}
                  onChange={(e) => setBldName(e.target.value)}
                  placeholder="e.g. Block B"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Floors</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={bldFloors}
                  onChange={(e) => setBldFloors(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Building Code</label>
              <input
                type="text"
                required
                value={bldCode}
                onChange={(e) => setBldCode(e.target.value)}
                placeholder="BLK-B"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAddBuilding(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Add Building
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Unit */}
      {showAddUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateUnit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">Add Rental Unit</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter the unit number, category, and default monthly rent.
                </p>
              </div>
              <button type="button" onClick={() => setShowAddUnit(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Property</label>
                <select
                  required
                  value={unitPropertyId}
                  onChange={(e) => setUnitPropertyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select property...</option>
                  {data.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.propertyCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Building (Optional)</label>
                <select
                  value={unitBuildingId}
                  onChange={(e) => setUnitBuildingId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">None</option>
                  {data.buildings
                    .filter((b) => b.propertyId === unitPropertyId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit Number / Code</label>
                <input
                  type="text"
                  required
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                  placeholder="e.g. C-302"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit Type</label>
                <select
                  value={unitCategory}
                  onChange={(e) => setUnitCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Listing Title</label>
                <input
                  type="text"
                  required
                  value={unitTitle}
                  onChange={(e) => setUnitTitle(e.target.value)}
                  placeholder="e.g. Sunny Corner 1BR"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Monthly Rent (KES)</label>
                <input
                  type="number"
                  required
                  min={500}
                  value={unitRent}
                  onChange={(e) => setUnitRent(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unit Photo</label>
                <select
                  value={UNIT_IMAGE_PRESETS.some((p) => p.url === unitImageUrl) ? unitImageUrl : ''}
                  onChange={(e) => setUnitImageUrl(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {UNIT_IMAGE_PRESETS.map((p) => (
                    <option key={p.url} value={p.url}>
                      {p.label}
                    </option>
                  ))}
                  {!UNIT_IMAGE_PRESETS.some((p) => p.url === unitImageUrl) && (
                    <option value={unitImageUrl}>Custom Uploaded Photo</option>
                  )}
                </select>
              </div>
              <div className="flex flex-col justify-end gap-2 pb-1">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingField === 'unitPhoto' ? 'Uploading...' : 'Upload Custom Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleFileUpload(e.target.files?.[0], 'unitPhoto', setUnitImageUrl)}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unitPublished}
                    onChange={(e) => setUnitPublished(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Show on Public Listings when vacant
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description (Optional)</label>
              <input
                type="text"
                value={unitDesc}
                onChange={(e) => setUnitDesc(e.target.value)}
                placeholder="Balcony, fitted kitchen, prepaid meter..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAddUnit(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Save Unit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Property Edit Modal */}
      {editingProperty && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePropertyEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Edit {editingProperty.name} ({editingProperty.propertyCode})
              </h3>
              <button type="button" onClick={() => setEditingProperty(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Property Name</label>
                <input
                  type="text"
                  required
                  value={editPropName}
                  onChange={(e) => setEditPropName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Location</label>
                <input
                  type="text"
                  required
                  value={editPropLocation}
                  onChange={(e) => setEditPropLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={editPropPhone}
                  onChange={(e) => setEditPropPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
                <input
                  type="email"
                  value={editPropEmail}
                  onChange={(e) => setEditPropEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={editPropStatus}
                  onChange={(e) => setEditPropStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editPropPublished}
                    onChange={(e) => setEditPropPublished(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Show on public website
                </label>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
              <input
                type="text"
                value={editPropAddress}
                onChange={(e) => setEditPropAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={editPropDesc}
                onChange={(e) => setEditPropDesc(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-teal-700 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingField === 'editPropDoc'
                    ? 'Uploading document...'
                    : editPropDocUrl
                    ? 'Replace Supporting Document'
                    : 'Upload Supporting Document (PDF/Img)'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleFileUpload(e.target.files?.[0], 'editPropDoc', setEditPropDocUrl)}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingProperty(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600"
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

      {/* Unit Lease History Modal */}
      {historyUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Lease History · Unit {historyUnit.unitCode}
                </h3>
                <p className="text-xs text-slate-500">
                  {historyUnit.propertyName} · Currently {historyUnit.occupancyStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryUnit(null)}
                aria-label="Close history"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6">
              {data.tenancies.filter((t) => t.unitId === historyUnit.id).length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-4">
                  No current or past leases recorded for this unit yet.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-600">
                      <th className="py-2 pr-4 font-medium">Tenants</th>
                      <th className="py-2 pr-4 font-medium">Dates</th>
                      <th className="py-2 pr-4 font-medium text-right">Agreed Rent</th>
                      <th className="py-2 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.tenancies
                      .filter((t) => t.unitId === historyUnit.id)
                      .map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 pr-4 text-xs font-medium text-slate-900">
                            {t.tenantNames.join(', ')}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                            {t.startDate} → {t.endDate || 'Ongoing'}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-right tabular-nums">
                            {formatKES(t.agreedRent)}
                          </td>
                          <td className="py-2.5 text-xs capitalize text-right font-medium text-slate-700">
                            {t.status}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title="Remove Manager Access?"
        description={
          revokeTarget
            ? `${revokeTarget.managerName} will no longer be able to view or manage ${revokeTarget.propertyName}. Historical audit logs will stay intact.`
            : ''
        }
        confirmLabel="Remove Access"
        tone="danger"
        onConfirm={handleConfirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
