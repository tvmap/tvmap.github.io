"""Configuration constants and lightweight .env loading for TVMap pipeline."""

from __future__ import annotations

import os
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT_DIR = PIPELINE_DIR.parent
CACHE_DIR = PIPELINE_DIR / "cache"
SHOWS_CACHE_DIR = CACHE_DIR / "shows"
POSTERS_CACHE_DIR = CACHE_DIR / "posters_w92"
WEB_DATA_DIR = ROOT_DIR / "web" / "public" / "data"
WEB_POSTERS_DIR = ROOT_DIR / "web" / "public" / "posters"
CLUSTER_LABELS_FILE = PIPELINE_DIR / "cluster_labels.json"

# TMDB API configuration
TMDB_BASE_URL = "https://api.themoviedb.org/3"
TMDB_IMG_W92_BASE = "https://image.tmdb.org/t/p/w92"
DEFAULT_SHOW_LIMIT = 8000
MIN_VOTE_COUNT = 20
MAX_CONCURRENCY = 30
POSTER_CONCURRENCY = 55
REQUEST_TIMEOUT_SECONDS = 25.0
MAX_RETRIES = 5

# Poster WebP atlas settings (16 x 16 = 256 posters per sprite sheet)
ATLAS_TILE_W = 92
ATLAS_TILE_H = 138
ATLAS_COLS = 16
ATLAS_ROWS = 16
ATLAS_WEBP_QUALITY = 80

# Hybrid graph construction hyperparameters
REC_WEIGHT = 0.72
KW_CREATOR_WEIGHT = 0.18
SIMILAR_WEIGHT = 0.10

REC_RANK_DECAY = 0.12
SIM_RANK_DECAY = 0.15
MUTUAL_BONUS = 1.6
HUB_DAMPING_EXP = 0.25
TOP_K_EDGES = 10
MIN_KW_SIMILARITY = 0.15
KW_BRIDGE_TOP_K = 4

# Multi-level modularity clustering (Louvain)
LOUVAIN_RESOLUTION = 1.25
MIN_CLUSTER_SIZE = 25
RANDOM_SEED = 42

# 24 perceptually distinct cosmic accents tuned for dark (#090b10) backgrounds
CLUSTER_PALETTE = [
    "#f97316",  # solar orange
    "#38bdf8",  # sky cyan
    "#a855f7",  # electric violet
    "#22c55e",  # emerald
    "#f43f5e",  # rose crimson
    "#eab308",  # amber gold
    "#14b8a6",  # teal
    "#ec4899",  # magenta pink
    "#6366f1",  # indigo
    "#84cc16",  # lime
    "#fb7185",  # coral
    "#06b6d4",  # cyan
    "#c084fc",  # lavender
    "#f59e0b",  # warm marigold
    "#10b981",  # mint jade
    "#60a5fa",  # periwinkle blue
    "#e879f9",  # orchid
    "#fb923c",  # tangerine
    "#2dd4bf",  # aqua
    "#facc15",  # sunflower
    "#818cf8",  # soft cobalt
    "#4ade80",  # spring green
    "#fda4af",  # blush
    "#93c5fd",  # ice blue
]

# Generic keywords to ignore when auto-generating cluster names or theme filter chips
GENERIC_KEYWORDS = {
    "based on novel or book",
    "based on comic",
    "based on manga",
    "based on webtoon",
    "based on young adult novel",
    "based on true story",
    "miniseries",
    "tv series",
    "television",
    "sequel",
    "remake",
    "reboot",
    "limited series",
    "spin off",
    "woman director",
    "duringcreditsstinger",
    "aftercreditsstinger",
    "new york city",
    "los angeles, california",
    "london, england",
    "california",
    "tokyo, japan",
    "seoul, south korea",
    "friendship",
    "love",
    "family",
    "relationship",
    "relationships",
    "male protagonist",
    "female protagonist",
    "anime",
    "cartoon",
    "live action",
    "drama",
    "comedy",
    "series",
    "show",
}


def load_env(env_path: Path | None = None) -> dict[str, str]:
    """Load key=value pairs from pipeline/.env into a dict without mutating secrets in logs."""
    path = env_path or (PIPELINE_DIR / ".env")
    loaded: dict[str, str] = {}
    if path.exists():
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and val:
                loaded[key] = val

    for key in ("TMDB_API_KEY", "TMDB_READ_TOKEN"):
        env_val = os.environ.get(key, "").strip()
        if env_val:
            loaded[key] = env_val

    return loaded
