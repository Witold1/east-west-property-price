"""Fetch city-scale OSM polygons via Nominatim for study-area filters."""

from __future__ import annotations

import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "geo" / "city_boundaries"
UA = {"User-Agent": "east-west-property-price/1.0 (research viz)"}

CITIES = [
    ("aktau", "Aktau, Kazakhstan"),
    ("kyzylorda", "Kyzylorda, Kazakhstan"),
    ("kostanay", "Kostanay, Kazakhstan"),
    ("oral", "Oral, West Kazakhstan, Kazakhstan"),
    ("turkestan", "Turkistan, Kazakhstan"),
    ("petropavl", "Petropavl, Kazakhstan"),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for cid, q in CITIES:
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": q, "format": "json", "polygon_geojson": 1, "limit": 3}
        )
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode())
        except Exception as exc:  # noqa: BLE001
            print(cid, "FETCH_ERR", exc)
            time.sleep(1.2)
            continue

        best = None
        for hit in data:
            south, north, west, east = map(float, hit["boundingbox"])
            dlat, dlon = north - south, east - west
            print(
                cid,
                hit.get("osm_type"),
                hit.get("osm_id"),
                hit.get("type"),
                "dlat",
                round(dlat, 3),
                "dlon",
                round(dlon, 3),
            )
            if (
                hit.get("geojson")
                and 0.04 < dlat < 0.7
                and 0.04 < dlon < 0.7
                and best is None
            ):
                best = hit

        if best:
            feat = {
                "type": "Feature",
                "properties": {
                    "name": best.get("name") or cid,
                    "osm_type": best.get("osm_type"),
                    "osm_id": best.get("osm_id"),
                },
                "geometry": best["geojson"],
            }
            (OUT / f"{cid}_boundary.geojson").write_text(
                json.dumps(feat, ensure_ascii=False), encoding="utf-8"
            )
            print(" SAVED", cid)
        else:
            print(" SKIP boundary", cid)
        time.sleep(1.2)


if __name__ == "__main__":
    main()
