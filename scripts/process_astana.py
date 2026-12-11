"""
Aggregate Astana sale listings into 16 directional sectors.

Mirrors the Lepetit / European Correspondent method:
price per m² vs city average, within a radius of the city centre,
binned by bearing into 16 equal wedges.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW_CSV = ROOT / "data" / "astana_real_estate_dataset.csv"
OUT_JSON = ROOT / "data" / "processed" / "astana_sectors.json"
OUT_VIZ_JSON = ROOT / "viz" / "data" / "astana_sectors.json"
OUT_LISTINGS = ROOT / "data" / "processed" / "astana_listings_clean.csv"

# Approximate city centre (Baiterek / downtown Astana)
CITY_CENTER = {"lat": 51.1282, "lon": 71.4305, "name": "Astana"}
RADIUS_KM = 10.0
N_SECTORS = 16
SECTOR_DEG = 360.0 / N_SECTORS

# Prefer listing-level geocodes; district centroids smear directions.
ALLOWED_COORD_LEVELS = {"Address", "Complex"}

# Direction labels matching compass rose (sector 0 = N, then clockwise)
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


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Initial bearing from centre → listing, degrees clockwise from north [0, 360)."""
    φ1, φ2 = math.radians(lat1), math.radians(lat2)
    Δλ = math.radians(lon2 - lon1)
    y = math.sin(Δλ) * math.cos(φ2)
    x = math.cos(φ1) * math.sin(φ2) - math.sin(φ1) * math.cos(φ2) * math.cos(Δλ)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def sector_index(bearing: float) -> int:
    # Centre each wedge on the cardinal (N = sector 0 spans −11.25° … +11.25°)
    shifted = (bearing + SECTOR_DEG / 2) % 360.0
    return int(shifted // SECTOR_DEG)


def load_and_clean(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path)
    df = df.rename(columns={"Год постройки": "year_of_construction"})

    df["price"] = pd.to_numeric(df["price"], errors="coerce")
    df["area_m2"] = pd.to_numeric(df["area_m2"], errors="coerce")
    df["apartment_lat"] = pd.to_numeric(df["apartment_lat"], errors="coerce")
    df["apartment_lon"] = pd.to_numeric(df["apartment_lon"], errors="coerce")

    df = df.dropna(subset=["price", "area_m2", "apartment_lat", "apartment_lon"])
    df = df[(df["price"] > 0) & (df["area_m2"] > 0)]
    df = df[df["coord_level"].isin(ALLOWED_COORD_LEVELS)]

    df["price_per_m2"] = df["price"] / df["area_m2"]

    # Drop extreme price/m² outliers (1st–99th percentile)
    lo, hi = df["price_per_m2"].quantile([0.01, 0.99])
    df = df[(df["price_per_m2"] >= lo) & (df["price_per_m2"] <= hi)]

    centre = CITY_CENTER
    df["distance_km"] = [
        haversine_km(centre["lat"], centre["lon"], lat, lon)
        for lat, lon in zip(df["apartment_lat"], df["apartment_lon"])
    ]
    df = df[df["distance_km"] <= RADIUS_KM].copy()

    df["bearing_deg"] = [
        bearing_deg(centre["lat"], centre["lon"], lat, lon)
        for lat, lon in zip(df["apartment_lat"], df["apartment_lon"])
    ]
    df["sector"] = df["bearing_deg"].map(sector_index)
    df["direction"] = df["sector"].map(lambda i: DIRECTION_LABELS[i])

    return df.reset_index(drop=True)


def aggregate_sectors(df: pd.DataFrame) -> dict:
    city_mean = float(df["price_per_m2"].mean())
    city_median = float(df["price_per_m2"].median())

    rows = []
    for i, label in enumerate(DIRECTION_LABELS):
        part = df[df["sector"] == i]
        n = int(len(part))
        if n == 0:
            mean_ppm2 = None
            median_ppm2 = None
            pct_vs_mean = None
            pct_vs_median = None
        else:
            mean_ppm2 = float(part["price_per_m2"].mean())
            median_ppm2 = float(part["price_per_m2"].median())
            pct_vs_mean = (mean_ppm2 / city_mean - 1.0) * 100.0
            pct_vs_median = (median_ppm2 / city_median - 1.0) * 100.0

        # Angle of wedge centre in SVG polar coords (0° = east, CCW).
        # Compass: 0° = north, clockwise → convert for drawing.
        compass_mid = i * SECTOR_DEG  # N=0, E=90, …
        svg_mid = (90.0 - compass_mid) % 360.0

        rows.append(
            {
                "sector": i,
                "direction": label,
                "compass_mid_deg": compass_mid,
                "svg_mid_deg": svg_mid,
                "start_deg": (compass_mid - SECTOR_DEG / 2) % 360.0,
                "end_deg": (compass_mid + SECTOR_DEG / 2) % 360.0,
                "n": n,
                "mean_price_per_m2": mean_ppm2,
                "median_price_per_m2": median_ppm2,
                "pct_vs_city_mean": pct_vs_mean,
                "pct_vs_city_median": pct_vs_median,
            }
        )

    east_sectors = {4, 5, 6}  # E, ESE, SE
    west_sectors = {12, 13, 14}  # W, WNW, NW
    east = df[df["sector"].isin(east_sectors)]["price_per_m2"]
    west = df[df["sector"].isin(west_sectors)]["price_per_m2"]

    summary = {
        "city": CITY_CENTER["name"],
        "center": {"lat": CITY_CENTER["lat"], "lon": CITY_CENTER["lon"]},
        "radius_km": RADIUS_KM,
        "n_sectors": N_SECTORS,
        "coord_levels_used": sorted(ALLOWED_COORD_LEVELS),
        "n_listings": int(len(df)),
        "city_mean_price_per_m2": city_mean,
        "city_median_price_per_m2": city_median,
        "metric": "sale_price_per_m2_kzt",
        "currency": "KZT",
        "east_vs_west": {
            "east_mean": float(east.mean()) if len(east) else None,
            "west_mean": float(west.mean()) if len(west) else None,
            "east_pct_vs_city": (
                (float(east.mean()) / city_mean - 1.0) * 100.0 if len(east) else None
            ),
            "west_pct_vs_city": (
                (float(west.mean()) / city_mean - 1.0) * 100.0 if len(west) else None
            ),
            "east_cheaper_than_west": (
                bool(east.mean() < west.mean()) if len(east) and len(west) else None
            ),
        },
        "sectors": rows,
        "source": {
            "dataset": "Turarr/Krisha.kz-Astana-Real-Estate-Dataset",
            "url": "https://github.com/Turarr/Krisha.kz-Astana-Real-Estate-Dataset",
            "method_note": (
                "Sale price per m² (not rent). Listings within "
                f"{RADIUS_KM:g} km of city centre, Address/Complex geocodes only. "
                "Sector colour = % deviation of sector mean vs city mean."
            ),
        },
    }
    return summary


def main() -> None:
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    df = load_and_clean(RAW_CSV)
    payload = aggregate_sectors(df)

    keep_cols = [
        "url",
        "price",
        "area_m2",
        "price_per_m2",
        "district",
        "address",
        "apartment_lat",
        "apartment_lon",
        "coord_level",
        "distance_km",
        "bearing_deg",
        "sector",
        "direction",
    ]
    df[keep_cols].to_csv(OUT_LISTINGS, index=False)

    text = json.dumps(payload, ensure_ascii=False, indent=2)
    OUT_JSON.write_text(text, encoding="utf-8")
    OUT_VIZ_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_VIZ_JSON.write_text(text, encoding="utf-8")

    print(f"Listings kept: {payload['n_listings']}")
    print(f"City mean KZT/m²: {payload['city_mean_price_per_m2']:,.0f}")
    ew = payload["east_vs_west"]
    print(
        f"East vs west (% vs city): "
        f"E {ew['east_pct_vs_city']:+.1f}% / W {ew['west_pct_vs_city']:+.1f}%"
    )
    print(f"Wrote {OUT_JSON.relative_to(ROOT)}")
    print(f"Wrote {OUT_VIZ_JSON.relative_to(ROOT)}")
    print(f"Wrote {OUT_LISTINGS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
