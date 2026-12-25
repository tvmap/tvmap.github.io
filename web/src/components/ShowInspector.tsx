import { ExternalLink, Sparkles, Star, Tv, X } from 'lucide-react';
import { getAtlasUrl, getPosterUrl } from '../canvas/PosterCache';
import type { DetailsMap, IndexedGraph } from '../types/graph';

interface ShowInspectorProps {
  graph: IndexedGraph;
  details: DetailsMap;
  selectedIndex: number | null;
  visibilityMask: Uint8Array;
  onClose: () => void;
  onSelectNeighbor: (nodeIndex: number) => void;
}

function formatYears(y0: number, y1: number, inProduction?: boolean): string {
  if (!y0) return 'Unknown';
  if (inProduction) return `${y0}-Present`;
  if (y1 && y1 !== y0) return `${y0}-${y1}`;
  return String(y0);
}

export function ShowInspector({
  graph,
  details,
  selectedIndex,
  visibilityMask,
  onClose,
  onSelectNeighbor,
}: ShowInspectorProps) {
  if (selectedIndex === null) return null;

  const node = graph.bundle.nodes[selectedIndex];
  if (!node) return null;

  const cluster = graph.clusterById.get(node.c);
  const detail = details[String(node.id)];
  const atlasMeta = graph.bundle.meta.atlas;
  const posterUrl = getPosterUrl(node.p, 'w342');
  const neighbors = graph.adjacency[selectedIndex] || [];

  const genreNames = node.g
    .map((gid) => graph.bundle.dictionaries.genres[String(gid)])
    .filter(Boolean);
  const networkNames = node.n
    .map((nid) => graph.bundle.dictionaries.networks[String(nid)])
    .filter(Boolean);

  const animBadge = node.a === 2 ? 'Anime' : node.a === 1 ? 'Animated' : null;

  // Instant local WebP sprite background while high-res w342 poster loads smoothly on top
  const posterW = 82;
  const posterH = 123;
  const atlasBgStyle =
    node.at && atlasMeta
      ? {
          backgroundImage: `url(${getAtlasUrl(node.at[0])})`,
          backgroundSize: `${atlasMeta.cols * posterW}px auto`,
          backgroundPosition: `${-node.at[1] * posterW}px ${-node.at[2] * posterH}px`,
        }
      : undefined;

  return (
    <aside className="inspector-drawer" aria-label={`Details for ${node.t}`}>
      <div className="inspector-header">
        <div className="inspector-poster-wrap">
          {posterUrl || atlasBgStyle ? (
            <div className="inspector-poster-frame" style={atlasBgStyle}>
              {posterUrl && (
                <img src={posterUrl} alt={`${node.t} poster`} className="inspector-poster" />
              )}
            </div>
          ) : (
            <div
              className="inspector-poster-fallback"
              style={{ borderColor: cluster?.color || '#38bdf8' }}
            >
              <Tv size={28} aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="inspector-title-col">
          <div className="inspector-title-row">
            <h2>{node.t}</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close show details"
              onClick={onClose}
            >
              <X size={17} />
            </button>
          </div>

          {detail?.originalTitle && detail.originalTitle !== node.t && (
            <p className="inspector-orig-title">{detail.originalTitle}</p>
          )}

          <div className="inspector-meta-row">
            <span className="score-pill">
              <Star size={12} fill="currentColor" aria-hidden="true" />
              {node.v > 0 ? node.v.toFixed(1) : 'N/A'}
            </span>
            <span>{formatYears(node.y0, node.y1, detail?.inProduction)}</span>
            {detail?.seasons ? (
              <span>
                {detail.seasons} {detail.seasons === 1 ? 'season' : 'seasons'}
              </span>
            ) : null}
          </div>

          {animBadge && (
            <div className="inspector-badges">
              <span className="meta-pill anim-pill">{animBadge}</span>
            </div>
          )}
        </div>
      </div>

      <div className="inspector-body">
        {networkNames.length > 0 && (
          <div className="inspector-block">
            <h3>Networks</h3>
            <div className="pill-row">
              {networkNames.map((name) => (
                <span key={name} className="meta-pill network-pill">
                  {name}
                </span>
              ))}
            </div>
          </div>
        )}

        {genreNames.length > 0 && (
          <div className="inspector-block">
            <h3>Genres</h3>
            <div className="pill-row">
              {genreNames.map((name) => (
                <span key={name} className="meta-pill">
                  {name}
                </span>
              ))}
            </div>
          </div>
        )}

        {detail?.overview && (
          <div className="inspector-block">
            <h3>Synopsis</h3>
            <p className="inspector-overview">{detail.overview}</p>
          </div>
        )}

        {detail?.creators && detail.creators.length > 0 && (
          <div className="inspector-block">
            <h3>Created By</h3>
            <p className="inspector-subtext">{detail.creators.join(', ')}</p>
          </div>
        )}

        {detail?.keywords && detail.keywords.length > 0 && (
          <div className="inspector-block">
            <h3>Themes &amp; Keywords</h3>
            <div className="pill-row">
              {detail.keywords.slice(0, 10).map((kw) => (
                <span key={kw} className="kw-pill">
                  #{kw}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="inspector-links">
          <a
            href={`https://www.themoviedb.org/tv/${node.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="ext-link"
          >
            <span>TMDB</span>
            <ExternalLink size={13} aria-hidden="true" />
          </a>
          {detail?.imdbId && (
            <a
              href={`https://www.imdb.com/title/${detail.imdbId}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="ext-link"
            >
              <span>IMDb</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>

        <div className="inspector-block">
          <h3>Connected &amp; Recommended ({neighbors.length})</h3>
          <ul className="neighbor-list">
            {neighbors.map((link) => {
              const target = graph.bundle.nodes[link.nodeIndex];
              if (!target) return null;
              const targetCluster = graph.clusterById.get(target.c);
              const isDim = visibilityMask[link.nodeIndex] === 0;
              return (
                <li key={target.id}>
                  <button
                    type="button"
                    className={`neighbor-btn ${isDim ? 'is-dim' : ''}`}
                    onClick={() => onSelectNeighbor(link.nodeIndex)}
                  >
                    <span
                      className="cluster-dot"
                      style={{ backgroundColor: targetCluster?.color || '#38bdf8' }}
                      aria-hidden="true"
                    />
                    <div className="neighbor-text">
                      <span className="neighbor-title">{target.t}</span>
                      <span className="neighbor-sub">
                        {target.y0 > 0 ? target.y0 : 'N/A'}
                        {target.g.length > 0
                          ? ` · ${target.g
                              .slice(0, 2)
                              .map((gid) => graph.bundle.dictionaries.genres[String(gid)])
                              .filter(Boolean)
                              .join(', ')}`
                          : ''}
                      </span>
                    </div>
                    <div className="neighbor-right">
                      {link.isMutual && (
                        <span className="mutual-tag" title="Mutual recommendation">
                          <Sparkles size={10} aria-hidden="true" />
                          Mutual
                        </span>
                      )}
                      {target.v > 0 && (
                        <span className="neighbor-score">{target.v.toFixed(1)}</span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </aside>
  );
}
