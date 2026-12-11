"""
Scrape apartment sale pins from krisha.kz map AJAX endpoint.

Example:
  python scripts/scrape_krisha_map.py karaganda \\
    --lat 49.799977 --lon 73.125948 --radius-km 30
"""

from __future__ import annotations

import argparse
import json
import math
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "data" / "raw"

UA = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/128.0.0.0 Safari/537.36"
    ),
    "X-Requested-With": "XMLHttpRequest",
    "Accept": "application/json, text/javascript, */*; q=0.01",
}


def bounds_box(lat: float, lon: float, radius_km: float) -> str:
    """north,west,south,east string for krisha map API."""
    dlat = radius_km / 111.0
    dlon = radius_km / (111.0 * max(0.2, math.cos(math.radians(lat))))
    north, south = lat + dlat, lat - dlat
    east, west = lon + dlon, lon - dlon
    return f"{north:.5f},{west:.5f},{south:.5f},{east:.5f}"


def map_url(city_slug: str, bounds: str, page: int) -> str:
    return (
        f"https://krisha.kz/a/ajax-map-list/map/prodazha/kvartiry/{city_slug}/"
        f"?bounds={bounds}&page={page}"
    )


def fetch(url: str, referer: str, tries: int = 6) -> str | None:
    headers = {**UA, "Referer": referer}
    last_err: Exception | None = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=40) as resp:
                return resp.read().decode("utf-8")
        except Exception as exc:  # noqa: BLE001 — retry network/rate limits
            last_err = exc
            code = getattr(exc, "code", None)
            # 468 = krisha soft rate limit
            delay = (18 if code == 468 else 2.0) * (i + 1)
            time.sleep(delay)
    print(f"[WARN] failed {url}: {last_err}")
    return None


def last_page(pager_html: str | None) -> int:
    pages = [int(x) for x in re.findall(r'data-page="(\d+)"', pager_html or "")]
    return max(pages) if pages else 1


def parse_adverts(payload: dict) -> list[dict]:
    ads = payload.get("adverts") or {}
    values = ads.values() if isinstance(ads, dict) else ads
    rows = []
    for a in values:
        m = a.get("map") or {}
        lat, lon = m.get("lat"), m.get("lon")
        if lat is None or lon is None:
            continue
        rows.append(
            {
                "id": a.get("id"),
                "url": f"https://krisha.kz/a/show/{a.get('id')}",
                "title": a.get("title"),
                "price": a.get("price"),
                "area_m2": a.get("square"),
                "rooms": a.get("rooms"),
                "address": a.get("addressTitle"),
                "complex_id": a.get("complexId"),
                "apartment_lat": lat,
                "apartment_lon": lon,
                "coord_level": "Map",
            }
        )
    return rows


def scrape_city(
    city_slug: str,
    lat: float,
    lon: float,
    radius_km: float,
    workers: int,
    max_pages: int | None,
) -> list[dict]:
    bounds = bounds_box(lat, lon, radius_km)
    referer = (
        f"https://krisha.kz/map/prodazha/kvartiry/{city_slug}/"
        f"?zoom=12&lat={lat}&lon={lon}"
    )
    first_url = map_url(city_slug, bounds, 1)
    print(f"[INFO] {city_slug}: bounds={bounds}")
    raw = fetch(first_url, referer)
    if not raw:
        raise SystemExit(f"Could not reach krisha map API for {city_slug}")

    first = json.loads(raw)
    n_pages = last_page(first.get("pager"))
    if max_pages is not None:
        n_pages = min(n_pages, max_pages)
    print(f"[INFO] {city_slug}: scraping {n_pages} map pages ({workers} workers)")

    by_id: dict[int, dict] = {}
    for row in parse_adverts(first):
        by_id[int(row["id"])] = row

    def job(page: int) -> list[dict]:
        body = fetch(map_url(city_slug, bounds, page), referer)
        if not body:
            return []
        return parse_adverts(json.loads(body))

    if n_pages > 1:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = {pool.submit(job, p): p for p in range(2, n_pages + 1)}
            done = 1
            for fut in as_completed(futs):
                page = futs[fut]
                try:
                    rows = fut.result()
                except Exception as exc:  # noqa: BLE001
                    print(f"[WARN] page {page}: {exc}")
                    rows = []
                for row in rows:
                    by_id[int(row["id"])] = row
                done += 1
                if done % 25 == 0 or done == n_pages:
                    print(f"[INFO] pages {done}/{n_pages} · unique ads {len(by_id)}")

    rows = sorted(by_id.values(), key=lambda r: int(r["id"]))
    print(f"[INFO] {city_slug}: kept {len(rows)} unique listings")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", help="krisha city slug, e.g. karaganda")
    parser.add_argument("--lat", type=float, required=True)
    parser.add_argument("--lon", type=float, required=True)
    parser.add_argument(
        "--radius-km",
        type=float,
        default=12.0,
        help="map bounds radius before sector filter (default 12)",
    )
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument(
        "--max-pages",
        type=int,
        default=None,
        help="optional cap for a quick smoke test",
    )
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = scrape_city(
        args.city.lower(),
        args.lat,
        args.lon,
        args.radius_km,
        args.workers,
        args.max_pages,
    )
    out = OUT_DIR / f"{args.city.lower()}_map_listings.json"
    meta = {
        "city": args.city.lower(),
        "center": {"lat": args.lat, "lon": args.lon},
        "bounds_radius_km": args.radius_km,
        "source": f"https://krisha.kz/map/prodazha/kvartiry/{args.city.lower()}/",
        "n_listings": len(rows),
        "listings": rows,
    }
    out.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[INFO] wrote {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
