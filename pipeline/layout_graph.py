"""Continuous force-directed galaxy layout with cKDTree zero-overlap poster separation."""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any

import networkx as nx
import numpy as np
from scipy.spatial import cKDTree

from pipeline.config import RANDOM_SEED


def compute_node_radii(shows_by_id: dict[int, dict[str, Any]]) -> dict[int, float]:
    """Map vote_count logarithmically to visual node radius in [5.0, 15.5]."""
    if not shows_by_id:
        return {}
    logs = {sid: math.log1p(max(0, int(s.get("vote_count") or 0))) for sid, s in shows_by_id.items()}
    min_l = min(logs.values())
    max_l = max(logs.values())
    span = max(max_l - min_l, 1e-6)
    radii: dict[int, float] = {}
    for sid, val in logs.items():
        t = (val - min_l) / span
        radii[sid] = round(5.0 + 10.5 * (t**1.15), 2)
    return radii


def _poster_clearance_radius(node_r: float) -> float:
    """World-space clearance radius matching rendered 2:3 poster cards (including 1.12x focus scale)."""
    poster_w = max(22.0, min(38.0, node_r * 2.55)) * 1.12
    poster_h = poster_w * 1.5
    return math.hypot(poster_w * 0.5, poster_h * 0.5) + 6.0


def _seed_macro_positions(
    G: nx.Graph,
    node_to_cluster: dict[int, int],
    clusters_meta: list[dict[str, Any]],
) -> tuple[dict[int, np.ndarray], dict[int, float]]:
    """Warm-start macro coordinates via hierarchical clustering without locking islands."""
    c_ids = [c["id"] for c in clusters_meta]
    if len(c_ids) == 1:
        cid = c_ids[0]
        return {cid: np.array([0.0, 0.0], dtype=np.float64)}, {cid: 320.0}

    super_g = nx.Graph()
    cluster_radii: dict[int, float] = {}
    for c in clusters_meta:
        cid = c["id"]
        super_g.add_node(cid)
        cluster_radii[cid] = 75.0 + 36.0 * math.sqrt(max(1, c["count"]))

    inter_w: dict[tuple[int, int], float] = defaultdict(float)
    for u, v, data in G.edges(data=True):
        cu = node_to_cluster[u]
        cv = node_to_cluster[v]
        if cu != cv:
            key = (cu, cv) if cu < cv else (cv, cu)
            inter_w[key] += float(data.get("weight", 0.1))

    max_inter = max(inter_w.values(), default=1.0)
    for (cu, cv), w in inter_w.items():
        super_g.add_edge(cu, cv, weight=0.15 + 0.85 * (w / max_inter))

    init_pos = nx.spring_layout(super_g, weight="weight", seed=RANDOM_SEED, k=1.35, iterations=120)
    total_nodes = sum(c["count"] for c in clusters_meta)
    macro_scale = max(620.0, 27.0 * math.sqrt(max(1, total_nodes)))
    pos = np.array([init_pos[cid] for cid in c_ids], dtype=np.float64) * macro_scale
    rad = np.array([cluster_radii[cid] for cid in c_ids], dtype=np.float64)
    idx_by_cid = {cid: i for i, cid in enumerate(c_ids)}

    n_c = len(c_ids)
    for step in range(140):
        disp = np.zeros_like(pos)
        cooling = 1.0 - (step / 160.0)

        for (cu, cv), w in inter_w.items():
            iu, iv = idx_by_cid[cu], idx_by_cid[cv]
            delta = pos[iv] - pos[iu]
            dist = math.hypot(delta[0], delta[1]) + 1e-6
            desired = (rad[iu] + rad[iv]) * 1.02
            if dist > desired:
                strength = 0.025 * (w / max_inter) * (dist - desired)
                vec = (delta / dist) * strength
                disp[iu] += vec
                disp[iv] -= vec

        for i in range(n_c):
            for j in range(i + 1, n_c):
                delta = pos[j] - pos[i]
                dist = math.hypot(delta[0], delta[1]) + 1e-6
                min_dist = (rad[i] + rad[j]) * 1.05
                if dist < min_dist:
                    push = (min_dist - dist) * 0.4
                    vec = (delta / dist) * push
                    disp[i] -= vec
                    disp[j] += vec

        disp -= pos * 0.015
        pos += disp * cooling

    return {cid: pos[i] for i, cid in enumerate(c_ids)}, cluster_radii


def _apply_ckdtree_repulsion(
    pos: np.ndarray,
    clearance_radii: np.ndarray,
    push_factor: float = 0.5,
    extra_pad: float = 4.5,
) -> tuple[np.ndarray, int]:
    """O(N log N) pairwise collision separation using scipy cKDTree."""
    n = len(pos)
    disp = np.zeros_like(pos)
    if n < 2:
        return disp, 0

    max_query_r = float(np.max(clearance_radii) * 2.0 + extra_pad)
    tree = cKDTree(pos)
    pairs = tree.query_pairs(r=max_query_r, output_type="ndarray")
    if len(pairs) == 0:
        return disp, 0

    i_idx = pairs[:, 0]
    j_idx = pairs[:, 1]
    diff = pos[j_idx] - pos[i_idx]
    dist = np.hypot(diff[:, 0], diff[:, 1])
    min_d = clearance_radii[i_idx] + clearance_radii[j_idx] + extra_pad

    overlap_mask = dist < min_d
    if not np.any(overlap_mask):
        return disp, 0

    i_idx = i_idx[overlap_mask]
    j_idx = j_idx[overlap_mask]
    diff = diff[overlap_mask]
    dist = dist[overlap_mask]
    min_d = min_d[overlap_mask]

    zero_mask = dist < 1e-4
    if np.any(zero_mask):
        angles = (i_idx[zero_mask] * 2.399963) % (2.0 * math.pi)
        diff[zero_mask, 0] = np.cos(angles) * 0.5
        diff[zero_mask, 1] = np.sin(angles) * 0.5
        dist[zero_mask] = 0.5

    push = (min_d - dist) * push_factor
    ux = (diff[:, 0] / dist) * push
    uy = (diff[:, 1] / dist) * push

    counts = np.zeros(n, dtype=np.float64)
    np.add.at(counts, i_idx, 1.0)
    np.add.at(counts, j_idx, 1.0)

    np.add.at(disp[:, 0], i_idx, -ux)
    np.add.at(disp[:, 1], i_idx, -uy)
    np.add.at(disp[:, 0], j_idx, ux)
    np.add.at(disp[:, 1], j_idx, uy)

    # Average per-node push by overlap count so dense neighborhoods converge smoothly without oscillating
    denom = np.maximum(1.0, counts)
    disp[:, 0] /= denom
    disp[:, 1] /= denom

    return disp, int(len(i_idx))


def _apply_aabb_poster_separation(
    pos: np.ndarray,
    half_w: np.ndarray,
    half_h: np.ndarray,
    pad_x: float = 4.0,
    pad_y: float = 8.0,
) -> tuple[np.ndarray, int]:
    """Resolve exact 2:3 poster card rectangle overlaps along minimum-penetration axis."""
    n = len(pos)
    disp = np.zeros_like(pos)
    if n < 2:
        return disp, 0

    max_query_r = float(math.hypot(np.max(half_w) * 2.0 + pad_x, np.max(half_h) * 2.0 + pad_y))
    tree = cKDTree(pos)
    pairs = tree.query_pairs(r=max_query_r, output_type="ndarray")
    if len(pairs) == 0:
        return disp, 0

    i_idx = pairs[:, 0]
    j_idx = pairs[:, 1]
    dx = pos[j_idx, 0] - pos[i_idx, 0]
    dy = pos[j_idx, 1] - pos[i_idx, 1]

    req_x = half_w[i_idx] + half_w[j_idx] + pad_x
    req_y = half_h[i_idx] + half_h[j_idx] + pad_y
    ov_x = req_x - np.abs(dx)
    ov_y = req_y - np.abs(dy)

    mask = (ov_x > 0.0) & (ov_y > 0.0)
    if not np.any(mask):
        return disp, 0

    i_idx = i_idx[mask]
    j_idx = j_idx[mask]
    dx = dx[mask]
    dy = dy[mask]
    ov_x = ov_x[mask]
    ov_y = ov_y[mask]

    # Push apart along whichever axis has smaller overlap (minimum-translation vector)
    push_x_axis = ov_x <= ov_y
    sx = np.where(dx >= 0.0, 1.0, -1.0)
    sy = np.where(dy >= 0.0, 1.0, -1.0)

    px = np.where(push_x_axis, sx * (ov_x * 0.56), 0.0)
    py = np.where(~push_x_axis, sy * (ov_y * 0.56), 0.0)

    counts = np.zeros(n, dtype=np.float64)
    np.add.at(counts, i_idx, 1.0)
    np.add.at(counts, j_idx, 1.0)
    denom = np.maximum(1.0, counts)

    np.add.at(disp[:, 0], i_idx, -px)
    np.add.at(disp[:, 1], i_idx, -py)
    np.add.at(disp[:, 0], j_idx, px)
    np.add.at(disp[:, 1], j_idx, py)
    disp[:, 0] /= denom
    disp[:, 1] /= denom

    return disp, int(len(i_idx))


def compute_galaxy_layout(
    G: nx.Graph,
    node_to_cluster: dict[int, int],
    clusters_meta: list[dict[str, Any]],
    shows_by_id: dict[int, dict[str, Any]],
    node_radii: dict[int, float],
) -> tuple[dict[int, tuple[float, float]], list[dict[str, Any]]]:
    """
    Compute one continuous similarity galaxy:
    - Macro warm-start prevents global tangling via hierarchical clustering.
    - No artificial cluster-center tether; ALL recommendation edges (including cross-cluster
      bridges) pull at full similarity weight so physical proximity reflects true similarity.
    - Dedicated cKDTree zero-overlap pass keeps dots and posters cleanly separated.
    """
    node_ids = list(G.nodes())
    n = len(node_ids)
    if n == 0:
        return {}, clusters_meta

    idx_of = {sid: i for i, sid in enumerate(node_ids)}
    rng = np.random.default_rng(RANDOM_SEED)

    macro_centers, cluster_radii = _seed_macro_positions(G, node_to_cluster, clusters_meta)

    pos = np.zeros((n, 2), dtype=np.float64)
    clearance_arr = np.array([_poster_clearance_radius(node_radii[sid]) for sid in node_ids], dtype=np.float64)
    votes_arr = np.array(
        [max(1.0, float(shows_by_id[sid].get("vote_count") or 1.0)) for sid in node_ids],
        dtype=np.float64,
    )

    by_cluster: dict[int, list[int]] = defaultdict(list)
    for sid in node_ids:
        by_cluster[node_to_cluster[sid]].append(sid)

    for cid, members in by_cluster.items():
        center = macro_centers[cid]
        spread = cluster_radii[cid] * 0.9
        if len(members) == 1:
            pos[idx_of[members[0]]] = center
            continue
        sub = G.subgraph(members)
        local = nx.spring_layout(sub, weight="weight", seed=RANDOM_SEED + cid, iterations=45)
        for sid in members:
            lx, ly = local[sid]
            jitter = rng.normal(0.0, 8.0, size=2)
            pos[idx_of[sid]] = center + np.array([lx * spread, ly * spread], dtype=np.float64) + jitter

    edge_u: list[int] = []
    edge_v: list[int] = []
    edge_w: list[float] = []
    for u, v, data in G.edges(data=True):
        edge_u.append(idx_of[u])
        edge_v.append(idx_of[v])
        edge_w.append(float(data.get("weight", 0.2)))

    eu = np.array(edge_u, dtype=np.int32)
    ev = np.array(edge_v, dtype=np.int32)
    ew = np.array(edge_w, dtype=np.float64)

    # Continuous similarity force refinement: every edge pulls strictly by similarity weight!
    iterations = 130
    for it in range(iterations):
        t = it / max(iterations - 1, 1)
        step_scale = 0.9 * (1.0 - 0.72 * t)
        disp = np.zeros_like(pos)

        if len(eu) > 0:
            delta = pos[ev] - pos[eu]
            dist = np.hypot(delta[:, 0], delta[:, 1]) + 1e-6
            # Higher similarity weight -> shorter ideal distance and stronger spring pull
            desired = (clearance_arr[eu] + clearance_arr[ev]) * (1.32 - 0.28 * ew)
            stiffness = 0.052 * (0.35 + ew)
            pull = np.maximum(0.0, dist - desired) * stiffness
            fx = (delta[:, 0] / dist) * pull
            fy = (delta[:, 1] / dist) * pull
            np.add.at(disp[:, 0], eu, fx)
            np.add.at(disp[:, 1], eu, fy)
            np.add.at(disp[:, 0], ev, -fx)
            np.add.at(disp[:, 1], ev, -fy)

        # Very gentle global centering gravity keeps the single continuous galaxy balanced
        disp -= pos * 0.0025

        # Fast O(N log N) collision avoidance
        rep_disp, _ = _apply_ckdtree_repulsion(pos, clearance_arr, push_factor=0.52, extra_pad=6.0)
        disp += rep_disp

        mag = np.hypot(disp[:, 0], disp[:, 1]) + 1e-6
        max_step = 82.0 * step_scale + 6.0
        clamp = np.minimum(1.0, max_step / mag)
        pos += disp * clamp[:, None]

    pos -= pos.mean(axis=0)

    # Scale isotropically based on dense-core nearest-neighbor distance (preserves 100% of similarity geometry!)
    if n > 2:
        nn_dists, _ = cKDTree(pos).query(pos, k=2)
        p20_nn = float(np.percentile(nn_dists[:, 1], 20))
        target_nn = float(np.median(clearance_arr) * 2.15)
        if p20_nn > 1e-4 and p20_nn < target_nn:
            scale_up = min(6.5, target_nn / p20_nn)
            pos *= scale_up

    # Dedicated exact 2:3 AABB poster-card zero-overlap pass (including title caption clearance)
    poster_w_arr = np.clip(np.array([node_radii[sid] for sid in node_ids]) * 2.55, 22.0, 38.0) * 1.08
    half_w_arr = poster_w_arr * 0.5
    half_h_arr = poster_w_arr * 0.75

    remaining_overlaps = 0
    for round_idx in range(6):
        for _ in range(90):
            rep_disp, remaining_overlaps = _apply_aabb_poster_separation(
                pos, half_w_arr, half_h_arr, pad_x=4.5, pad_y=10.0
            )
            if remaining_overlaps == 0:
                break
            pos += rep_disp
        if remaining_overlaps == 0:
            break
        # Gently expand galaxy by 15% if dense core still needs room, preserving relative geometry
        if round_idx < 5:
            pos *= 1.15
    print(f"[layout] Final 2:3 poster-card overlaps remaining: {remaining_overlaps}")

    pos -= pos.mean(axis=0)
    coords = {sid: (round(float(pos[i, 0]), 2), round(float(pos[i, 1]), 2)) for i, sid in enumerate(node_ids)}

    # Keep lightweight color/centroid metadata (empty hulls since we no longer draw hull blobs)
    enriched_clusters: list[dict[str, Any]] = []
    for c in clusters_meta:
        cid = c["id"]
        indices = [idx_of[sid] for sid in by_cluster.get(cid, [])]
        if not indices:
            continue
        pts = pos[indices]
        w = np.log1p(votes_arr[indices])
        cx = float(np.average(pts[:, 0], weights=w))
        cy = float(np.average(pts[:, 1], weights=w))
        dists = np.hypot(pts[:, 0] - cx, pts[:, 1] - cy)
        radius = float(np.percentile(dists, 85)) + 50.0 if len(dists) > 1 else 70.0
        enriched_clusters.append(
            {
                **c,
                "cx": round(cx, 2),
                "cy": round(cy, 2),
                "r": round(radius, 2),
                "hull": [],
            }
        )

    return coords, enriched_clusters
