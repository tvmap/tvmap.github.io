"""Export compact static JSON bundles (graph.json, details.json, manifest.json) for the web app."""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import networkx as nx

from pipeline.build_graph import classify_animation
from pipeline.config import GENERIC_KEYWORDS, WEB_DATA_DIR

COUNTRY_NAMES = {
    "US": "United States",
    "GB": "United Kingdom",
    "JP": "Japan",
    "KR": "South Korea",
    "CA": "Canada",
    "ES": "Spain",
    "FR": "France",
    "DE": "Germany",
    "MX": "Mexico",
    "AU": "Australia",
    "IT": "Italy",
    "CN": "China",
    "TR": "Turkey",
    "CO": "Colombia",
    "SE": "Sweden",
    "DK": "Denmark",
    "NO": "Norway",
    "BR": "Brazil",
    "IN": "India",
    "BE": "Belgium",
    "IE": "Ireland",
    "TW": "Taiwan",
    "NL": "Netherlands",
    "AR": "Argentina",
    "PL": "Poland",
}


def _parse_year(date_str: str | None) -> int:
    if not date_str or len(date_str) < 4:
        return 0
    try:
        return int(date_str[:4])
    except ValueError:
        return 0


def _title_theme(kw: str) -> str:
    return " ".join(part.capitalize() for part in kw.split())


def export_static_bundles(
    G: nx.Graph,
    shows_by_id: dict[int, dict[str, Any]],
    node_to_cluster: dict[int, int],
    clusters_meta: list[dict[str, Any]],
    coords: dict[int, tuple[float, float]],
    node_radii: dict[int, float],
    atlas_map: dict[int, list[int]] | None = None,
    atlas_meta: dict[str, Any] | None = None,
    output_dir: Path = WEB_DATA_DIR,
    source_label: str = "tmdb",
) -> dict[str, Path]:
    """Write graph.json, details.json, and manifest.json into web/public/data/."""
    output_dir.mkdir(parents=True, exist_ok=True)
    atlas_map = atlas_map or {}

    ordered_ids = sorted(
        G.nodes(),
        key=lambda sid: (
            int(shows_by_id[sid].get("vote_count") or 0),
            float(shows_by_id[sid].get("vote_average") or 0.0),
        ),
        reverse=True,
    )
    index_by_id = {sid: idx for idx, sid in enumerate(ordered_ids)}

    genre_names: dict[str, str] = {}
    network_names: dict[str, str] = {}
    network_counts: Counter[int] = Counter()
    kw_counts: Counter[str] = Counter()
    country_counts: Counter[str] = Counter()

    for sid in ordered_ids:
        s = shows_by_id[sid]
        for g in s.get("genres") or []:
            gid = int(g["id"])
            genre_names[str(gid)] = str(g["name"])
        for net in s.get("networks") or []:
            nid = int(net["id"])
            network_names[str(nid)] = str(net["name"])
            network_counts[nid] += 1
        seen_kw: set[str] = set()
        for kw in s.get("keywords") or []:
            norm = kw.strip().lower()
            if norm and norm not in GENERIC_KEYWORDS and len(norm) <= 24 and norm not in seen_kw:
                seen_kw.add(norm)
                kw_counts[norm] += 1
        for cc in s.get("origin_country") or []:
            if isinstance(cc, str) and len(cc) == 2:
                country_counts[cc.upper()] += 1

    # Top 48 high-signal sub-genres / themes extracted from TMDB keywords
    top_theme_items = [kw for kw, cnt in kw_counts.most_common(48) if cnt >= 2]
    theme_id_by_kw = {kw: idx for idx, kw in enumerate(top_theme_items)}
    top_themes = [
        {"id": idx, "name": _title_theme(kw), "count": kw_counts[kw]}
        for idx, kw in enumerate(top_theme_items)
    ]

    top_networks = [
        {"id": nid, "name": network_names[str(nid)], "count": cnt}
        for nid, cnt in network_counts.most_common(36)
    ]

    top_countries = [
        {"code": cc, "name": COUNTRY_NAMES.get(cc, cc), "count": cnt}
        for cc, cnt in country_counts.most_common(20)
    ]

    nodes_payload: list[dict[str, Any]] = []
    details_payload: dict[str, dict[str, Any]] = {}

    current_year = datetime.now(timezone.utc).year
    min_year_seen = current_year
    max_year_seen = 1950

    for sid in ordered_ids:
        s = shows_by_id[sid]
        x, y = coords[sid]
        y0 = _parse_year(s.get("first_air_date"))
        in_prod = bool(s.get("in_production", False))
        y1 = current_year if in_prod else (_parse_year(s.get("last_air_date")) or y0)
        if y0 > 0:
            min_year_seen = min(min_year_seen, y0)
            max_year_seen = max(max_year_seen, max(y0, y1))

        g_ids = [int(g["id"]) for g in (s.get("genres") or [])]
        n_ids = [int(n["id"]) for n in (s.get("networks") or [])]
        anim_flag = classify_animation(s)
        theme_ids = sorted(
            {
                theme_id_by_kw[kw.strip().lower()]
                for kw in (s.get("keywords") or [])
                if kw.strip().lower() in theme_id_by_kw
            }
        )
        countries = [cc.upper() for cc in (s.get("origin_country") or []) if isinstance(cc, str)][:3]

        node_entry: dict[str, Any] = {
            "id": sid,
            "t": s["name"],
            "x": x,
            "y": y,
            "r": node_radii[sid],
            "c": node_to_cluster[sid],
            "y0": y0,
            "y1": y1,
            "v": round(float(s.get("vote_average") or 0.0), 1),
            "vc": int(s.get("vote_count") or 0),
            "g": g_ids,
            "n": n_ids,
            "th": theme_ids,
            "co": countries,
            "st": 1 if in_prod else 0,
            "a": anim_flag,
            "p": s.get("poster_path") or "",
        }
        if sid in atlas_map:
            node_entry["at"] = atlas_map[sid]

        nodes_payload.append(node_entry)

        details_payload[str(sid)] = {
            "overview": s.get("overview") or "",
            "originalTitle": s.get("original_name") or "",
            "status": s.get("status") or "",
            "inProduction": in_prod,
            "seasons": int(s.get("number_of_seasons") or 0),
            "creators": list(s.get("created_by") or [])[:4],
            "topCast": list(s.get("top_cast") or [])[:6],
            "keywords": list(s.get("keywords") or [])[:12],
            "originCountry": countries,
            "imdbId": s.get("imdb_id") or "",
            "backdropPath": s.get("backdrop_path") or "",
        }

    edges_payload: list[list[Any]] = []
    for u, v, data in G.edges(data=True):
        iu = index_by_id[u]
        iv = index_by_id[v]
        if iu > iv:
            iu, iv = iv, iu
        edges_payload.append(
            [
                iu,
                iv,
                round(float(data.get("weight", 0.1)), 3),
                1 if data.get("is_mutual") else 0,
            ]
        )
    edges_payload.sort(key=lambda e: (e[3], e[2]), reverse=True)

    generated_at = datetime.now(timezone.utc).isoformat()
    meta: dict[str, Any] = {
        "generatedAt": generated_at,
        "source": source_label,
        "nodeCount": len(nodes_payload),
        "edgeCount": len(edges_payload),
        "clusterCount": len(clusters_meta),
        "yearBounds": [min(min_year_seen, 1955), max(max_year_seen, current_year)],
    }
    if atlas_meta and atlas_meta.get("count", 0) > 0:
        meta["atlas"] = atlas_meta

    graph_doc = {
        "meta": meta,
        "dictionaries": {
            "genres": genre_names,
            "networks": network_names,
            "topNetworks": top_networks,
            "topThemes": top_themes,
            "topCountries": top_countries,
        },
        "clusters": clusters_meta,
        "nodes": nodes_payload,
        "edges": edges_payload,
    }

    graph_path = output_dir / "graph.json"
    details_path = output_dir / "details.json"
    manifest_path = output_dir / "manifest.json"

    graph_path.write_text(json.dumps(graph_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    details_path.write_text(json.dumps(details_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    manifest_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    return {"graph": graph_path, "details": details_path, "manifest": manifest_path}
