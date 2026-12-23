# Cheaper side of town?

![Website](https://img.shields.io/badge/Website-live-22863a?style=flat-square)
<br>
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=222)  
<br>
![Python](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)
![pandas](https://img.shields.io/badge/Prep-pandas%20%2B%20numpy-150458?style=flat-square&logo=pandas&logoColor=white)
![JSON](https://img.shields.io/badge/Data-JSON-000000?style=flat-square)  
<br>
![Status](https://img.shields.io/badge/Status-public-green?style=flat-square)
![AI Assistance](https://img.shields.io/badge/AI--Assistance-high-informational?style=flat-square)

## Preview

<p align="center">
  <img src="preview.jpeg" width="500" alt="Project preview. Cheaper side of town?">
</p>

Inspired by [The European Correspondent’s "Life is cheaper in the east"](https://europeancorrespondent.com/en/r/lifes-cheaper-in-the-east) work.

## Method

0. Gather dataset
1. Geocode address (* pay attention to multi-family developements or residential complexes).
2. Compute sale price per m² (* may drop 1st/99th percentiles to remove outliers).
3. Bin each listing into one of **16 compass sectors** (=16 sectors are more detailed than 4 and 8 sectors, while more readable than 32 sectors).
4. Colour each sector by **% deviation of sector's mean vs rest-of-city's mean** ("more red" = cheaper, "more blue" = costlier). Optional: apply deeper statistical toolbox, for example better estimators, geospatial statistics, and check for statistical significance.

## Setup

```bash
python -m pip install -r requirements.txt
python scripts/process_cities.py
```

### Live scrape another city (Krisha map API)

```bash
python scripts/scrape_krisha_map.py karaganda --lat 49.799977 --lon 73.125948 --radius-km 30
python scripts/process_cities.py
```

Serve and open the map:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000/viz/](http://localhost:8000/viz/).

## Repository layout

```text
.
├── .github/
│   └── workflows/
│       └── pages.yml           # GitHub Pages deploy
├── data/                       # Local only (gitignored)
│   ├── geo/                    # Country / city boundary GeoJSON
│   │   └── city_boundaries/
│   ├── processed/              # Clean listings + sector JSON
│   └── raw/                    # Krisha map scrape dumps
├── scripts/
│   ├── scrape_krisha_map.py    # Map AJAX scraper (price + lat/lon)
│   ├── fetch_boundaries.py     # OSM city polygons
│   ├── process_cities.py       # Clean + aggregate → viz/data/
│   └── process_astana.py       # Legacy Astana-only pipeline
├── viz/                        # Browser map
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   ├── i18n.json               # en / ru / kk
│   └── data/                   # Bundled sectors, study areas, countries, water
├── preview.jpeg
├── requirements.txt
└── README.md
```

Raw and processed listing datasets are **not** in this repo. Place them under `data/` locally, then run the scripts above.

## License & credit

| Part | License |
|------|---------|
| Code | [MIT](LICENSE) |
| Datasets | Not published, scrape your own dataset if you want to reproduce it. |

_Made with AI. Curated by Human._