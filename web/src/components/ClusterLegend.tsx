import { X } from 'lucide-react';
import type { ClusterNode } from '../types/graph';

interface ClusterLegendProps {
  open: boolean;
  clusters: ClusterNode[];
  clusterVisibleCounts: Map<number, number>;
  activeClusterId: number | null;
  onSelectCluster: (cluster: ClusterNode | null) => void;
  onClose: () => void;
}

export function ClusterLegend({
  open,
  clusters,
  clusterVisibleCounts,
  activeClusterId,
  onSelectCluster,
  onClose,
}: ClusterLegendProps) {
  if (!open) return null;

  return (
    <aside className="floating-panel legend-panel" aria-label="Cluster Communities">
      <div className="panel-header">
        <h2>Communities ({clusters.length})</h2>
        <div className="panel-header-actions">
          {activeClusterId !== null && (
            <button type="button" className="text-btn" onClick={() => onSelectCluster(null)}>
              Show All
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Close communities" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="panel-body legend-list">
        {clusters.map((c) => {
          const isSelected = activeClusterId === c.id;
          const visible = clusterVisibleCounts.get(c.id) ?? 0;
          return (
            <button
              key={c.id}
              type="button"
              className={`legend-item ${isSelected ? 'is-active' : ''}`}
              aria-pressed={isSelected}
              onClick={() => onSelectCluster(isSelected ? null : c)}
            >
              <span className="cluster-dot" style={{ backgroundColor: c.color }} aria-hidden="true" />
              <span className="legend-name">{c.name}</span>
              <span className="legend-count">
                {visible === c.count ? c.count : `${visible}/${c.count}`}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
