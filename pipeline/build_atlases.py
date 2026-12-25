"""Download TMDB w92 posters locally and pack them into cluster-ordered WebP sprite atlases."""

from __future__ import annotations

import asyncio
import json
import os
import time
from io import BytesIO
from pathlib import Path
from typing import Any

import httpx
from PIL import Image

from pipeline.config import (
    ATLAS_COLS,
    ATLAS_ROWS,
    ATLAS_TILE_H,
    ATLAS_TILE_W,
    ATLAS_WEBP_QUALITY,
    POSTER_CONCURRENCY,
    POSTERS_CACHE_DIR,
    REQUEST_TIMEOUT_SECONDS,
    TMDB_IMG_W92_BASE,
    WEB_POSTERS_DIR,
)


def _poster_cache_path(show_id: int, cache_dir: Path) -> Path:
    return cache_dir / f"{show_id}.jpg"


async def download_missing_posters(
    shows: list[dict[str, Any]],
    cache_dir: Path = POSTERS_CACHE_DIR,
) -> int:
    """Download w92 posters concurrently for all shows that have poster_path and are not cached."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    todo: list[tuple[int, str]] = []
    for s in shows:
        sid = int(s["id"])
        pp = (s.get("poster_path") or "").strip()
        if not pp:
            continue
        if not _poster_cache_path(sid, cache_dir).exists():
            todo.append((sid, pp))

    cached_count = sum(1 for s in shows if _poster_cache_path(int(s["id"]), cache_dir).exists())
    print(f"[posters] Cached thumbnails: {cached_count}, to download: {len(todo)}.")
    if not todo:
        return cached_count

    sem = asyncio.Semaphore(POSTER_CONCURRENCY)
    completed = 0
    ok_count = 0
    t0 = time.perf_counter()

    limits = httpx.Limits(max_connections=POSTER_CONCURRENCY + 10, max_keepalive_connections=POSTER_CONCURRENCY)
    async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS, limits=limits, http2=False) as client:
        async def fetch_one(sid: int, poster_path: str) -> None:
            nonlocal completed, ok_count
            url = f"{TMDB_IMG_W92_BASE}{poster_path}"
            async with sem:
                for attempt in range(3):
                    try:
                        resp = await client.get(url)
                        if resp.status_code == 200 and len(resp.content) > 200:
                            dst = _poster_cache_path(sid, cache_dir)
                            tmp = dst.with_suffix(".jpg.tmp")
                            tmp.write_bytes(resp.content)
                            os.replace(tmp, dst)
                            ok_count += 1
                            break
                        if resp.status_code == 404:
                            break
                        if resp.status_code == 429:
                            await asyncio.sleep(1.0 * (attempt + 1))
                            continue
                    except (httpx.TimeoutException, httpx.TransportError):
                        await asyncio.sleep(0.5 * (attempt + 1))
                completed += 1
                if completed % 400 == 0 or completed == len(todo):
                    elapsed = time.perf_counter() - t0
                    rate = completed / max(elapsed, 0.1)
                    print(f"[posters] {completed}/{len(todo)} downloaded ({rate:.1f}/s, {ok_count} ok)")

        await asyncio.gather(*(fetch_one(sid, pp) for sid, pp in todo))

    return cached_count + ok_count


def pack_poster_atlases(
    shows: list[dict[str, Any]],
    node_to_cluster: dict[int, int],
    cache_dir: Path = POSTERS_CACHE_DIR,
    output_dir: Path = WEB_POSTERS_DIR,
) -> tuple[dict[int, list[int]], dict[str, Any]]:
    """Pack cached posters ordered by cluster into 16x16 WebP sprite sheets for instant loading."""
    output_dir.mkdir(parents=True, exist_ok=True)

    # Group shows by neighborhood so zooming into any area only loads 1-2 atlases
    votes_by_id = {int(s["id"]): int(s.get("vote_count") or 0) for s in shows}
    eligible: list[int] = [
        int(s["id"])
        for s in shows
        if _poster_cache_path(int(s["id"]), cache_dir).exists()
    ]
    eligible.sort(key=lambda sid: (node_to_cluster.get(sid, 999), -votes_by_id.get(sid, 0)))

    per_atlas = ATLAS_COLS * ATLAS_ROWS
    atlas_index_path = output_dir / "atlas_index.json"

    # Fast reuse: if the exact same ordered poster set is already packed on disk, skip re-encoding!
    if atlas_index_path.exists():
        try:
            cached = json.loads(atlas_index_path.read_text(encoding="utf-8"))
            cached_map = {int(k): v for k, v in cached.get("map", {}).items()}
            cached_meta = cached.get("meta", {})
            expected_files = [output_dir / f"atlas_{i}.webp" for i in range(int(cached_meta.get("count", 0)))]
            if (
                set(cached_map.keys()) == set(eligible)
                and expected_files
                and all(f.exists() for f in expected_files)
            ):
                print(
                    f"[posters] Reusing {len(cached_map)} packed posters across "
                    f"{cached_meta['count']} existing WebP atlases."
                )
                return cached_map, cached_meta
        except Exception:
            pass

    # Remove stale atlas files from previous runs
    for old_file in output_dir.glob("atlas_*.webp"):
        old_file.unlink(missing_ok=True)

    atlas_map: dict[int, list[int]] = {}
    atlas_count = 0
    total_bytes = 0

    for chunk_start in range(0, len(eligible), per_atlas):
        chunk = eligible[chunk_start : chunk_start + per_atlas]
        rows_needed = max(1, (len(chunk) + ATLAS_COLS - 1) // ATLAS_COLS)
        sheet_w = ATLAS_COLS * ATLAS_TILE_W
        sheet_h = rows_needed * ATLAS_TILE_H
        sheet = Image.new("RGB", (sheet_w, sheet_h), (15, 20, 32))

        placed = 0
        for sid in chunk:
            p_path = _poster_cache_path(sid, cache_dir)
            try:
                raw_bytes = p_path.read_bytes()
                with Image.open(BytesIO(raw_bytes)) as img:
                    tile = img.convert("RGB").resize((ATLAS_TILE_W, ATLAS_TILE_H), Image.Resampling.LANCZOS)
                col = placed % ATLAS_COLS
                row = placed // ATLAS_COLS
                sheet.paste(tile, (col * ATLAS_TILE_W, row * ATLAS_TILE_H))
                atlas_map[sid] = [atlas_count, col, row]
                placed += 1
            except Exception:
                continue

        if placed > 0:
            out_path = output_dir / f"atlas_{atlas_count}.webp"
            sheet.save(out_path, format="WEBP", quality=ATLAS_WEBP_QUALITY, method=4)
            total_bytes += out_path.stat().st_size
            atlas_count += 1

    atlas_meta = {
        "count": atlas_count,
        "tileW": ATLAS_TILE_W,
        "tileH": ATLAS_TILE_H,
        "cols": ATLAS_COLS,
        "rows": ATLAS_ROWS,
    }
    atlas_index_path.write_text(
        json.dumps({"meta": atlas_meta, "map": {str(k): v for k, v in atlas_map.items()}}, separators=(",", ":")),
        encoding="utf-8",
    )
    print(
        f"[posters] Packed {len(atlas_map)} posters into {atlas_count} WebP atlases "
        f"({total_bytes / (1024 * 1024):.1f} MB total) in {output_dir}."
    )
    return atlas_map, atlas_meta


def build_local_poster_atlases(
    shows: list[dict[str, Any]],
    node_to_cluster: dict[int, int],
    cache_dir: Path = POSTERS_CACHE_DIR,
    output_dir: Path = WEB_POSTERS_DIR,
) -> tuple[dict[int, list[int]], dict[str, Any]]:
    """Download missing thumbnails and pack all available posters into WebP atlases."""
    asyncio.run(download_missing_posters(shows, cache_dir=cache_dir))
    return pack_poster_atlases(shows, node_to_cluster, cache_dir=cache_dir, output_dir=output_dir)
