"""Refresh the GitHub Pages snapshot from OpenAlex."""

import json
import os
import time
from collections import Counter, defaultdict
from datetime import UTC, date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


OUTPUT = Path(__file__).resolve().parents[1] / "site" / "data.json"
CYCLONE_TOPIC_ID = "T11483"
SOURCE_FIELD = "primary_location.source.id"
PAGE_SIZE = 100
JOURNALS = {
    "S137773608": ("Nature", "0028-0836"),
    "S3880285": ("Science", "0036-8075"),
    "S48977010": ("Nature Geoscience", "1752-0894"),
    "S183584863": ("Nature Climate Change", "1758-678X"),
    "S64187185": ("Nature Communications", "2041-1723"),
    "S2737427234": ("Science Advances", "2375-2548"),
    "S4210221880": ("Communications Earth & Environment", "2662-4435"),
    "S4210224503": ("npj Climate and Atmospheric Science", "2397-3722"),
}


def work_filters(year=None, topic_id=None):
    filters = ["type:article", f"{SOURCE_FIELD}:{'|'.join(JOURNALS)}"]
    if year is not None:
        filters.append(f"publication_year:{year}")
    if topic_id:
        filters.append(f"topics.id:{topic_id}")
    return ",".join(filters)


def fetch_works(params):
    request = Request(f"https://api.openalex.org/works?{urlencode(params)}")
    if key := os.environ.get("OPENALEX_API_KEY"):
        request.add_header("Authorization", f"Bearer {key}")

    for attempt in range(4):
        try:
            with urlopen(request, timeout=45) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code not in {429, 500, 502, 503, 504}:
                raise
            if attempt == 3:
                raise
            time.sleep(2 ** (attempt + 1))


def fetch_counts(year, topic_id=None):
    payload = fetch_works({
        "filter": work_filters(year, topic_id),
        "group_by": SOURCE_FIELD,
        "per_page": PAGE_SIZE,
    })
    counts = dict.fromkeys(JOURNALS, 0)
    seen = set()
    for group in payload["group_by"]:
        source_id = group["key"].rsplit("/", 1)[-1]
        count = group["count"]
        if source_id not in counts or source_id in seen or type(count) is not int or count < 0:
            raise ValueError(f"Unexpected OpenAlex group for {year}: {group!r}")
        seen.add(source_id)
        counts[source_id] = count
    if sum(counts.values()) != payload["meta"]["count"]:
        raise ValueError(f"Incomplete OpenAlex totals for {year}")
    return counts


def cyclone_works():
    params = {
        "filter": work_filters(topic_id=CYCLONE_TOPIC_ID),
        "select": "id,title,publication_date,publication_year,primary_location,authorships",
        "sort": "ids.openalex:asc",
        "per_page": PAGE_SIZE,
    }
    # Anonymous queries support numbered pages. Longer cursor walks require a key.
    paging = {"cursor": "*"} if os.environ.get("OPENALEX_API_KEY") else {"page": 1}
    cursors = {"*"}
    received = 0
    total = None
    while True:
        payload = fetch_works({**params, **paging})
        if total is None:
            total = payload["meta"]["count"]
            if "page" in paging and total > 10_000:
                raise ValueError("Set OPENALEX_API_KEY to page through more than 10,000 cyclone papers")
        results = payload["results"]
        received += len(results)
        if payload["meta"]["count"] != total or received > total or (not results and received < total):
            raise ValueError("Incomplete or changing OpenAlex cyclone results")
        yield from results
        if received == total:
            return
        if "page" in paging:
            if len(results) != PAGE_SIZE:
                raise ValueError("Incomplete numbered page of OpenAlex cyclone results")
            paging["page"] += 1
        else:
            cursor = payload["meta"].get("next_cursor")
            if not cursor or cursor in cursors:
                raise ValueError("Missing or repeated OpenAlex cursor")
            cursors.add(cursor)
            paging["cursor"] = cursor


def fetch_cyclone_data():
    counts = {year: dict.fromkeys(JOURNALS, 0) for year in (2025, 2026)}
    weights = {year: Counter() for year in counts}
    work_ids = {year: defaultdict(list) for year in counts}
    papers = []
    seen = set()
    for work in cyclone_works():
        work_id = work["id"].rsplit("/", 1)[-1]
        source_id = work["primary_location"]["source"]["id"].rsplit("/", 1)[-1]
        if not work_id.startswith("W") or not work_id[1:].isdigit() or work_id in seen:
            raise ValueError(f"Invalid or duplicate OpenAlex work ID: {work_id}")
        if source_id not in JOURNALS:
            raise ValueError(f"Unexpected OpenAlex journal for {work_id}: {source_id}")
        seen.add(work_id)
        if work["publication_date"] is not None:
            papers.append({
                "id": work_id,
                "title": (work.get("title") or "").strip() or "Untitled paper",
                "source_id": source_id,
                "publication_date": date.fromisoformat(work["publication_date"]).isoformat(),
            })
        year = work["publication_year"]
        if year in counts:
            counts[year][source_id] += 1
            first = next((a for a in work["authorships"] if a["author_position"] == "first"), {})
            countries = set(first.get("countries") or []) or {None}
            for country in countries:
                weights[year][country] += 1 / len(countries)
                work_ids[year][country].append(work_id)

    charts = {
        year: {
            "paper_count": sum(counts[year].values()),
            "countries": [
                {"code": code, "weight": weight, "work_ids": work_ids[year][code]}
                for code, weight in sorted(weights[year].items(), key=lambda pair: (-pair[1], pair[0] or ""))
            ],
        }
        for year in counts
    }
    papers.sort(key=lambda paper: paper["publication_date"], reverse=True)
    return counts, charts, papers


def main():
    previous = fetch_counts(2025)
    current = fetch_counts(2026)
    cyclones, charts, papers = fetch_cyclone_data()
    snapshot = {
        "updated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "country_charts": charts,
        "cyclone_papers": papers,
        "journals": [
            {
                "name": name,
                "source_id": source_id,
                "issn": issn,
                "articles_2025": previous[source_id],
                "articles_2026": current[source_id],
                "cyclone_articles_2025": cyclones[2025][source_id],
                "cyclone_articles_2026": cyclones[2026][source_id],
            }
            for source_id, (name, issn) in JOURNALS.items()
        ],
    }
    with TemporaryDirectory(dir=OUTPUT.parent) as staging:
        staged = Path(staging) / OUTPUT.name
        staged.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n",
                          encoding="utf-8")
        staged.replace(OUTPUT)
    print(f"Updated {OUTPUT.name} with counts for {len(JOURNALS)} journals.")


if __name__ == "__main__":
    main()
