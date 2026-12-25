"""End-to-end CLI runner for the TVMap offline data, poster atlas, and graph pipeline."""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from pipeline.build_atlases import build_local_poster_atlases
from pipeline.build_graph import build_similarity_graph, cluster_graph
from pipeline.config import (
    DEFAULT_SHOW_LIMIT,
    LOUVAIN_RESOLUTION,
    MIN_CLUSTER_SIZE,
    MIN_VOTE_COUNT,
    SHOWS_CACHE_DIR,
    WEB_DATA_DIR,
)
from pipeline.export_json import export_static_bundles
from pipeline.fetch_tmdb import fetch_all_shows, load_cached_shows
from pipeline.layout_graph import compute_galaxy_layout, compute_node_radii
from pipeline.sample_fixture import get_sample_shows


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build the TVMap similarity graph, poster atlases, and static bundles.")
    parser.add_argument("--sample", action="store_true", help="Build from the bundled 60-show curated sample fixture.")
    parser.add_argument("--skip-fetch", action="store_true", help="Reuse cached TMDB JSONs in pipeline/cache/shows without API calls.")
    parser.add_argument("--skip-posters", action="store_true", help="Skip downloading and packing local WebP poster atlases.")
    parser.add_argument("--limit", type=int, default=DEFAULT_SHOW_LIMIT, help=f"Max shows to include (default: {DEFAULT_SHOW_LIMIT}).")
    parser.add_argument("--min-votes", type=int, default=MIN_VOTE_COUNT, help=f"Minimum TMDB vote_count for discovery (default: {MIN_VOTE_COUNT}).")
    parser.add_argument("--resolution", type=float, default=LOUVAIN_RESOLUTION, help=f"Louvain clustering resolution (default: {LOUVAIN_RESOLUTION}).")
    parser.add_argument("--min-cluster-size", type=int, default=MIN_CLUSTER_SIZE, help=f"Merge clusters smaller than this threshold (default: {MIN_CLUSTER_SIZE}).")
    parser.add_argument("--output-dir", type=Path, default=WEB_DATA_DIR, help="Output directory for graph.json and details.json.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    t_start = time.perf_counter()

    if args.sample:
        print("[pipeline] Using curated 60-show sample fixture...")
        shows = get_sample_shows()
        source_label = "sample"
    elif args.skip_fetch:
        print(f"[pipeline] Loading cached TMDB shows from {SHOWS_CACHE_DIR}...")
        shows = load_cached_shows(SHOWS_CACHE_DIR, limit=args.limit)
        if not shows:
            print("[pipeline] Error: No cached shows found. Run without --skip-fetch first.", file=sys.stderr)
            return 1
        source_label = "tmdb"
    else:
        shows = asyncio.run(fetch_all_shows(limit=args.limit, min_votes=args.min_votes))
        if not shows:
            print("[pipeline] Error: No shows returned from TMDB.", file=sys.stderr)
            return 1
        source_label = "tmdb"

    shows_by_id = {int(s["id"]): s for s in shows}

    t_graph = time.perf_counter()
    print(f"[graph] Building hybrid similarity graph for {len(shows_by_id)} shows...")
    G = build_similarity_graph(shows)
    print(f"[graph] Built {G.number_of_nodes()} nodes and {G.number_of_edges()} edges in {time.perf_counter() - t_graph:.2f}s.")

    t_cluster = time.perf_counter()
    node_to_cluster, clusters_meta = cluster_graph(
        G,
        shows_by_id,
        resolution=args.resolution,
        min_cluster_size=args.min_cluster_size,
    )
    print(f"[cluster] Found {len(clusters_meta)} communities in {time.perf_counter() - t_cluster:.2f}s:")
    for c in clusters_meta:
        anchors = ", ".join(shows_by_id[sid]["name"] for sid in c["topShows"][:3])
        print(f"  - [{c['id']:02d}] {c['name']} ({c['count']} shows) | anchors: {anchors}")

    t_layout = time.perf_counter()
    print("[layout] Computing spacious zero-overlap galaxy layout...")
    node_radii = compute_node_radii(shows_by_id)
    coords, enriched_clusters = compute_galaxy_layout(G, node_to_cluster, clusters_meta, shows_by_id, node_radii)
    print(f"[layout] Completed layout in {time.perf_counter() - t_layout:.2f}s.")

    atlas_map: dict[int, list[int]] = {}
    atlas_meta: dict[str, object] | None = None
    if not args.skip_posters and not args.sample:
        t_atlas = time.perf_counter()
        atlas_map, atlas_meta = build_local_poster_atlases(shows, node_to_cluster)
        print(f"[posters] Atlas pipeline completed in {time.perf_counter() - t_atlas:.2f}s.")

    paths = export_static_bundles(
        G,
        shows_by_id,
        node_to_cluster,
        enriched_clusters,
        coords,
        node_radii,
        atlas_map=atlas_map,
        atlas_meta=atlas_meta,
        output_dir=args.output_dir,
        source_label=source_label,
    )
    graph_kb = paths["graph"].stat().st_size / 1024.0
    details_kb = paths["details"].stat().st_size / 1024.0
    print(
        f"[export] Wrote {paths['graph'].name} ({graph_kb:.1f} KB) and "
        f"{paths['details'].name} ({details_kb:.1f} KB) to {args.output_dir}"
    )
    print(f"[done] Total pipeline runtime: {time.perf_counter() - t_start:.2f}s.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
