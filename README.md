# Cheaper side of town — Central Asia

Reproduction of [The European Correspondent’s east–west city rose charts](https://europeancorrespondent.com/en/r/lifes-cheaper-in-the-east) for Central Asia.

**First city:** Astana (sale price per m² from [Krisha.kz Astana Real Estate Dataset](https://github.com/Turarr/Krisha.kz-Astana-Real-Estate-Dataset)).

## Method

1. Keep Address / Complex geocoded listings within 10 km of downtown Astana (Baiterek).
2. Compute sale price per m²; drop 1st/99th percentile outliers.
3. Bin each listing into one of **16 compass sectors**.
4. Colour each sector by **% deviation of sector mean vs city mean** (red = cheaper, blue = costlier).

## Setup

```bash
python -m pip install -r requirements.txt
python scripts/process_cities.py
```

### Live scrape another city (Krisha map API)

```bash
python scripts/scrape_krisha_map.py karaganda --lat 49.799977 --lon 73.125948 --radius-km 12
python scripts/process_cities.py
```

Serve and open the map:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000/viz/](http://localhost:8000/viz/).

Live site (GitHub Pages): [https://witold1.github.io/east-west-property-price/](https://witold1.github.io/east-west-property-price/).

## Layout

| Path | Role |
| --- | --- |
| `data/` | Local only (gitignored): raw scrapes + processed listings |
| `scripts/scrape_krisha_map.py` | Map AJAX scraper (price + lat/lon) |
| `scripts/process_cities.py` | Cleaning + sector aggregation → `viz/data/` |
| `viz/` | HTML / JS / CSS map + bundled viz assets |

Raw and processed listing datasets are **not** in this repo. Place them under `data/` locally, then run the scripts above.

## Next

Almaty, Shymkent, Aktobe (placeholders on the map), then other Central Asian capitals.
