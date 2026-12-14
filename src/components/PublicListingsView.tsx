import React, { useMemo, useState } from 'react';
import { Building2, CheckCircle2, MapPin, Search, X } from 'lucide-react';
import { Unit, UnitCategory } from '../types/rms';
import { formatKES, isSafeAssetUrl } from '../lib/currency';
import { submitPublicEnquiry } from '../services/rmsService';

interface PublicListingsViewProps {
  listings: Unit[];
  loading: boolean;
  isAuthenticated: boolean;
  userEmail?: string;
  onSignIn: () => void;
  onOpenWorkspace: () => void;
}

const CATEGORIES: Array<'All' | UnitCategory> = [
  'All',
  'Single Room',
  'Bedsitter',
  '1 Bedroom',
  '2 Bedroom',
  '3 Bedroom',
  'Commercial',
];

export const PublicListingsView: React.FC<PublicListingsViewProps> = ({
  listings,
  loading,
  isAuthenticated,
  userEmail,
  onSignIn,
  onOpenWorkspace,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | UnitCategory>('All');
  const [maxRent, setMaxRent] = useState<string>('');
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);

  const [visitorName, setVisitorName] = useState('');
  const [visitorContact, setVisitorContact] = useState('');
  const [enquiryMessage, setEnquiryMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [enquirySuccess, setEnquirySuccess] = useState<string | null>(null);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const maxNum = maxRent ? Number(maxRent) : Infinity;
    return listings.filter((u) => {
      if (!u.isPublished || u.occupancyStatus !== 'vacant') return false;
      if (selectedCategory !== 'All' && u.category !== selectedCategory) return false;
      if (Number.isFinite(maxNum) && maxNum > 0 && u.defaultRent > maxNum) return false;
      if (q) {
        const hay = `${u.title} ${u.propertyName} ${u.propertyLocation} ${u.unitCode} ${u.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [listings, searchQuery, selectedCategory, maxRent]);

  const handleOpenEnquiry = (unit: Unit) => {
    setSelectedUnit(unit);
    setEnquirySuccess(null);
    setEnquiryError(null);
    setEnquiryMessage(`Hello, I would like to schedule a viewing for ${unit.unitCode} at ${unit.propertyName}.`);
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit) return;
    if (visitorName.trim().length < 2 || visitorContact.trim().length < 3 || enquiryMessage.trim().length < 5) {
      setEnquiryError('Please provide your name, phone or email contact, and a short message.');
      return;
    }
    setSubmitting(true);
    setEnquiryError(null);
    try {
      const id = await submitPublicEnquiry({
        unit: selectedUnit,
        visitorName,
        visitorContact,
        message: enquiryMessage,
      });
      setEnquirySuccess(`Enquiry ${id} submitted. A property manager will contact you shortly.`);
      setVisitorName('');
      setVisitorContact('');
      setEnquiryMessage('');
    } catch (err) {
      setEnquiryError(err instanceof Error ? err.message : 'Unable to submit enquiry right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Makazi
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#listings" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Listings
            </a>
            <a href="#policies" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Tenancy Terms
            </a>
            <a href="#payments" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              M-Pesa Billing
            </a>
            <a href="#contact" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Contact
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Portal Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero Split Section */}
      <section id="top" className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-sm font-medium text-teal-700 mb-3">
              Residential & Commercial Lettings · Nairobi, Kenya
            </p>
            <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] text-balance mb-5">
              Transparent rental management across every building and unit.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
              Browse verified vacant apartments, bedsitters, and commercial spaces. Every tenancy operates with clear monthly KES billing, verified M-Pesa or bank receipts, and dedicated refundable deposit accounting.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href="#listings"
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Browse Vacant Units
              </a>
              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  Continue as {userEmail}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  Tenant & Staff Sign In
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[380px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src="/src/assets/images/hero_modern_apartments_1796702294022.jpg"
                alt="Contemporary limestone residential apartment complex with landscaped courtyard"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-width summary strip below hero */}
        <div className="border-t border-slate-200 bg-slate-50">
          <div className="max-w-7xl mx-auto px-6 py-5 grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-slate-500 mb-1">Published Vacant Units</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums">{listings.length} Available</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Standard Due Date</p>
              <p className="text-lg font-semibold text-slate-900">1st of Each Month</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Security Deposit Policy</p>
              <p className="text-lg font-semibold text-slate-900">1 Month Agreed Rent</p>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Payment Channels</p>
              <p className="text-lg font-semibold text-slate-900">M-Pesa STK, Bank & Cash</p>
            </div>
          </div>
        </div>
      </section>

      {/* Vacant Listings Search & Grid */}
      <section id="listings" className="max-w-7xl mx-auto w-full px-6 py-14 flex-1">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Available Rental Units</h2>
            <p className="text-sm text-slate-600 mt-1">
              Only published, currently vacant units are displayed for public enquiry.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search property, area, or unit..."
                className="pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 w-64"
              />
            </div>
            <input
              type="number"
              value={maxRent}
              onChange={(e) => setMaxRent(e.target.value)}
              placeholder="Max rent (KES)"
              min={0}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 w-36 tabular-nums"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit mb-8">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse">
                <div className="h-52 bg-slate-200" />
                <div className="p-5 space-y-3">
                  <div className="h-4 bg-slate-200 rounded w-1/2" />
                  <div className="h-5 bg-slate-200 rounded w-3/4" />
                  <div className="h-4 bg-slate-200 rounded w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredListings.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <Building2 className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-900 mb-1">No matching vacant units</h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
              {listings.length === 0
                ? 'No units are currently published as vacant. Property staff can sign in to publish listings or initialize the sample portfolio.'
                : 'Try clearing your category or maximum rent filters to view other available spaces.'}
            </p>
            {(searchQuery || selectedCategory !== 'All' || maxRent) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setMaxRent('');
                }}
                className="px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredListings.map((unit) => (
              <article
                key={unit.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                    {isSafeAssetUrl(unit.imageUrl) ? (
                      <img
                        src={unit.imageUrl}
                        alt={`${unit.title} — ${unit.propertyName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400 p-6">
                        <Building2 className="w-8 h-8 mb-2" />
                        <span className="text-xs font-medium">{unit.unitCode}</span>
                      </div>
                    )}
                  </div>
                  <div className="p-5">
                    <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                      <span>{unit.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{unit.unitCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-700 font-medium">Available</span>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 mb-1.5">
                      {unit.title}
                    </h3>
                    <p className="text-xs text-slate-600 flex items-center gap-1.5 mb-3">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {unit.propertyName} · {unit.propertyLocation}
                      </span>
                    </p>
                    <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                      {unit.description}
                    </p>
                  </div>
                </div>

                <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">Monthly Rent</p>
                    <p className="text-base font-bold text-slate-900 tabular-nums">
                      {formatKES(unit.defaultRent)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenEnquiry(unit)}
                    className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Enquire Now
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Operating Policies Section */}
      <section id="policies" className="bg-white border-t border-slate-200 py-14">
        <div className="max-w-7xl mx-auto px-6">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl font-bold text-slate-900 mb-2">
              Standard Tenancy & Billing Principles
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Clear rules protect both property owners and residents across single and shared units.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="pt-4 border-t border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 mb-2">
                01. Shared Unit Rent
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Roommates sharing a unit share one combined monthly rent balance. Any payment made by a co-tenant lowers the shared balance right away.
              </p>
            </div>
            <div id="payments" className="pt-4 border-t border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 mb-2">
                02. M-Pesa &amp; Instant Receipts
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                M-Pesa payments are credited automatically as soon as your PIN is confirmed, while cash and bank deposits receive traceable digital receipts.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 mb-2">
                03. Separate Refundable Deposits
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Security deposits equal one month of agreed rent and are tracked in a separate account from monthly rent, refunded at move-out after any approved deductions.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer id="contact" className="bg-slate-900 text-slate-300 py-10 mt-auto">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-display text-base font-bold text-white mb-1">Makazi Rental Management</p>
            <p className="text-xs text-slate-400">
              Data handling aligns with Kenya&apos;s Data Protection Act, 2019 · Lettings Desk: lettings@makazi.co.ke
            </p>
          </div>
          <p className="text-xs text-slate-400">
            © {new Date().getFullYear()} Makazi Property Operations. All rights reserved.
          </p>
        </div>
      </footer>

      {/* Public Listing Enquiry Modal */}
      {selectedUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-lg">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Enquire About {selectedUnit.unitCode}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedUnit.propertyName} · {formatKES(selectedUnit.defaultRent)} / month
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUnit(null)}
                aria-label="Close modal"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6">
              {enquirySuccess ? (
                <div className="py-4 text-center">
                  <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
                  <h4 className="text-base font-semibold text-slate-900 mb-1">Enquiry Received</h4>
                  <p className="text-sm text-slate-600 mb-6">{enquirySuccess}</p>
                  <button
                    type="button"
                    onClick={() => setSelectedUnit(null)}
                    className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitEnquiry} className="space-y-4">
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    Standard security deposit: {formatKES(selectedUnit.defaultRent * selectedUnit.depositPolicyMonths)} ({selectedUnit.depositPolicyMonths} month agreed rent).
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Your Full Name</label>
                    <input
                      type="text"
                      required
                      value={visitorName}
                      onChange={(e) => setVisitorName(e.target.value)}
                      placeholder="e.g. Grace Wambui"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number or Email</label>
                    <input
                      type="text"
                      required
                      value={visitorContact}
                      onChange={(e) => setVisitorContact(e.target.value)}
                      placeholder="+254 712 345 678 or email@domain.com"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Message & Preferred Viewing Time</label>
                    <textarea
                      required
                      rows={3}
                      value={enquiryMessage}
                      onChange={(e) => setEnquiryMessage(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  {enquiryError && <p className="text-xs text-red-600">{enquiryError}</p>}
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedUnit(null)}
                      className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                    >
                      {submitting ? 'Sending...' : 'Submit Enquiry'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
