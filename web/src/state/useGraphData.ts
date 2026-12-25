import { useEffect, useState } from 'react';
import type {
  ClusterNode,
  DetailsMap,
  GraphBundle,
  IndexedGraph,
  NeighborLink,
} from '../types/graph';

function indexGraphBundle(bundle: GraphBundle): IndexedGraph {
  const nodeIndexById = new Map<number, number>();
  const clusterById = new Map<number, ClusterNode>();
  const adjacency: NeighborLink[][] = Array.from({ length: bundle.nodes.length }, () => []);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < bundle.nodes.length; i++) {
    const n = bundle.nodes[i];
    nodeIndexById.set(n.id, i);
    if (n.x - n.r < minX) minX = n.x - n.r;
    if (n.y - n.r < minY) minY = n.y - n.r;
    if (n.x + n.r > maxX) maxX = n.x + n.r;
    if (n.y + n.r > maxY) maxY = n.y + n.r;
  }

  for (let i = 0; i < bundle.clusters.length; i++) {
    const c = bundle.clusters[i];
    clusterById.set(c.id, c);
  }

  for (let i = 0; i < bundle.edges.length; i++) {
    const [u, v, weight, isMut] = bundle.edges[i];
    const isMutual = isMut === 1;
    adjacency[u].push({ nodeIndex: v, weight, isMutual });
    adjacency[v].push({ nodeIndex: u, weight, isMutual });
  }

  // Sort each show's neighbors with mutual recommendations first, then descending edge weight
  for (let i = 0; i < adjacency.length; i++) {
    adjacency[i].sort((a, b) => {
      if (a.isMutual !== b.isMutual) return a.isMutual ? -1 : 1;
      return b.weight - a.weight;
    });
  }

  return {
    bundle,
    nodeIndexById,
    clusterById,
    adjacency,
    bounds: {
      minX: Number.isFinite(minX) ? minX : -1000,
      minY: Number.isFinite(minY) ? minY : -1000,
      maxX: Number.isFinite(maxX) ? maxX : 1000,
      maxY: Number.isFinite(maxY) ? maxY : 1000,
    },
  };
}

export interface GraphDataState {
  graph: IndexedGraph | null;
  details: DetailsMap;
  loading: boolean;
  error: string | null;
}

export function useGraphData(): GraphDataState {
  const [graph, setGraph] = useState<IndexedGraph | null>(null);
  const [details, setDetails] = useState<DetailsMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const base = import.meta.env.BASE_URL || './';

    async function load() {
      try {
        const res = await fetch(`${base}data/graph.json`);
        if (!res.ok) {
          throw new Error(`Failed to load graph.json (HTTP ${res.status})`);
        }
        const bundle = (await res.json()) as GraphBundle;
        if (cancelled) return;
        setGraph(indexGraphBundle(bundle));
        setLoading(false);

        // Lazy-load detailed synopses/keywords/credits after initial galaxy paint
        fetch(`${base}data/details.json`)
          .then((r) => (r.ok ? r.json() : {}))
          .then((map: DetailsMap) => {
            if (!cancelled) setDetails(map);
          })
          .catch(() => {
            // Non-fatal: inspector still works with core graph metadata
          });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load TVMap data');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return { graph, details, loading, error };
}
