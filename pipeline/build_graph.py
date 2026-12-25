"""Weighted similarity graph construction, hub damping, and Louvain clustering."""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
from scipy.sparse import csr_matrix

from pipeline.config import (
    CLUSTER_LABELS_FILE,
    CLUSTER_PALETTE,
    GENERIC_KEYWORDS,
    HUB_DAMPING_EXP,
    KW_BRIDGE_TOP_K,
    KW_CREATOR_WEIGHT,
    LOUVAIN_RESOLUTION,
    MIN_CLUSTER_SIZE,
    MIN_KW_SIMILARITY,
    MUTUAL_BONUS,
    RANDOM_SEED,
    REC_RANK_DECAY,
    REC_WEIGHT,
    SIM_RANK_DECAY,
    SIMILAR_WEIGHT,
    TOP_K_EDGES,
)


def classify_animation(show: dict[str, Any]) -> int:
    """Classify a show as 0=live-action, 1=western/other animation, 2=anime."""
    genre_ids = {int(g["id"]) for g in (show.get("genres") or []) if "id" in g}
    if 16 not in genre_ids:
        return 0
    origin_countries = set(show.get("origin_country") or [])
    orig_lang = (show.get("original_language") or "").lower()
    if "JP" in origin_countries or orig_lang == "ja":
        return 2
    return 1


def _compute_keyword_creator_similarity(shows: list[dict[str, Any]]) -> dict[tuple[int, int], float]:
    """Compute TF-IDF cosine similarity over TMDB keywords + creators via sparse matrix product."""
    n = len(shows)
    if n < 2:
        return {}

    vocab: dict[str, int] = {}
    doc_freq: Counter[int] = Counter()
    doc_terms: list[dict[int, float]] = []

    for show in shows:
        terms: dict[int, float] = {}
        for kw in show.get("keywords") or []:
            norm = kw.strip().lower()
            if not norm or norm in GENERIC_KEYWORDS:
                continue
            token = f"kw:{norm}"
            idx = vocab.setdefault(token, len(vocab))
            terms[idx] = terms.get(idx, 0.0) + 1.0
        for creator in show.get("created_by") or []:
            norm = creator.strip().lower()
            if not norm:
                continue
            token = f"cr:{norm}"
            idx = vocab.setdefault(token, len(vocab))
            # Creators carry slightly higher thematic weight than a single keyword
            terms[idx] = terms.get(idx, 0.0) + 1.8

        for idx in terms:
            doc_freq[idx] += 1
        doc_terms.append(terms)

    if not vocab:
        return {}

    rows: list[int] = []
    cols: list[int] = []
    vals: list[float] = []

    for row_idx, terms in enumerate(doc_terms):
        if not terms:
            continue
        vec: list[tuple[int, float]] = []
        norm_sq = 0.0
        for col_idx, tf in terms.items():
            df = doc_freq[col_idx]
            if df < 2:
                continue
            idf = math.log((n + 1.0) / (df + 1.0)) + 1.0
            w = tf * idf
            vec.append((col_idx, w))
            norm_sq += w * w
        if norm_sq <= 0.0:
            continue
        inv_norm = 1.0 / math.sqrt(norm_sq)
        for col_idx, w in vec:
            rows.append(row_idx)
            cols.append(col_idx)
            vals.append(w * inv_norm)

    if not vals:
        return {}

    mat = csr_matrix((vals, (rows, cols)), shape=(n, len(vocab)), dtype=np.float32)
    sim_mat = (mat @ mat.T).tocsr()

    pair_sims: dict[tuple[int, int], float] = {}
    ids = [int(s["id"]) for s in shows]

    for i in range(n):
        start, end = sim_mat.indptr[i], sim_mat.indptr[i + 1]
        col_slice = sim_mat.indices[start:end]
        val_slice = sim_mat.data[start:end]
        # Keep top candidates above threshold for this row
        candidates: list[tuple[float, int]] = []
        for j, score in zip(col_slice, val_slice):
            if j <= i:
                continue
            if score >= MIN_KW_SIMILARITY:
                candidates.append((float(score), int(j)))
        candidates.sort(reverse=True)
        for score, j in candidates[: max(KW_BRIDGE_TOP_K * 3, 12)]:
            u, v = ids[i], ids[j]
            key = (u, v) if u < v else (v, u)
            pair_sims[key] = max(pair_sims.get(key, 0.0), min(score, 1.0))

    return pair_sims


def build_similarity_graph(
    shows: list[dict[str, Any]],
    top_k_edges: int = TOP_K_EDGES,
    hub_damping_exp: float = HUB_DAMPING_EXP,
) -> nx.Graph:
    """Build an undirected weighted TV similarity graph with mutual bonuses and hub damping."""
    shows_by_id = {int(s["id"]): s for s in shows}
    valid_ids = set(shows_by_id.keys())

    # 1. Collect directed recommendation and similar ranks within our catalog
    rec_ranks: dict[int, dict[int, int]] = defaultdict(dict)
    sim_ranks: dict[int, dict[int, int]] = defaultdict(dict)

    for sid, show in shows_by_id.items():
        for rank, target_id in enumerate(show.get("recommendations") or []):
            if target_id in valid_ids and target_id != sid and target_id not in rec_ranks[sid]:
                rec_ranks[sid][target_id] = rank
        for rank, target_id in enumerate(show.get("similar") or []):
            if target_id in valid_ids and target_id != sid and target_id not in sim_ranks[sid]:
                sim_ranks[sid][target_id] = rank

    # 2. Keyword + creator TF-IDF cosine similarity
    kw_sims = _compute_keyword_creator_similarity(shows)

    # 3. Combine candidate pairs
    candidate_pairs: set[tuple[int, int]] = set()
    for u, targets in rec_ranks.items():
        for v in targets:
            candidate_pairs.add((u, v) if u < v else (v, u))

    # Add top keyword bridges for shows with sparse recommendation coverage
    kw_by_node: dict[int, list[tuple[float, int]]] = defaultdict(list)
    for (u, v), score in kw_sims.items():
        kw_by_node[u].append((score, v))
        kw_by_node[v].append((score, u))
    for u, items in kw_by_node.items():
        items.sort(reverse=True)
        for score, v in items[:KW_BRIDGE_TOP_K]:
            if score >= MIN_KW_SIMILARITY:
                candidate_pairs.add((u, v) if u < v else (v, u))

    raw_edges: dict[tuple[int, int], tuple[float, bool]] = {}
    weighted_deg: dict[int, float] = defaultdict(float)

    for u, v in candidate_pairs:
        r_uv = rec_ranks[u].get(v)
        r_vu = rec_ranks[v].get(u)
        is_mutual = (r_uv is not None) and (r_vu is not None)

        rec_score = 0.0
        if r_uv is not None:
            rec_score += 1.0 / (1.0 + REC_RANK_DECAY * r_uv)
        if r_vu is not None:
            rec_score += 1.0 / (1.0 + REC_RANK_DECAY * r_vu)
        if is_mutual:
            rec_score = (rec_score * 0.5) * MUTUAL_BONUS
        else:
            rec_score = rec_score * 0.85

        kw_score = kw_sims.get((u, v), 0.0)

        sim_score = 0.0
        s_uv = sim_ranks[u].get(v)
        s_vu = sim_ranks[v].get(u)
        if s_uv is not None:
            sim_score += 0.5 / (1.0 + SIM_RANK_DECAY * s_uv)
        if s_vu is not None:
            sim_score += 0.5 / (1.0 + SIM_RANK_DECAY * s_vu)

        # Only apply TMDB similar signal if backed by recommendation or keyword kinship
        if rec_score == 0.0 and kw_score < MIN_KW_SIMILARITY:
            sim_score = 0.0

        raw_w = REC_WEIGHT * rec_score + KW_CREATOR_WEIGHT * kw_score + SIMILAR_WEIGHT * sim_score
        if raw_w <= 0.01:
            continue

        raw_edges[(u, v)] = (raw_w, is_mutual)
        weighted_deg[u] += raw_w
        weighted_deg[v] += raw_w

    # 4. Hub damping (prevent megahits from acting as universal gravity wells)
    damped_edges: dict[tuple[int, int], tuple[float, bool]] = {}
    adj: dict[int, list[tuple[float, int, bool]]] = defaultdict(list)

    for (u, v), (raw_w, is_mutual) in raw_edges.items():
        denom = (max(weighted_deg[u], 1.0) * max(weighted_deg[v], 1.0)) ** hub_damping_exp
        w_norm = raw_w / max(denom, 1.0)
        damped_edges[(u, v)] = (w_norm, is_mutual)
        adj[u].append((w_norm, v, is_mutual))
        adj[v].append((w_norm, u, is_mutual))

    # 5. Keep top-K strongest edges per node (+ all mutual edges above median)
    kept_pairs: set[tuple[int, int]] = set()
    for u, neighbors in adj.items():
        neighbors.sort(key=lambda item: (item[2], item[0]), reverse=True)
        for w_norm, v, is_mutual in neighbors[:top_k_edges]:
            pair = (u, v) if u < v else (v, u)
            kept_pairs.add(pair)

    # Normalize edge weights cleanly to [0.05, 1.0] for rendering consistency
    max_w = max((damped_edges[p][0] for p in kept_pairs), default=1.0)
    G = nx.Graph()
    for sid, show in shows_by_id.items():
        G.add_node(sid, animation_type=classify_animation(show))

    for u, v in kept_pairs:
        w_norm, is_mutual = damped_edges[(u, v)]
        scaled = max(0.05, min(1.0, w_norm / max_w))
        G.add_edge(u, v, weight=round(scaled, 4), is_mutual=is_mutual)

    # 6. Connect any completely isolated show to its closest genre/animation neighbor
    isolated = [n for n in G.nodes() if G.degree(n) == 0]
    if isolated and len(shows_by_id) > 1:
        genre_sets = {
            sid: {int(g["id"]) for g in (s.get("genres") or [])}
            for sid, s in shows_by_id.items()
        }
        non_isolated = [n for n in G.nodes() if G.degree(n) > 0] or list(G.nodes())
        for u in isolated:
            u_genres = genre_sets[u]
            u_anim = G.nodes[u]["animation_type"]
            best_v = None
            best_score = -1.0
            for v in non_isolated:
                if v == u:
                    continue
                inter = len(u_genres & genre_sets[v])
                union = max(len(u_genres | genre_sets[v]), 1)
                score = inter / union
                if G.nodes[v]["animation_type"] == u_anim:
                    score += 0.35
                if score > best_score:
                    best_score = score
                    best_v = v
            if best_v is not None:
                G.add_edge(u, best_v, weight=0.08, is_mutual=False)

    return G


def _load_label_overrides(path: Path = CLUSTER_LABELS_FILE) -> dict[str, str]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return {
            str(k): str(v)
            for k, v in raw.items()
            if not str(k).startswith("_") and isinstance(v, str)
        }
    except json.JSONDecodeError:
        return {}


def _auto_name_cluster(
    cluster_show_ids: list[int],
    shows_by_id: dict[int, dict[str, Any]],
    global_genre_freq: Counter[str],
    global_kw_freq: Counter[str],
    total_shows: int,
    used_names: set[str],
    overrides: dict[str, str],
) -> tuple[str, list[str]]:
    """Generate a concise, distinctive community name using genre/keyword/region TF-IDF lift."""
    ranked_shows = sorted(
        cluster_show_ids,
        key=lambda sid: int(shows_by_id[sid].get("vote_count") or 0),
        reverse=True,
    )
    for sid in ranked_shows[:5]:
        if str(sid) in overrides:
            return overrides[str(sid)], []

    size = max(len(cluster_show_ids), 1)
    anime_ratio = sum(1 for sid in cluster_show_ids if classify_animation(shows_by_id[sid]) == 2) / size
    anim_ratio = sum(1 for sid in cluster_show_ids if classify_animation(shows_by_id[sid]) >= 1) / size

    country_counts: Counter[str] = Counter()
    genre_counts: Counter[str] = Counter()
    kw_counts: Counter[str] = Counter()

    for sid in cluster_show_ids:
        s = shows_by_id[sid]
        for c in s.get("origin_country") or []:
            country_counts[c] += 1
        for g in s.get("genres") or []:
            name = g.get("name")
            if name:
                genre_counts[name] += 1
        for kw in s.get("keywords") or []:
            norm = kw.strip().lower()
            if norm and norm not in GENERIC_KEYWORDS and len(norm) <= 26:
                kw_counts[norm] += 1

    # Rank distinctive keywords by lift * frequency
    kw_scores: list[tuple[float, str]] = []
    for kw, cnt in kw_counts.items():
        if cnt < max(2, int(size * 0.08)):
            continue
        cluster_rate = cnt / size
        global_rate = max(global_kw_freq[kw] / max(total_shows, 1), 0.001)
        lift = cluster_rate / global_rate
        kw_scores.append((cluster_rate * math.log1p(lift), kw))
    kw_scores.sort(reverse=True)
    top_keywords = [kw for _, kw in kw_scores[:6]]

    # Rank distinctive genres (excluding overly broad "Drama" unless dominant)
    genre_scores: list[tuple[float, str]] = []
    for gname, cnt in genre_counts.items():
        cluster_rate = cnt / size
        global_rate = max(global_genre_freq[gname] / max(total_shows, 1), 0.01)
        lift = cluster_rate / global_rate
        penalty = 0.55 if gname in ("Drama", "Animation") else 1.0
        genre_scores.append((cluster_rate * math.log1p(lift) * penalty, gname))
    genre_scores.sort(reverse=True)

    top_genres = [g for _, g in genre_scores if g != "Animation"][:3]

    # Regional / format prefix when strongly concentrated
    prefix = ""
    if anime_ratio >= 0.60:
        prefix = "Anime"
    elif anim_ratio >= 0.65:
        prefix = "Animated"
    elif country_counts.get("KR", 0) / size >= 0.55:
        prefix = "K-Drama"
    elif country_counts.get("GB", 0) / size >= 0.50:
        prefix = "British"
    elif country_counts.get("ES", 0) / size >= 0.45:
        prefix = "Spanish"
    elif country_counts.get("JP", 0) / size >= 0.50:
        prefix = "Japanese"

    def clean_genre(g: str) -> str:
        return g.replace("Action & Adventure", "Action").replace("Sci-Fi & Fantasy", "Sci-Fi")

    def title_kw(kw: str) -> str:
        return " ".join(w.capitalize() for w in kw.split())

    parts: list[str] = []
    if prefix:
        parts.append(prefix)
    for kw in top_keywords:
        cand_kw = title_kw(kw)
        if cand_kw.lower() != prefix.lower():
            parts.append(cand_kw)
            break
    if top_genres:
        g1 = clean_genre(top_genres[0])
        if g1.lower() not in " ".join(parts).lower():
            parts.append(g1)
    if len(parts) < 2 and len(top_genres) > 1:
        g2 = clean_genre(top_genres[1])
        if g2.lower() not in " ".join(parts).lower():
            parts.append(g2)

    if len(parts) >= 3:
        candidate = f"{parts[0]} {parts[1]} & {parts[2]}"
    elif len(parts) == 2:
        if prefix and parts[0] == prefix:
            candidate = f"{parts[0]} {parts[1]}"
        else:
            candidate = f"{parts[0]} & {parts[1]}"
    elif parts:
        candidate = parts[0]
    else:
        candidate = "Mixed TV Favorites"

    # Disambiguate duplicate auto-names using a second keyword or flagship show name
    base_name = candidate
    if candidate in used_names:
        if len(top_keywords) > 1:
            candidate = f"{base_name} ({title_kw(top_keywords[1])})"
        elif ranked_shows:
            anchor = shows_by_id[ranked_shows[0]]["name"]
            candidate = f"{base_name} ({anchor})"
    suffix = 2
    while candidate in used_names:
        candidate = f"{base_name} {suffix}"
        suffix += 1

    used_names.add(candidate)
    return candidate, top_keywords[:5]


def cluster_graph(
    G: nx.Graph,
    shows_by_id: dict[int, dict[str, Any]],
    resolution: float = LOUVAIN_RESOLUTION,
    min_cluster_size: int = MIN_CLUSTER_SIZE,
    label_overrides_path: Path = CLUSTER_LABELS_FILE,
) -> tuple[dict[int, int], list[dict[str, Any]]]:
    """Run multi-level Louvain modularity clustering, merge tiny clusters, and auto-label."""
    if G.number_of_nodes() == 0:
        return {}, []

    # Scale min_cluster_size gracefully for small test/sample datasets
    effective_min = min(min_cluster_size, max(3, G.number_of_nodes() // 12))

    raw_communities = list(
        nx.community.louvain_communities(G, weight="weight", resolution=resolution, seed=RANDOM_SEED)
    )
    communities: list[set[int]] = [set(c) for c in raw_communities]

    # Merge tiny communities into their strongest neighboring community
    changed = True
    while changed and len(communities) > 1:
        changed = False
        communities.sort(key=len)
        if len(communities[0]) >= effective_min:
            break
        small = communities.pop(0)
        best_idx = 0
        best_weight = -1.0
        for idx, target in enumerate(communities):
            edge_w = 0.0
            for u in small:
                for v in G.neighbors(u):
                    if v in target:
                        edge_w += float(G[u][v].get("weight", 0.0))
            if edge_w > best_weight:
                best_weight = edge_w
                best_idx = idx
        communities[best_idx].update(small)
        changed = True

    # Sort final clusters largest-first for consistent palette assignment
    communities.sort(key=len, reverse=True)

    global_genre_freq: Counter[str] = Counter()
    global_kw_freq: Counter[str] = Counter()
    for s in shows_by_id.values():
        for g in s.get("genres") or []:
            if g.get("name"):
                global_genre_freq[g["name"]] += 1
        for kw in s.get("keywords") or []:
            norm = kw.strip().lower()
            if norm and norm not in GENERIC_KEYWORDS:
                global_kw_freq[norm] += 1

    overrides = _load_label_overrides(label_overrides_path)
    used_names: set[str] = set()

    node_to_cluster: dict[int, int] = {}
    clusters_meta: list[dict[str, Any]] = []

    for cid, members in enumerate(communities):
        member_list = sorted(
            members,
            key=lambda sid: int(shows_by_id[sid].get("vote_count") or 0),
            reverse=True,
        )
        for sid in member_list:
            node_to_cluster[sid] = cid

        if str(cid) in overrides:
            name = overrides[str(cid)]
            top_kws: list[str] = []
        else:
            name, top_kws = _auto_name_cluster(
                member_list,
                shows_by_id,
                global_genre_freq,
                global_kw_freq,
                len(shows_by_id),
                used_names,
                overrides,
            )

        clusters_meta.append(
            {
                "id": cid,
                "name": name,
                "color": CLUSTER_PALETTE[cid % len(CLUSTER_PALETTE)],
                "count": len(member_list),
                "topShows": member_list[:5],
                "topKeywords": top_kws,
            }
        )

    return node_to_cluster, clusters_meta
