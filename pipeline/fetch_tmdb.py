"""Async resumable TMDB TV catalog collector with local disk caching."""

from __future__ import annotations

import asyncio
import json
import os
import time
from pathlib import Path
from typing import Any

import httpx

from pipeline.config import (
    DEFAULT_SHOW_LIMIT,
    MAX_CONCURRENCY,
    MAX_RETRIES,
    MIN_VOTE_COUNT,
    REQUEST_TIMEOUT_SECONDS,
    SHOWS_CACHE_DIR,
    TMDB_BASE_URL,
    load_env,
)


def _build_auth(env: dict[str, str]) -> tuple[dict[str, str], dict[str, str]]:
    """Return (headers, query_params) for TMDB v4 Bearer token or v3 API key."""
    read_token = env.get("TMDB_READ_TOKEN", "").strip()
    api_key = env.get("TMDB_API_KEY", "").strip()

    if api_key.startswith("eyJ") and not read_token:
        read_token = api_key
        api_key = ""

    headers = {"Accept": "application/json"}
    params: dict[str, str] = {"language": "en-US"}

    if read_token:
        headers["Authorization"] = f"Bearer {read_token}"
    elif api_key:
        params["api_key"] = api_key
    else:
        raise RuntimeError(
            "Missing TMDB credentials. Add TMDB_API_KEY or TMDB_READ_TOKEN to pipeline/.env."
        )

    return headers, params


async def _get_json(
    client: httpx.AsyncClient,
    path: str,
    base_params: dict[str, str],
    extra_params: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Perform a GET request with HTTP 429 and transient error exponential backoff."""
    params = dict(base_params)
    if extra_params:
        params.update({k: str(v) for k, v in extra_params.items()})

    for attempt in range(MAX_RETRIES):
        try:
            resp = await client.get(f"{TMDB_BASE_URL}{path}", params=params)
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code == 404:
                return None
            if resp.status_code == 429:
                retry_after = float(resp.headers.get("Retry-After", 1.5 * (attempt + 1)))
                await asyncio.sleep(min(retry_after, 12.0))
                continue
            if resp.status_code in (500, 502, 503, 504):
                await asyncio.sleep(1.0 * (2**attempt))
                continue
            if resp.status_code == 401:
                raise RuntimeError(
                    "TMDB returned 401 Unauthorized. Check your TMDB_API_KEY / TMDB_READ_TOKEN in pipeline/.env."
                )
            resp.raise_for_status()
        except (httpx.TimeoutException, httpx.TransportError):
            if attempt == MAX_RETRIES - 1:
                raise
            await asyncio.sleep(1.0 * (2**attempt))

    return None


async def discover_show_ids(
    client: httpx.AsyncClient,
    base_params: dict[str, str],
    limit: int = DEFAULT_SHOW_LIMIT,
    min_votes: int = MIN_VOTE_COUNT,
) -> list[int]:
    """Discover a comprehensive catalog of TV shows across all eras, regions, and genres."""
    seen: set[int] = set()
    ordered_ids: list[int] = []

    def add_results(payload: dict[str, Any] | None) -> int:
        if not payload:
            return 0
        added = 0
        for item in payload.get("results", []):
            sid = item.get("id")
            if isinstance(sid, int) and sid not in seen:
                seen.add(sid)
                ordered_ids.append(sid)
                added += 1
        return added

    sem = asyncio.Semaphore(18)

    async def fetch_discover_page(extra: dict[str, Any], page: int) -> dict[str, Any] | None:
        async with sem:
            return await _get_json(client, "/discover/tv", base_params, {**extra, "page": page})

    async def run_slice(query: dict[str, Any], max_pages: int, target_cap: int) -> None:
        if len(ordered_ids) >= target_cap:
            return
        first = await fetch_discover_page(query, 1)
        add_results(first)
        total_pages = min(500, max_pages, int((first or {}).get("total_pages", 1)))
        batch_size = 25
        for start in range(2, total_pages + 1, batch_size):
            if len(ordered_ids) >= target_cap:
                break
            end = min(total_pages + 1, start + batch_size)
            pages = await asyncio.gather(
                *(fetch_discover_page(query, p) for p in range(start, end))
            )
            for payload in pages:
                add_results(payload)

    # Slice 1: Most widely voted TV shows (backbone across all decades & regions)
    primary_pages = min(450, max(20, (limit // 20) + 30))
    await run_slice(
        {"sort_by": "vote_count.desc", "vote_count.gte": min_votes, "include_adult": "false"},
        max_pages=primary_pages,
        target_cap=int(limit * 0.86),
    )

    # Slice 2: Classic television (1950-1989) so vintage eras are well represented
    await run_slice(
        {
            "sort_by": "vote_count.desc",
            "first_air_date.lte": "1989-12-31",
            "vote_count.gte": max(10, min_votes // 2),
            "include_adult": "false",
        },
        max_pages=35,
        target_cap=int(limit * 0.92),
    )

    # Slice 3: Acclaimed prestige & cult favorites
    await run_slice(
        {
            "sort_by": "vote_average.desc",
            "vote_count.gte": max(40, min_votes),
            "include_adult": "false",
        },
        max_pages=35,
        target_cap=int(limit * 0.96),
    )

    # Slice 4: Recent popular hits (2022+)
    await run_slice(
        {
            "sort_by": "popularity.desc",
            "first_air_date.gte": "2022-01-01",
            "vote_count.gte": max(15, min_votes // 2),
            "include_adult": "false",
        },
        max_pages=35,
        target_cap=limit,
    )

    return ordered_ids[:limit]


def _slim_show_payload(raw: dict[str, Any]) -> dict[str, Any]:
    """Keep only fields needed by the graph pipeline so disk cache stays lean and fast."""
    recs = [
        r["id"]
        for r in (raw.get("recommendations", {}).get("results") or [])
        if isinstance(r.get("id"), int)
    ]
    sims = [
        s["id"]
        for s in (raw.get("similar", {}).get("results") or [])
        if isinstance(s.get("id"), int)
    ]
    keywords_raw = raw.get("keywords", {}).get("results") or []
    keywords = [k["name"] for k in keywords_raw if isinstance(k.get("name"), str)]

    creators = [
        c["name"]
        for c in (raw.get("created_by") or [])
        if isinstance(c.get("name"), str)
    ]
    top_cast = [
        c["name"]
        for c in (raw.get("credits", {}).get("cast") or [])[:6]
        if isinstance(c.get("name"), str)
    ]
    genres = [
        {"id": g["id"], "name": g["name"]}
        for g in (raw.get("genres") or [])
        if isinstance(g.get("id"), int) and isinstance(g.get("name"), str)
    ]
    networks = [
        {"id": n["id"], "name": n["name"]}
        for n in (raw.get("networks") or [])
        if isinstance(n.get("id"), int) and isinstance(n.get("name"), str)
    ]

    return {
        "id": raw["id"],
        "name": raw.get("name") or raw.get("original_name") or f"Show {raw['id']}",
        "original_name": raw.get("original_name") or "",
        "overview": raw.get("overview") or "",
        "first_air_date": raw.get("first_air_date") or "",
        "last_air_date": raw.get("last_air_date") or "",
        "status": raw.get("status") or "",
        "in_production": bool(raw.get("in_production", False)),
        "number_of_seasons": int(raw.get("number_of_seasons") or 0),
        "vote_average": float(raw.get("vote_average") or 0.0),
        "vote_count": int(raw.get("vote_count") or 0),
        "popularity": float(raw.get("popularity") or 0.0),
        "poster_path": raw.get("poster_path") or "",
        "backdrop_path": raw.get("backdrop_path") or "",
        "origin_country": list(raw.get("origin_country") or []),
        "original_language": raw.get("original_language") or "",
        "genres": genres,
        "networks": networks,
        "created_by": creators,
        "top_cast": top_cast,
        "keywords": keywords,
        "recommendations": recs,
        "similar": sims,
        "imdb_id": (raw.get("external_ids") or {}).get("imdb_id") or "",
    }


def _atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp_path, path)


async def fetch_all_shows(
    limit: int = DEFAULT_SHOW_LIMIT,
    min_votes: int = MIN_VOTE_COUNT,
    cache_dir: Path = SHOWS_CACHE_DIR,
) -> list[dict[str, Any]]:
    """Discover and fetch enriched TMDB show records, reusing local cache whenever present."""
    env = load_env()
    headers, base_params = _build_auth(env)
    cache_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.perf_counter()
    limits = httpx.Limits(max_connections=MAX_CONCURRENCY + 10, max_keepalive_connections=MAX_CONCURRENCY)
    async with httpx.AsyncClient(
        headers=headers,
        timeout=REQUEST_TIMEOUT_SECONDS,
        limits=limits,
        http2=False,
    ) as client:
        print(f"[fetch] Discovering up to {limit} TV shows (min_votes={min_votes})...")
        show_ids = await discover_show_ids(client, base_params, limit=limit, min_votes=min_votes)
        print(f"[fetch] Discovered {len(show_ids)} unique show IDs in {time.perf_counter() - t0:.1f}s.")

        missing_ids = [sid for sid in show_ids if not (cache_dir / f"{sid}.json").exists()]
        cached_count = len(show_ids) - len(missing_ids)
        print(f"[fetch] Cached: {cached_count}, to fetch from TMDB: {len(missing_ids)}.")

        if missing_ids:
            sem = asyncio.Semaphore(MAX_CONCURRENCY)
            completed = 0
            failed = 0
            t_fetch = time.perf_counter()

            async def worker(sid: int) -> None:
                nonlocal completed, failed
                async with sem:
                    raw = await _get_json(
                        client,
                        f"/tv/{sid}",
                        base_params,
                        {"append_to_response": "recommendations,similar,keywords,credits,external_ids"},
                    )
                    if raw and isinstance(raw.get("id"), int):
                        _atomic_write_json(cache_dir / f"{sid}.json", _slim_show_payload(raw))
                    else:
                        failed += 1
                    completed += 1
                    if completed % 250 == 0 or completed == len(missing_ids):
                        elapsed = time.perf_counter() - t_fetch
                        rate = completed / max(elapsed, 0.1)
                        print(
                            f"[fetch] {completed}/{len(missing_ids)} fetched "
                            f"({rate:.1f} shows/s, {failed} skipped)"
                        )

            await asyncio.gather(*(worker(sid) for sid in missing_ids))

    shows: list[dict[str, Any]] = []
    for sid in show_ids:
        fpath = cache_dir / f"{sid}.json"
        if fpath.exists():
            shows.append(json.loads(fpath.read_text(encoding="utf-8")))

    print(f"[fetch] Loaded {len(shows)} shows ready for graph building.")
    return shows


def load_cached_shows(cache_dir: Path = SHOWS_CACHE_DIR, limit: int | None = None) -> list[dict[str, Any]]:
    """Load previously cached TMDB shows without making any network requests."""
    if not cache_dir.exists():
        return []
    shows: list[dict[str, Any]] = []
    for fpath in sorted(cache_dir.glob("*.json")):
        try:
            shows.append(json.loads(fpath.read_text(encoding="utf-8")))
        except json.JSONDecodeError:
            continue
    shows.sort(key=lambda s: int(s.get("vote_count") or 0), reverse=True)
    if limit is not None:
        return shows[:limit]
    return shows
