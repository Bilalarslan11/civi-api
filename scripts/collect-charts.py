"""Fetch public charts and combine them with authorized ordered exports for review."""
import json
import re
import sys
import time
from datetime import datetime, timezone
from html import unescape
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

STEAM = "https://steam250.com/top250"
OPEN = "https://opencritic.com/browse/all"
SOURCES = ["metacritic", "opencritic", "ign", "steam250", "gamefaqs", "glitchwave", "backloggd", "mobygames"]


def fetch(url):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=25) as response:
                return response.read().decode("utf-8")
        except HTTPError as error:
            if error.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                raise
            time.sleep(max(2 ** attempt, int(error.headers.get("Retry-After", "0"))))
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def steam():
    rows = []
    for block in re.split(r'<div id=\d+>', fetch(STEAM))[1:]:
        match = re.search(r'class=rank>.*?\s*(\d+)\s*</div>.*?class=title>.*?href=(https://club.steam250.com/app/\d+)[^>]*>([^<]+)</a>', block, re.S)
        if not match or int(match[1]) != len(rows) + 1:
            raise ValueError("Unexpected Steam250 order or markup")
        rows.append((match[2], unescape(match[3]), None))
    return STEAM, rows


def opencritic():
    rows = []
    for page in range(1, 7):
        html = fetch(OPEN if page == 1 else f"{OPEN}?page={page}")
        links = re.findall(
            r'class="game-name[^"]*"[^>]*>\s*<a[^>]+href="(/game/\d+/[^"]+)"[^>]*>([^<]+)</a>'
            r'.*?class="first-release-date[^"]*"[^>]*>\s*<span[^>]*>[^<]*?(\d{4})</span>',
            html, re.S)
        
        if len(links) != 20:
            raise ValueError(f"OpenCritic page {page} requires review")
        rows.extend(("https://opencritic.com" + path, unescape(label), int(year)) for path, label, year in links)
    return OPEN, rows


def collect(directory):
    directory.mkdir(parents=True, exist_ok=True)
    previous = json.loads(Path("rankings/current.json").read_text()) or {}
    charts = {}
    unavailable = {}
    for source in SOURCES:
        path = directory / (source + ".json")
        if path.exists():
            charts[source] = json.loads(path.read_text())
            continue
        if source not in ("steam250", "opencritic"):
            unavailable[source] = "Verified current chart export not available"
            print("Export required:", source)
            continue
        try:
            url, rows = steam() if source == "steam250" else opencritic()
            if len(rows) < 100 or len(set(link for link, _, _ in rows)) != len(rows):
                raise ValueError("Incomplete or repeated page")
        except (ValueError, URLError, TimeoutError) as error:
            print(source, error)
            unavailable[source] = "Chart retrieval or completeness check failed"
            continue
        prior = previous.get("charts", {}).get(source, {}).get("entries", [])
        known = {(row["link"], row["label"]): row["id"] for row in prior if row.get("link")}
        entries = [
            {"position": index, "label": label, "link": link, "id": known.get((link, label)), **({"sourceYear": year} if year else {})}
            for index, (link, label, year) in enumerate(rows, 1)
        ]
        charts[source] = {"date": datetime.now(timezone.utc).date().isoformat(), "url": url, "entries": entries}
        path.write_text(json.dumps(charts[source], indent=2, ensure_ascii=False))
        print(source, len(entries), "rows")
    catalog = directory / "catalog.json"
    if not catalog.exists():
        catalog.write_text(json.dumps(previous.get("catalog", {}), indent=2, ensure_ascii=False))
    if len(charts) < 2:
        sys.exit("Fewer than two chart exports available. No ranking generated.")
    data = {"charts": charts, "catalog": json.loads(catalog.read_text()), "unavailable": unavailable}
    print("Candidate:", len(charts), "of", len(SOURCES), "charts; review all IDs and exclude any unverified chart before scoring.")
    (directory / "candidate.json").write_text(json.dumps(data, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    collect(Path(sys.argv[1]))
