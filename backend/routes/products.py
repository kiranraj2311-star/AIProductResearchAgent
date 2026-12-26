"""Product catalog, natural-language query parsing, URL extraction, and dataset upload routes."""

import csv
import io
import json
import re
import uuid
from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse

from database import get_db, row_to_product, utc_now
from models.schemas import DatasetUploadRequest, ExtractUrlRequest, ParseQueryRequest, SentimentAnalyzeRequest
from services.ai_service import _analyze_reviews, _resolve_products, parse_natural_query
from services.scraper_service import extract_product_from_url
from services.security import get_current_user, get_optional_user

router = APIRouter(prefix="/api", tags=["Products & Datasets"])


SAMPLE_CSV_TEMPLATE = """name,brand,category,price,rating,review_count,processor,ram,storage,display,battery,weight,durability_score,performance_score,features_score,battery_score,use_cases,review_summary,source
HP Victus 15 Gaming,HP,Laptop,68990,4.3,840,AMD Ryzen 5 7535HS,16 GB DDR5,512 GB SSD,15.6 FHD 144Hz,70Wh (~6 hrs),2.29 kg,78,85,80,62,"Gaming,Student","Great FPS per rupee and solid thermals but average battery life and plastic chassis",CSV Upload
Motorola Edge 50 Fusion,Motorola,Smartphone,22999,4.5,1920,Snapdragon 7s Gen 2,8 GB,128 GB,6.7 pOLED 144Hz,5000 mAh (68W),175 g,84,79,86,88,"Student,General Use,Photography","Clean Android experience IP68 build and vibrant curved OLED display",CSV Upload
"""

SAMPLE_JSON_TEMPLATE = json.dumps(
    [
        {
            "name": "Asus ROG Zephyrus G14",
            "brand": "ASUS",
            "category": "Laptop",
            "price": 149990,
            "rating": 4.8,
            "review_count": 640,
            "specs": {
                "processor": "AMD Ryzen 9 8945HS",
                "gpu": "NVIDIA RTX 4060 8GB",
                "ram": "16 GB LPDDR5X",
                "storage": "1 TB NVMe SSD",
                "display": "14\" 3K 120Hz OLED",
                "battery": "9 hours mixed use (73Wh)",
                "weight": "1.50 kg",
            },
            "scores": {"performance": 96, "durability": 90, "features": 93, "battery": 79, "portability": 91},
            "use_cases": ["Gaming", "Professional", "Photography"],
            "reviews": [
                {"rating": 5, "title": "Compact OLED gaming marvel", "text": "Solid CNC aluminum build, crisp OLED screen, fast RTX 4060, surprisingly portable.", "aspect": "performance"},
                {"rating": 3, "title": "Soldered RAM and pricey", "text": "Gets warm while gaming and RAM cannot be upgraded later.", "aspect": "build"},
            ],
        }
    ],
    indent=2,
)


@router.get("/products")
def list_products(
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    source_type: Optional[str] = Query(default=None),
    marketplace: Optional[str] = Query(default=None),
    user: Optional[dict] = Depends(get_optional_user),
):
    uid = user["id"] if user else None
    with get_db() as conn:
        query = "SELECT * FROM products WHERE (user_id IS NULL"
        params = []
        if uid is not None:
            query += " OR user_id = ?"
            params.append(uid)
        query += ")"

        if category and category != "All":
            query += " AND category = ?"
            params.append(category)
        if source_type and source_type != "All":
            query += " AND source_type = ?"
            params.append(source_type)
        if marketplace and marketplace != "All":
            mp_like = f"%{marketplace.strip()}%"
            query += " AND (sources_json LIKE ? OR source_url LIKE ?)"
            params.extend([mp_like, mp_like])
        if search:
            like = f"%{search.strip()}%"
            query += " AND (name LIKE ? OR brand LIKE ? OR category LIKE ? OR specs_json LIKE ?)"
            params.extend([like, like, like, like])

        query += " ORDER BY CASE source_type WHEN 'dataset' THEN 0 WHEN 'url' THEN 1 ELSE 2 END, category, name"
        rows = conn.execute(query, params).fetchall()
    return {"products": [row_to_product(r) for r in rows]}


@router.post("/sentiment/analyze")
def analyze_sentiment_api(payload: SentimentAnalyzeRequest, user: Optional[dict] = Depends(get_optional_user)):
    uid = user["id"] if user else None
    with get_db() as conn:
        resolved = _resolve_products(payload.products, conn, uid)
    if not resolved:
        raise HTTPException(status_code=400, detail="Please select at least one valid product.")

    analyzed = []
    pos_totals = []
    neu_totals = []
    neg_totals = []
    total_review_count = 0
    for p in resolved:
        ra = _analyze_reviews(p)
        sent = ra["sentiment"]
        pos_totals.append(sent["positive"])
        neu_totals.append(sent["neutral"])
        neg_totals.append(sent["negative"])
        total_review_count += int(p.get("review_count") or 0)
        analyzed.append({
            "id": p["id"],
            "name": p["name"],
            "brand": p.get("brand", ""),
            "category": p["category"],
            "price": p["price"],
            "rating": p.get("rating", 0),
            "review_count": p.get("review_count", 0),
            "sources": p.get("sources", []),
            "review_analysis": ra,
        })

    best_sent = max(analyzed, key=lambda x: (x["review_analysis"]["sentiment"]["positive"], x["rating"]))
    n = len(analyzed)
    return {
        "products": analyzed,
        "summary": {
            "products_analyzed": n,
            "total_reviews_covered": total_review_count,
            "avg_positive": round(sum(pos_totals) / n),
            "avg_neutral": round(sum(neu_totals) / n),
            "avg_negative": round(sum(neg_totals) / n),
            "top_rated_name": best_sent["name"],
            "top_positive_pct": best_sent["review_analysis"]["sentiment"]["positive"],
        },
    }


@router.get("/sentiment/overview")
def sentiment_overview_api(
    category: Optional[str] = Query(default=None),
    user: Optional[dict] = Depends(get_optional_user),
):
    """Returns catalog-wide sentiment rankings & category sentiment summary."""
    uid = user["id"] if user else None
    with get_db() as conn:
        sql = "SELECT * FROM products WHERE (user_id IS NULL"
        params = []
        if uid is not None:
            sql += " OR user_id = ?"
            params.append(uid)
        sql += ")"
        if category and category != "All":
            sql += " AND category = ?"
            params.append(category)
        rows = conn.execute(sql, params).fetchall()

    items = []
    for r in rows:
        p = row_to_product(r)
        ra = _analyze_reviews(p)
        items.append({
            "id": p["id"],
            "name": p["name"],
            "brand": p.get("brand", ""),
            "category": p["category"],
            "price": p["price"],
            "rating": p.get("rating", 0),
            "review_count": p.get("review_count", 0),
            "sentiment": ra["sentiment"],
            "top_advantage": ra["advantages"][0]["label"] if ra["advantages"] else "",
            "top_limitation": ra["limitations"][0]["label"] if ra["limitations"] else "",
        })

    items.sort(key=lambda x: (x["sentiment"]["positive"], x["rating"], x["review_count"]), reverse=True)
    return {
        "total_products": len(items),
        "top_positive": items[:8],
        "most_critical": sorted(items, key=lambda x: (-x["sentiment"]["negative"], x["rating"]))[:6],
    }


@router.get("/products/categories")
def list_categories(user: Optional[dict] = Depends(get_optional_user)):
    uid = user["id"] if user else None
    with get_db() as conn:
        if uid is not None:
            rows = conn.execute(
                "SELECT category, COUNT(*) AS count FROM products WHERE user_id IS NULL OR user_id = ? GROUP BY category ORDER BY count DESC",
                (uid,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT category, COUNT(*) AS count FROM products WHERE user_id IS NULL GROUP BY category ORDER BY count DESC"
            ).fetchall()
    return {"categories": [dict(r) for r in rows]}


@router.get("/products/{product_id}")
def get_product(product_id: str, user: Optional[dict] = Depends(get_optional_user)):
    uid = user["id"] if user else None
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM products WHERE id = ? AND (user_id IS NULL OR user_id = ?)",
            (product_id, uid),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Product not found.")
    return row_to_product(row)


@router.post("/products/parse-query")
def parse_query_endpoint(payload: ParseQueryRequest, user: Optional[dict] = Depends(get_optional_user)):
    uid = user["id"] if user else None
    with get_db() as conn:
        result = parse_natural_query(payload.query, conn, uid)
    return result


@router.post("/products/extract-url")
def extract_url_endpoint(payload: ExtractUrlRequest, current_user: dict = Depends(get_current_user)):
    try:
        product = extract_product_from_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if payload.save_to_catalog:
        with get_db() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO products (
                    id, user_id, dataset_id, name, brand, category, price, price_currency,
                    source_type, source_url, rating, review_count, specs_json, scores_json,
                    use_cases_json, sources_json, missing_fields_json, reviews_json, created_at
                ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    product["id"],
                    current_user["id"],
                    product["name"],
                    product.get("brand", ""),
                    product["category"],
                    float(product.get("price", 0)),
                    product.get("price_currency", "INR"),
                    "url",
                    product.get("source_url", payload.url),
                    float(product.get("rating", 4.0)),
                    int(product.get("review_count", 0)),
                    json.dumps(product.get("specs", {})),
                    json.dumps(product.get("scores", {})),
                    json.dumps(product.get("use_cases", ["General Use"])),
                    json.dumps(product.get("sources", [])),
                    json.dumps(product.get("missing_fields", [])),
                    json.dumps(product.get("reviews", [])),
                    utc_now(),
                ),
            )
    return product


def _safe_float(val, default=0.0) -> float:
    if val in (None, ""):
        return default
    try:
        cleaned = re.sub(r"[^\d.\-]", "", str(val))
        return float(cleaned) if cleaned else default
    except ValueError:
        return default


def _normalize_dataset_row(row: dict, dataset_id: int, filename: str) -> Optional[dict]:
    name = str(row.get("name") or row.get("product") or row.get("title") or row.get("product_name") or "").strip()
    if not name:
        return None
    brand = str(row.get("brand") or name.split()[0]).strip()
    category = str(row.get("category") or "General").strip().title()
    price = _safe_float(row.get("price"), 0.0)
    rating = max(1.0, min(5.0, _safe_float(row.get("rating"), 4.2)))
    review_count = int(_safe_float(row.get("review_count"), 50))

    # Extract specs
    if isinstance(row.get("specs"), dict):
        specs = {str(k).lower().replace(" ", "_"): str(v) for k, v in row["specs"].items() if v not in ("", None)}
    else:
        skip = {
            "name", "product", "title", "product_name", "brand", "category", "price",
            "rating", "review_count", "use_cases", "review_summary", "reviews", "scores",
            "source", "source_url", "durability_score", "performance_score", "features_score", "battery_score",
        }
        specs = {
            str(k).strip().lower().replace(" ", "_"): str(v).strip()
            for k, v in row.items()
            if str(k).strip().lower() not in skip and v not in ("", None)
        }

    # Scores
    if isinstance(row.get("scores"), dict):
        raw_s = row["scores"]
        scores = {
            "performance": _safe_float(raw_s.get("performance"), 75),
            "durability": _safe_float(raw_s.get("durability"), 75),
            "features": _safe_float(raw_s.get("features"), 75),
            "battery": _safe_float(raw_s.get("battery"), 75),
            "portability": _safe_float(raw_s.get("portability"), 75),
            "gaming": _safe_float(raw_s.get("gaming"), 70),
            "camera_audio": _safe_float(raw_s.get("camera_audio"), 75),
        }
    else:
        scores = {
            "performance": max(20, min(99, _safe_float(row.get("performance_score"), 76))),
            "durability": max(20, min(99, _safe_float(row.get("durability_score"), 75))),
            "features": max(20, min(99, _safe_float(row.get("features_score"), 75))),
            "battery": max(20, min(99, _safe_float(row.get("battery_score"), 74))),
            "portability": 76,
            "gaming": 72,
            "camera_audio": 74,
        }

    # Use cases
    uc_raw = row.get("use_cases")
    if isinstance(uc_raw, list):
        use_cases = [str(u).strip() for u in uc_raw if str(u).strip()]
    elif isinstance(uc_raw, str) and uc_raw.strip():
        use_cases = [u.strip() for u in re.split(r"[,;|]", uc_raw) if u.strip()]
    else:
        use_cases = ["General Use"]

    # Reviews
    reviews = []
    if isinstance(row.get("reviews"), list):
        reviews = row["reviews"]
    elif row.get("review_summary"):
        reviews = [{
            "rating": int(round(rating)),
            "title": "Dataset Review Summary",
            "text": str(row["review_summary"]),
            "aspect": "general",
        }]

    expected = ["processor", "ram", "storage", "display", "battery", "weight", "warranty"]
    missing = [k for k in expected if k not in specs]
    if price <= 0:
        missing.insert(0, "price")

    return {
        "id": f"ds{dataset_id}-{uuid.uuid4().hex[:8]}",
        "name": name,
        "brand": brand,
        "category": category,
        "price": price,
        "source_url": str(row.get("source_url") or ""),
        "rating": round(rating, 1),
        "review_count": review_count,
        "specs": specs,
        "scores": scores,
        "use_cases": use_cases,
        "sources": [{"source": str(row.get("source") or filename), "price": price}],
        "missing_fields": missing,
        "reviews": reviews,
    }


@router.get("/datasets")
def list_datasets(current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM datasets WHERE user_id = ? ORDER BY created_at DESC",
            (current_user["id"],),
        ).fetchall()
    return {"datasets": [dict(r) for r in rows]}


@router.get("/datasets/template/{fmt}")
def download_dataset_template(fmt: str):
    if fmt.lower() == "json":
        return PlainTextResponse(
            content=SAMPLE_JSON_TEMPLATE,
            media_type="application/json",
            headers={"Content-Disposition": 'attachment; filename="sample_products.json"'},
        )
    return PlainTextResponse(
        content=SAMPLE_CSV_TEMPLATE,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="sample_products.csv"'},
    )


@router.post("/datasets/upload", status_code=201)
def upload_dataset(payload: DatasetUploadRequest, current_user: dict = Depends(get_current_user)):
    fmt = payload.file_format.lower().strip()
    if fmt not in ("csv", "json"):
        raise HTTPException(status_code=400, detail="Only CSV and JSON datasets are supported.")

    rows_raw = []
    try:
        if fmt == "json":
            parsed = json.loads(payload.content)
            if isinstance(parsed, dict):
                rows_raw = parsed.get("products") or [parsed]
            elif isinstance(parsed, list):
                rows_raw = parsed
        else:
            reader = csv.DictReader(io.StringIO(payload.content))
            rows_raw = [dict(r) for r in reader]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse {fmt.upper()} file: {exc}")

    if not rows_raw:
        raise HTTPException(status_code=400, detail="Uploaded dataset contains no product rows.")

    now = utc_now()
    with get_db() as conn:
        cursor = conn.execute(
            "INSERT INTO datasets (user_id, filename, file_format, row_count, category_summary, created_at) VALUES (?, ?, ?, 0, '', ?)",
            (current_user["id"], payload.filename.strip(), fmt, now),
        )
        dataset_id = cursor.lastrowid
        inserted = []
        cat_counts: Counter = Counter()

        for raw in rows_raw[:100]:
            norm = _normalize_dataset_row(raw, dataset_id, payload.filename.strip())
            if not norm:
                continue
            conn.execute(
                """
                INSERT INTO products (
                    id, user_id, dataset_id, name, brand, category, price, price_currency,
                    source_type, source_url, rating, review_count, specs_json, scores_json,
                    use_cases_json, sources_json, missing_fields_json, reviews_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', 'dataset', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    norm["id"],
                    current_user["id"],
                    dataset_id,
                    norm["name"],
                    norm["brand"],
                    norm["category"],
                    norm["price"],
                    norm["source_url"],
                    norm["rating"],
                    norm["review_count"],
                    json.dumps(norm["specs"]),
                    json.dumps(norm["scores"]),
                    json.dumps(norm["use_cases"]),
                    json.dumps(norm["sources"]),
                    json.dumps(norm["missing_fields"]),
                    json.dumps(norm["reviews"]),
                    now,
                ),
            )
            inserted.append(norm)
            cat_counts[norm["category"]] += 1

        if not inserted:
            conn.execute("DELETE FROM datasets WHERE id = ?", (dataset_id,))
            raise HTTPException(status_code=400, detail="No valid rows with a 'name' column were found.")

        summary = ", ".join(f"{k} ({v})" for k, v in cat_counts.most_common(4))
        conn.execute(
            "UPDATE datasets SET row_count = ?, category_summary = ? WHERE id = ?",
            (len(inserted), summary, dataset_id),
        )

    return {
        "dataset": {
            "id": dataset_id,
            "filename": payload.filename.strip(),
            "file_format": fmt,
            "row_count": len(inserted),
            "category_summary": summary,
            "created_at": now,
        },
        "imported_products": inserted,
    }


@router.delete("/datasets/{dataset_id}")
def delete_dataset(dataset_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        row = conn.execute(
            "SELECT id FROM datasets WHERE id = ? AND user_id = ?", (dataset_id, current_user["id"])
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        conn.execute("DELETE FROM products WHERE dataset_id = ? AND user_id = ?", (dataset_id, current_user["id"]))
        conn.execute("DELETE FROM datasets WHERE id = ? AND user_id = ?", (dataset_id, current_user["id"]))
    return {"message": "Dataset and its imported products removed."}
