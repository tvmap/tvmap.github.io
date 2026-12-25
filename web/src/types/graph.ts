export type AnimationFlag = 0 | 1 | 2; // 0 = live-action, 1 = western/other animation, 2 = anime

export type AnimationFilterMode = 'all' | 'hide-anime' | 'live-action';

export type StatusFilterMode = 'all' | 'ongoing' | 'ended';

export interface AtlasMeta {
  count: number;
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
}

export interface GraphMeta {
  generatedAt: string;
  source: string;
  nodeCount: number;
  edgeCount: number;
  clusterCount: number;
  yearBounds: [number, number];
  atlas?: AtlasMeta;
}

export interface NetworkSummary {
  id: number;
  name: string;
  count: number;
}

export interface ThemeSummary {
  id: number;
  name: string;
  count: number;
}

export interface CountrySummary {
  code: string;
  name: string;
  count: number;
}

export interface GraphDictionaries {
  genres: Record<string, string>;
  networks: Record<string, string>;
  topNetworks: NetworkSummary[];
  topThemes?: ThemeSummary[];
  topCountries?: CountrySummary[];
}

export interface ClusterNode {
  id: number;
  name: string;
  color: string;
  count: number;
  topShows: number[];
  topKeywords: string[];
  cx: number;
  cy: number;
  r: number;
  hull: [number, number][];
}

export interface ShowNode {
  id: number;
  t: string; // title
  x: number;
  y: number;
  r: number; // visual radius
  c: number; // cluster id
  y0: number; // start year
  y1: number; // end year
  v: number; // TMDB vote average
  vc: number; // TMDB vote count
  g: number[]; // genre ids
  n: number[]; // network ids
  th?: number[]; // theme / sub-genre ids
  co?: string[]; // origin country codes
  st?: 0 | 1; // 1 = ongoing, 0 = ended
  a: AnimationFlag;
  p: string; // TMDB poster_path
  at?: [number, number, number]; // [atlasIdx, col, row]
}

/** Compact tuple: [sourceNodeIndex, targetNodeIndex, weight, isMutualInt] */
export type EdgeTuple = [number, number, number, 0 | 1];

export interface GraphBundle {
  meta: GraphMeta;
  dictionaries: GraphDictionaries;
  clusters: ClusterNode[];
  nodes: ShowNode[];
  edges: EdgeTuple[];
}

export interface ShowDetail {
  overview: string;
  originalTitle: string;
  status: string;
  inProduction: boolean;
  seasons: number;
  creators: string[];
  topCast: string[];
  keywords: string[];
  originCountry: string[];
  imdbId: string;
  backdropPath: string;
}

export type DetailsMap = Record<string, ShowDetail>;

export interface NeighborLink {
  nodeIndex: number;
  weight: number;
  isMutual: boolean;
}

export interface IndexedGraph {
  bundle: GraphBundle;
  nodeIndexById: Map<number, number>;
  clusterById: Map<number, ClusterNode>;
  adjacency: NeighborLink[][];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface FilterState {
  animationMode: AnimationFilterMode;
  statusMode: StatusFilterMode;
  genres: number[];
  themes: number[];
  networks: number[];
  countries: string[];
  yearRange: [number, number];
  minRating: number;
  activeClusterId: number | null;
}
