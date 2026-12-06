#!/usr/bin/env python3
"""
Convert PA Update article tables (.docx) into data/articles.json.

Expected table columns (same as "Achanakmar_PA.docx"):
    No. | Issue No. | Published On | Headline | Description

The first paragraph above the table (e.g. "T Achanakmar WLS TR") is stored as the
article's "collection", so you can filter by the protected area each file is about.

Usage:
    pip install python-docx
    python scripts/docx_to_json.py path/to/*.docx            # appends to data/articles.json
    python scripts/docx_to_json.py file.docx --out data/articles.json --replace

Protected-area detection and theme tagging are done by the website itself
(js/extract.js), so you only need to keep the gazetteer data/protected_areas.json
up to date. Duplicates (same issue + headline) are skipped.
"""
import argparse, json, re, sys
from pathlib import Path

try:
    import docx  # python-docx
except ImportError:
    sys.exit("Please run: pip install python-docx")

MOJIBAKE = {
    "â€“": "–", "â€”": "—", "â€˜": "‘", "â€™": "’", "â€œ": "“", "â€\x9d": "”",
    "â€¦": "…", "Â ": " ", "Â": "",
}


def clean(s: str) -> str:
    for a, b in MOJIBAKE.items():
        s = s.replace(a, b)
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def hash_id(s: str) -> str:
    """FNV-1a, identical to hashId() in js/extract.js, so the same article gets the same id
    whether it is imported here or through the website (prevents duplicates)."""
    h = 2166136261
    b = s.encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 16777619) & 0xFFFFFFFF
    return "a-" + format(h, "x")


def parse_date(s: str) -> str:
    """'Apr-03' -> '2003-04', 'Oct-18' -> '2018-10'. Returns '' if unknown."""
    months = "jan feb mar apr may jun jul aug sep oct nov dec".split()
    m = re.match(r"([A-Za-z]{3})[a-z]*[\s\-/']*(\d{2,4})", s.strip())
    if not m:
        return ""
    mon = months.index(m.group(1).lower()[:3]) + 1 if m.group(1).lower()[:3] in months else 1
    yr = int(m.group(2))
    if yr < 100:
        yr += 2000 if yr < 50 else 1900
    return f"{yr:04d}-{mon:02d}"


def read_docx(path: Path):
    d = docx.Document(str(path))
    collection = next((clean(p.text) for p in d.paragraphs if p.text.strip()), path.stem)
    rows = []
    for table in d.tables:
        header = [clean(c.text).lower() for c in table.rows[0].cells]

        def col(*keys):
            for i, h in enumerate(header):
                if any(k in h for k in keys):
                    return i
            return None

        ci = dict(issue=col("issue"), date=col("published", "date"),
                  head=col("headline", "title"), desc=col("description", "text", "summary"))
        if ci["head"] is None or ci["desc"] is None:
            continue
        for r in table.rows[1:]:
            cells = [clean(c.text) for c in r.cells]
            get = lambda k: cells[ci[k]] if ci[k] is not None and ci[k] < len(cells) else ""
            if not get("head") and not get("desc"):
                continue
            raw_date = get("date")
            art = {
                "issue": get("issue"),
                "published_raw": raw_date,
                "date": parse_date(raw_date),
                "headline": get("head"),
                "description": get("desc"),
                "source": "Protected Area Update",
                "collection": collection,
                "file": path.name,
            }
            art["id"] = hash_id(art["issue"] + art["headline"])
            rows.append(art)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("files", nargs="+")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "data" / "articles.json"))
    ap.add_argument("--replace", action="store_true", help="overwrite instead of appending")
    a = ap.parse_args()

    out = Path(a.out)
    existing = [] if a.replace or not out.exists() else json.loads(out.read_text(encoding="utf-8"))
    seen = {x["id"] for x in existing}
    added = 0
    for f in a.files:
        for art in read_docx(Path(f)):
            if art["id"] in seen:
                print(f"  skip duplicate: {art['headline'][:60]}")
                continue
            existing.append(art); seen.add(art["id"]); added += 1
    existing.sort(key=lambda x: x.get("date", ""))
    out.write_text(json.dumps(existing, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"Added {added} articles -> {out} (total {len(existing)})")


if __name__ == "__main__":
    main()
