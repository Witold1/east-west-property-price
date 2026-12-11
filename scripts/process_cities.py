"""
Build directional price roses for one or more cities.

Reads:
  - Astana prepared CSV (legacy dataset), and/or
  - raw map scrapes: data/raw/<city>_map_listings.json

Writes:
  - data/processed/cities_sectors.json
  - viz/data/cities_sectors.json
  - per-city cleaned listing CSVs under data/processed/
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from shapely.geometry import Point, mapping, shape
from shapely.ops import orient

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
VIZ_DATA = ROOT / "viz" / "data"
BOUNDARY_DIR = ROOT / "data" / "geo" / "city_boundaries"

# Legacy EC-style circle filter (kept as fallback if a boundary file is missing)
RADIUS_KM = 10.0
N_SECTORS = 16
SECTOR_DEG = 360.0 / N_SECTORS
N_HIST_BINS = 20
ASTANA_ALLOWED_COORD_LEVELS = {"Address", "Complex"}
STUDY_AREA_MODE = "city_polygon"  # "city_polygon" | "radius_km"

DIRECTION_LABELS = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
]

CITY_CONFIG = {
    "almaty": {
        "name": "Almaty",
        "lat": 43.2389,
        "lon": 76.8897,
        "boundary": BOUNDARY_DIR / "almaty_boundary.geojson",
        "osm_relation": 2465058,
        "map_json": RAW_DIR / "almaty_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/almaty/",
    },
    "astana": {
        "name": "Astana",
        "lat": 51.1282,
        "lon": 71.4305,
        "boundary": BOUNDARY_DIR / "astana_boundary.geojson",
        "osm_relation": 3087156,
        # Prefer live map scrape; fall back to the prepared CSV sample if missing.
        "map_json": RAW_DIR / "astana_map_listings.json",
        "csv": ROOT / "data" / "astana_real_estate_dataset.csv",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/astana/",
    },
    "karaganda": {
        "name": "Karaganda",
        "lat": 49.799977,
        "lon": 73.125948,
        "boundary": BOUNDARY_DIR / "karaganda_boundary.geojson",
        "osm_relation": 3386005,
        "map_json": RAW_DIR / "karaganda_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/karaganda/",
    },
    "aktobe": {
        "name": "Aktobe",
        "lat": 50.2833,
        "lon": 57.1667,
        "boundary": BOUNDARY_DIR / "aktobe_boundary.geojson",
        "osm_relation": 14210662,
        "map_json": RAW_DIR / "aktobe_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/aktobe/",
    },
    "shymkent": {
        "name": "Shymkent",
        "lat": 42.3419,
        "lon": 69.5901,
        "boundary": BOUNDARY_DIR / "shymkent_boundary.geojson",
        "osm_relation": 3389772,
        "map_json": RAW_DIR / "shymkent_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/shymkent/",
    },
    # Ranks 6–10 by official 2026 city-population estimates (City Population / ASRK)
    "taraz": {
        "name": "Taraz",
        "lat": 42.9000,
        "lon": 71.3667,
        "boundary": BOUNDARY_DIR / "taraz_boundary.geojson",
        "map_json": RAW_DIR / "taraz_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/taraz/",
    },
    "oskemen": {
        "name": "Oskemen",
        "lat": 49.9483,
        "lon": 82.6286,
        "boundary": BOUNDARY_DIR / "oskemen_boundary.geojson",
        "map_json": RAW_DIR / "ust-kamenogorsk_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/ust-kamenogorsk/",
    },
    "pavlodar": {
        "name": "Pavlodar",
        "lat": 52.2873,
        "lon": 76.9674,
        "boundary": BOUNDARY_DIR / "pavlodar_boundary.geojson",
        "map_json": RAW_DIR / "pavlodar_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/pavlodar/",
    },
    "atyrau": {
        "name": "Atyrau",
        "lat": 47.1167,
        "lon": 51.8833,
        "boundary": BOUNDARY_DIR / "atyrau_boundary.geojson",
        "map_json": RAW_DIR / "atyrau_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/atyrau/",
    },
    "semey": {
        "name": "Semey",
        "lat": 50.4111,
        "lon": 80.2275,
        "boundary": BOUNDARY_DIR / "semey_boundary.geojson",
        "map_json": RAW_DIR / "semei_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/semei/",
    },
    # Ranks 11–16 by official 2026 city-population estimates (City Population / ASRK)
    "aktau": {
        "name": "Aktau",
        "lat": 43.6481,
        "lon": 51.1722,
        "boundary": BOUNDARY_DIR / "aktau_boundary.geojson",
        "map_json": RAW_DIR / "aktau_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/aktau/",
    },
    "kyzylorda": {
        "name": "Kyzylorda",
        "lat": 44.8528,
        "lon": 65.5092,
        "boundary": BOUNDARY_DIR / "kyzylorda_boundary.geojson",
        "map_json": RAW_DIR / "kyzylorda_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/kyzylorda/",
    },
    "kostanay": {
        "name": "Kostanay",
        "lat": 53.2144,
        "lon": 63.6246,
        "boundary": BOUNDARY_DIR / "kostanay_boundary.geojson",
        "map_json": RAW_DIR / "kostanay_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/kostanay/",
    },
    "oral": {
        "name": "Oral",
        "lat": 51.2333,
        "lon": 51.3667,
        "boundary": BOUNDARY_DIR / "oral_boundary.geojson",
        "map_json": RAW_DIR / "uralsk_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/uralsk/",
    },
    "turkestan": {
        "name": "Turkestan",
        "lat": 43.2973,
        "lon": 68.2518,
        "boundary": BOUNDARY_DIR / "turkestan_boundary.geojson",
        "map_json": RAW_DIR / "turkestan_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/turkestan/",
    },
    "petropavl": {
        "name": "Petropavl",
        "lat": 54.8667,
        "lon": 69.15,
        "boundary": BOUNDARY_DIR / "petropavl_boundary.geojson",
        "map_json": RAW_DIR / "petropavlovsk_map_listings.json",
        "source_label": "krisha.kz map API (live scrape)",
        "source_url": "https://krisha.kz/map/prodazha/kvartiry/petropavlovsk/",
    },
}


def load_boundary(path: Path):
    feat = json.loads(path.read_text(encoding="utf-8"))
    geom = feat["geometry"] if feat.get("type") == "Feature" else feat
    return shape(geom)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    φ1, φ2 = math.radians(lat1), math.radians(lat2)
    Δλ = math.radians(lon2 - lon1)
    y = math.sin(Δλ) * math.cos(φ2)
    x = math.cos(φ1) * math.sin(φ2) - math.sin(φ1) * math.cos(φ2) * math.cos(Δλ)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def sector_index(bearing: float) -> int:
    shifted = (bearing + SECTOR_DEG / 2) % 360.0
    return int(shifted // SECTOR_DEG)


def prepare_frame(df: pd.DataFrame, centre: dict, boundary=None) -> pd.DataFrame:
    df = df.copy()
    df["price"] = pd.to_numeric(df["price"], errors="coerce")
    df["area_m2"] = pd.to_numeric(df["area_m2"], errors="coerce")
    df["apartment_lat"] = pd.to_numeric(df["apartment_lat"], errors="coerce")
    df["apartment_lon"] = pd.to_numeric(df["apartment_lon"], errors="coerce")
    df = df.dropna(subset=["price", "area_m2", "apartment_lat", "apartment_lon"])
    df = df[(df["price"] > 0) & (df["area_m2"] > 0)]
    df["price_per_m2"] = df["price"] / df["area_m2"]

    lo, hi = df["price_per_m2"].quantile([0.01, 0.99])
    df = df[(df["price_per_m2"] >= lo) & (df["price_per_m2"] <= hi)]

    df["distance_km"] = [
        haversine_km(centre["lat"], centre["lon"], lat, lon)
        for lat, lon in zip(df["apartment_lat"], df["apartment_lon"])
    ]

    if boundary is not None:
        mask = [
            boundary.contains(Point(lon, lat))
            for lat, lon in zip(df["apartment_lat"], df["apartment_lon"])
        ]
        df = df[mask].copy()
    else:
        df = df[df["distance_km"] <= RADIUS_KM].copy()

    df["bearing_deg"] = [
        bearing_deg(centre["lat"], centre["lon"], lat, lon)
        for lat, lon in zip(df["apartment_lat"], df["apartment_lon"])
    ]
    df["sector"] = df["bearing_deg"].map(sector_index)
    df["direction"] = df["sector"].map(lambda i: DIRECTION_LABELS[i])
    return df.reset_index(drop=True)


def load_astana(cfg: dict, boundary=None) -> pd.DataFrame:
    df = pd.read_csv(cfg["csv"])
    df = df.rename(columns={"Год постройки": "year_of_construction"})
    df = df[df["coord_level"].isin(ASTANA_ALLOWED_COORD_LEVELS)]
    return prepare_frame(
        df,
        {"lat": cfg["lat"], "lon": cfg["lon"]},
        boundary=boundary,
    )


def load_map_json(cfg: dict, boundary=None) -> pd.DataFrame:
    path: Path = cfg["map_json"]
    if not path.exists():
        raise FileNotFoundError(f"Missing scrape file: {path}")
    payload = json.loads(path.read_text(encoding="utf-8"))
    df = pd.DataFrame(payload["listings"])
    return prepare_frame(df, {"lat": cfg["lat"], "lon": cfg["lon"]}, boundary=boundary)


def aggregate_city(city_id: str, cfg: dict, df: pd.DataFrame) -> dict:
    city_mean = float(df["price_per_m2"].mean())
    city_median = float(df["price_per_m2"].median())
    city_std = float(df["price_per_m2"].std(ddof=1)) if len(df) > 1 else 0.0

    sectors = []
    for i, label in enumerate(DIRECTION_LABELS):
        part = df[df["sector"] == i]
        rest = df[df["sector"] != i]
        n = int(len(part))
        if n == 0:
            mean_ppm2 = median_ppm2 = std_ppm2 = pct_vs_mean = pct_vs_median = None
            rest_mean = rest_median = None
        else:
            mean_ppm2 = float(part["price_per_m2"].mean())
            median_ppm2 = float(part["price_per_m2"].median())
            std_ppm2 = float(part["price_per_m2"].std(ddof=1)) if n > 1 else 0.0
            # Compare to the rest of the city so this sector is not in the baseline twice.
            if len(rest) == 0:
                rest_mean = rest_median = pct_vs_mean = pct_vs_median = None
            else:
                rest_mean = float(rest["price_per_m2"].mean())
                rest_median = float(rest["price_per_m2"].median())
                pct_vs_mean = (mean_ppm2 / rest_mean - 1.0) * 100.0 if rest_mean else None
                pct_vs_median = (
                    (median_ppm2 / rest_median - 1.0) * 100.0 if rest_median else None
                )

        compass_mid = i * SECTOR_DEG
        sectors.append(
            {
                "sector": i,
                "direction": label,
                "compass_mid_deg": compass_mid,
                "n": n,
                "mean_price_per_m2": mean_ppm2,
                "median_price_per_m2": median_ppm2,
                "std_price_per_m2": std_ppm2,
                "rest_mean_price_per_m2": rest_mean,
                "rest_median_price_per_m2": rest_median,
                # Kept name for viz compatibility; value is vs rest-of-city mean.
                "pct_vs_city_mean": pct_vs_mean,
                "pct_vs_city_median": pct_vs_median,
            }
        )

    east_mask = df["sector"].isin({4, 5, 6})
    west_mask = df["sector"].isin({12, 13, 14})
    east = df.loc[east_mask, "price_per_m2"]
    west = df.loc[west_mask, "price_per_m2"]
    rest_of_east = df.loc[~east_mask, "price_per_m2"]
    rest_of_west = df.loc[~west_mask, "price_per_m2"]

    hist_counts, hist_edges = np.histogram(
        df["price_per_m2"].to_numpy(dtype=float), bins=N_HIST_BINS
    )

    return {
        "id": city_id,
        "city": cfg["name"],
        "center": {"lat": cfg["lat"], "lon": cfg["lon"]},
        "study_area": STUDY_AREA_MODE,
        "radius_km": None if STUDY_AREA_MODE == "city_polygon" else RADIUS_KM,
        "osm_relation": cfg.get("osm_relation"),
        "n_sectors": N_SECTORS,
        "n_listings": int(len(df)),
        "city_mean_price_per_m2": city_mean,
        "city_median_price_per_m2": city_median,
        "city_std_price_per_m2": city_std,
        "price_histogram": {
            "counts": [int(c) for c in hist_counts],
            "edges": [float(e) for e in hist_edges],
        },
        "metric": "sale_price_per_m2_kzt",
        "currency": "KZT",
        "east_vs_west": {
            "east_mean": float(east.mean()) if len(east) else None,
            "west_mean": float(west.mean()) if len(west) else None,
            "east_pct_vs_city": (
                (float(east.mean()) / float(rest_of_east.mean()) - 1.0) * 100.0
                if len(east) and len(rest_of_east)
                else None
            ),
            "west_pct_vs_city": (
                (float(west.mean()) / float(rest_of_west.mean()) - 1.0) * 100.0
                if len(west) and len(rest_of_west)
                else None
            ),
            "east_cheaper_than_west": (
                bool(east.mean() < west.mean()) if len(east) and len(west) else None
            ),
        },
        "sectors": sectors,
        "source": {
            "label": cfg["source_label"],
            "url": cfg["source_url"],
        },
    }


def main() -> None:
    PROCESSED.mkdir(parents=True, exist_ok=True)
    VIZ_DATA.mkdir(parents=True, exist_ok=True)

    cities = []
    study_areas = {"study_area": STUDY_AREA_MODE, "cities": {}}
    viz_boundaries = {"type": "FeatureCollection", "features": []}

    for city_id, cfg in CITY_CONFIG.items():
        boundary = None
        boundary_feat = None
        boundary_path = cfg.get("boundary")
        if STUDY_AREA_MODE == "city_polygon" and boundary_path and Path(boundary_path).exists():
            boundary_feat = json.loads(Path(boundary_path).read_text(encoding="utf-8"))
            # RFC7946 / MapLibre: CCW exteriors. Thumbs fit a planar bbox, so winding is safe.
            boundary = orient(shape(boundary_feat["geometry"]), sign=1.0)
            boundary_feat = {
                **boundary_feat,
                "geometry": mapping(boundary),
            }
            viz_boundaries["features"].append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": city_id,
                        "name": cfg["name"],
                        "osm_relation": cfg.get("osm_relation"),
                    },
                    "geometry": boundary_feat["geometry"],
                }
            )
        elif STUDY_AREA_MODE == "city_polygon":
            print(f"[WARN] {city_id}: missing boundary, falling back to {RADIUS_KM} km radius")

        try:
            map_path = cfg.get("map_json")
            if map_path and Path(map_path).exists():
                df = load_map_json(cfg, boundary=boundary)
                if city_id == "astana":
                    cfg = {
                        **cfg,
                        "source_label": "krisha.kz map API (live scrape)",
                        "source_url": "https://krisha.kz/map/prodazha/kvartiry/astana/",
                    }
            elif "csv" in cfg:
                df = load_astana(cfg, boundary=boundary)
                if city_id == "astana":
                    cfg = {
                        **cfg,
                        "source_label": "Turarr/Krisha.kz-Astana-Real-Estate-Dataset",
                        "source_url": "https://github.com/Turarr/Krisha.kz-Astana-Real-Estate-Dataset",
                    }
            else:
                df = load_map_json(cfg, boundary=boundary)
        except FileNotFoundError as exc:
            print(f"[SKIP] {city_id}: {exc}")
            continue

        payload = aggregate_city(city_id, cfg, df)
        cities.append(payload)

        keep = [
            c
            for c in [
                "url",
                "id",
                "price",
                "area_m2",
                "price_per_m2",
                "address",
                "apartment_lat",
                "apartment_lon",
                "coord_level",
                "distance_km",
                "bearing_deg",
                "sector",
                "direction",
            ]
            if c in df.columns
        ]
        out_csv = PROCESSED / f"{city_id}_listings_clean.csv"
        df[keep].to_csv(out_csv, index=False)

        study_areas["cities"][city_id] = {
            "center": [cfg["lon"], cfg["lat"]],
            "n_points": int(len(df)),
            "boundary": boundary_feat["geometry"] if boundary_feat else None,
            "points": [
                {
                    "lon": round(float(lon), 5),
                    "lat": round(float(lat), 5),
                    "ppm2": round(float(ppm2), 1),
                }
                for lon, lat, ppm2 in zip(
                    df["apartment_lon"], df["apartment_lat"], df["price_per_m2"]
                )
            ],
        }

        ew = payload["east_vs_west"]
        print(
            f"[OK] {payload['city']}: n={payload['n_listings']} "
            f"mean={payload['city_mean_price_per_m2']:,.0f} "
            f"E {ew['east_pct_vs_city']:+.1f}% / W {ew['west_pct_vs_city']:+.1f}%"
        )
        print(f"     wrote {out_csv.relative_to(ROOT)}")

    bundle = {
        "study_area": STUDY_AREA_MODE,
        "radius_km": None if STUDY_AREA_MODE == "city_polygon" else RADIUS_KM,
        "n_sectors": N_SECTORS,
        "cities": cities,
    }
    text = json.dumps(bundle, ensure_ascii=False, indent=2)
    (PROCESSED / "cities_sectors.json").write_text(text, encoding="utf-8")
    (VIZ_DATA / "cities_sectors.json").write_text(text, encoding="utf-8")
    (VIZ_DATA / "study_areas.json").write_text(
        json.dumps(study_areas, separators=(",", ":")), encoding="utf-8"
    )
    (VIZ_DATA / "city_boundaries.geojson").write_text(
        json.dumps(viz_boundaries, separators=(",", ":")), encoding="utf-8"
    )
    # Keep Astana-only file for backwards compatibility if present
    for c in cities:
        if c["id"] == "astana":
            (PROCESSED / "astana_sectors.json").write_text(
                json.dumps(c, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            (VIZ_DATA / "astana_sectors.json").write_text(
                json.dumps(c, ensure_ascii=False, indent=2), encoding="utf-8"
            )
    print(f"[OK] wrote viz/data/cities_sectors.json ({len(cities)} cities)")
    print(f"[OK] wrote viz/data/study_areas.json + city_boundaries.geojson")


if __name__ == "__main__":
    main()
