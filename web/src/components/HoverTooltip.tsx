import { Star } from 'lucide-react';
import { getAtlasUrl, getPosterUrl } from '../canvas/PosterCache';
import type { IndexedGraph } from '../types/graph';

interface HoverTooltipProps {
  graph: IndexedGraph;
  nodeIndex: number | null;
  screenX: number;
  screenY: number;
}

export function HoverTooltip({ graph, nodeIndex, screenX, screenY }: HoverTooltipProps) {
  if (nodeIndex === null) return null;
  const node = graph.bundle.nodes[nodeIndex];
  if (!node) return null;

  const atlasMeta = graph.bundle.meta.atlas;
  const posterUrl = getPosterUrl(node.p, 'w185');
  const genres = node.g
    .slice(0, 3)
    .map((id) => graph.bundle.dictionaries.genres[String(id)])
    .filter(Boolean);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const tipW = 248;
  const tipH = 92;
  const left = screenX + 18 + tipW > vw ? Math.max(12, screenX - tipW - 16) : screenX + 18;
  const top = screenY + 18 + tipH > vh ? Math.max(68, screenY - tipH - 12) : screenY + 14;

  // Instant local WebP sprite slice for zero-latency tooltip thumbnail
  const thumbW = 44;
  const thumbH = 66;
  const atlasStyle =
    node.at && atlasMeta
      ? {
          backgroundImage: `url(${getAtlasUrl(node.at[0])})`,
          backgroundSize: `${atlasMeta.cols * thumbW}px auto`,
          backgroundPosition: `${-node.at[1] * thumbW}px ${-node.at[2] * thumbH}px`,
        }
      : undefined;

  return (
    <div
      className="hover-tooltip"
      role="status"
      aria-live="off"
      style={{ transform: `translate3d(${left}px, ${top}px, 0)` }}
    >
      {atlasStyle ? (
        <div className="tooltip-thumb atlas-thumb" style={atlasStyle} aria-hidden="true" />
      ) : posterUrl ? (
        <img src={posterUrl} alt="" className="tooltip-thumb" />
      ) : null}
      <div className="tooltip-content">
        <div className="tooltip-title">{node.t}</div>
        <div className="tooltip-meta">
          {node.v > 0 && (
            <span className="tooltip-score">
              <Star size={11} fill="currentColor" aria-hidden="true" />
              {node.v.toFixed(1)}
            </span>
          )}
          {node.y0 > 0 && <span>{node.y0}</span>}
          {node.a === 2 && <span className="tooltip-tag">Anime</span>}
          {node.a === 1 && <span className="tooltip-tag">Animated</span>}
        </div>
        {genres.length > 0 && <div className="tooltip-genres">{genres.join(' · ')}</div>}
      </div>
    </div>
  );
}
