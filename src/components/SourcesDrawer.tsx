import { X, RefreshCw, ExternalLink, Database } from 'lucide-react';
import type { DatasetMetadata } from '../types';

interface SourcesDrawerProps {
  open: boolean;
  onClose: () => void;
  metadata: DatasetMetadata | null;
}

export function SourcesDrawer({ open, onClose, metadata }: SourcesDrawerProps) {
  if (!open || !metadata) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="src-title" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="src-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={18} color="#1e293b" />
              Weekly Data Pipeline &amp; Sources
            </h2>
            <p className="modal-subtitle">
              Automated weekly refresh scheduled for <strong>{metadata.scheduleCron}</strong> via GitHub Actions →
              Cloudflare Pages.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 8,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: 12.5,
              color: '#334155',
              lineHeight: 1.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>
              <RefreshCw size={13} /> Coverage Snapshot
            </div>
            <div>{metadata.note}</div>
            <div style={{ marginTop: 8, display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12 }}>
              <span>
                <strong>Cities Tracked:</strong>{' '}
                <span className="tabular">{metadata.totalCitiesTracked}</span>
              </span>
              <span>
                <strong>Point / Area Feeds:</strong>{' '}
                <span className="tabular">{metadata.citiesWithPointFeeds}</span>
              </span>
              <span>
                <strong>Aggregate-Only (Non-Corroborated):</strong>{' '}
                <span className="tabular">{metadata.citiesAggregateOnly}</span>
              </span>
              <span>
                <strong>Next Sync:</strong>{' '}
                <span className="tabular">{metadata.nextScheduledSync.slice(0, 10)}</span>
              </span>
            </div>
          </div>

          <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Source Portal</th>
                  <th>Coverage</th>
                  <th>API Format</th>
                  <th>Location Precision</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {metadata.sources.map((src) => (
                  <tr key={src.id}>
                    <td style={{ fontWeight: 600, color: '#0f172a' }}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#0f172a', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        {src.name} <ExternalLink size={11} color="#64748b" />
                      </a>
                    </td>
                    <td>{src.coverage}</td>
                    <td>{src.apiType}</td>
                    <td>{src.granularity}</td>
                    <td>
                      <span
                        className={`badge ${src.status === 'active' ? 'badge-green' : 'badge-amber'}`}
                      >
                        {src.status === 'active' ? 'Point Feed' : 'Aggregate Only'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
