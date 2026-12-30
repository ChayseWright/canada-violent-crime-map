import { X, AlertTriangle, MapPin } from 'lucide-react';
import type { CityRecord, UncorroboratedEntry, UncorroboratedReason } from '../types';
import { UNCORROBORATED_REASON_LABELS } from '../types';

interface NonCorroboratedDrawerProps {
  open: boolean;
  onClose: () => void;
  entries: UncorroboratedEntry[];
  cityById: Map<string, CityRecord>;
  totalUncorroborated: number;
  totalCorroborated: number;
  onJumpToCity: (cityId: string) => void;
}

export function NonCorroboratedDrawer({
  open,
  onClose,
  entries,
  cityById,
  totalUncorroborated,
  totalCorroborated,
  onJumpToCity,
}: NonCorroboratedDrawerProps) {
  if (!open) return null;

  const byReason = new Map<UncorroboratedReason, number>();
  const byCity = new Map<
    string,
    { city: CityRecord; count: number; reasons: Set<UncorroboratedReason> }
  >();

  for (const e of entries) {
    byReason.set(e.reason, (byReason.get(e.reason) || 0) + e.count);
    const city = cityById.get(e.cityId);
    if (!city) continue;
    const existing = byCity.get(e.cityId);
    if (existing) {
      existing.count += e.count;
      existing.reasons.add(e.reason);
    } else {
      byCity.set(e.cityId, { city, count: e.count, reasons: new Set([e.reason]) });
    }
  }

  const sortedCities = Array.from(byCity.values()).sort((a, b) => b.count - a.count);
  const grandTotal = totalCorroborated + totalUncorroborated;
  const pct = grandTotal > 0 ? ((totalUncorroborated / grandTotal) * 100).toFixed(1) : '0.0';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="nc-title" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="nc-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={18} color="#b45309" />
              Non-Address-Corroborated Violent Crimes
            </h2>
            <p className="modal-subtitle">
              Explicit tally of <strong className="tabular">{totalUncorroborated.toLocaleString()}</strong> reported
              violent crimes ({pct}% of filtered total) without an address, intersection, or point coordinate.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              Breakdown by Cause
            </h3>
            <div className="reason-grid">
              {(Object.keys(UNCORROBORATED_REASON_LABELS) as UncorroboratedReason[]).map((reason) => {
                const count = byReason.get(reason) || 0;
                return (
                  <div key={reason} className="reason-card">
                    <div className="reason-card-label">{UNCORROBORATED_REASON_LABELS[reason]}</div>
                    <div className="reason-card-val tabular">{count.toLocaleString()}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              Cities With Non-Corroborated Counts (
              {sortedCities.length > 120
                ? `showing top 120 of ${sortedCities.length.toLocaleString()}`
                : `${sortedCities.length.toLocaleString()} shown`}
              )
            </h3>
            <div style={{ maxHeight: 340, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>City</th>
                    <th>Prov.</th>
                    <th>Smallest Area</th>
                    <th>Primary Reason</th>
                    <th style={{ textAlign: 'right' }}>Non-Corroborated</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sortedCities.slice(0, 120).map(({ city, count, reasons }) => (
                    <tr key={city.id}>
                      <td style={{ fontWeight: 600, color: '#0f172a' }}>{city.name}</td>
                      <td>{city.province}</td>
                      <td>{city.smallestAreaLabel}</td>
                      <td>
                        {Array.from(reasons)
                          .slice(0, 1)
                          .map((r) => (
                            <span key={r} className="badge badge-amber">
                              {r === 'privacy_redacted_sexual_offence'
                                ? 'Privacy Redacted'
                                : r === 'rcmp_detachment_summary'
                                  ? 'RCMP Aggregate'
                                  : r === 'municipal_aggregate_only'
                                    ? 'Area Total Only'
                                    : 'StatsCan Summary'}
                            </span>
                          ))}
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 600, color: '#b45309' }}>
                        {count.toLocaleString()}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            onJumpToCity(city.id);
                            onClose();
                          }}
                        >
                          <MapPin size={12} /> Locate
                        </button>
                      </td>
                    </tr>
                  ))}
                  {sortedCities.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>
                        No non-address-corroborated crimes match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
