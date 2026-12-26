"""SQLite persistence layer for users, catalog & custom products, uploaded datasets,
and saved product comparisons."""

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone

from services.catalog_data import CATALOG_PRODUCTS
from services.security import hash_password

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "researchai.db")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT DEFAULT 'Analyst',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS datasets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                filename TEXT NOT NULL,
                file_format TEXT NOT NULL,
                row_count INTEGER NOT NULL DEFAULT 0,
                category_summary TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS products (
                id TEXT PRIMARY KEY,
                user_id INTEGER,
                dataset_id INTEGER,
                name TEXT NOT NULL,
                brand TEXT,
                category TEXT NOT NULL,
                price REAL NOT NULL DEFAULT 0,
                price_currency TEXT DEFAULT 'INR',
                source_type TEXT DEFAULT 'catalog',
                source_url TEXT,
                rating REAL DEFAULT 4.0,
                review_count INTEGER DEFAULT 0,
                specs_json TEXT NOT NULL,
                scores_json TEXT NOT NULL,
                use_cases_json TEXT NOT NULL,
                sources_json TEXT NOT NULL,
                missing_fields_json TEXT NOT NULL,
                reviews_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS saved_comparisons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                notes TEXT DEFAULT '',
                pinned INTEGER DEFAULT 0,
                category TEXT,
                use_case TEXT,
                budget REAL DEFAULT 0,
                winner_name TEXT,
                product_names_json TEXT NOT NULL,
                weights_json TEXT NOT NULL,
                request_json TEXT NOT NULL,
                result_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
            CREATE INDEX IF NOT EXISTS idx_products_source ON products(source_type);
            CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id);
            CREATE INDEX IF NOT EXISTS idx_saved_user ON saved_comparisons(user_id, pinned, updated_at);
            """
        )

        # Seed demo user if not exists
        existing_demo = conn.execute(
            "SELECT id FROM users WHERE email = ?", ("demo@researchai.app",)
        ).fetchone()
        if not existing_demo:
            conn.execute(
                "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
                ("Alex Morgan", "demo@researchai.app", hash_password("demo1234"), "Lead Researcher", utc_now()),
            )
            demo_user_id = conn.execute(
                "SELECT id FROM users WHERE email = ?", ("demo@researchai.app",)
            ).fetchone()["id"]
        else:
            demo_user_id = existing_demo["id"]

        # Seed curated catalog products
        now = utc_now()
        for item in CATALOG_PRODUCTS:
            conn.execute(
                """
                INSERT OR REPLACE INTO products (
                    id, user_id, dataset_id, name, brand, category, price, price_currency,
                    source_type, source_url, rating, review_count, specs_json, scores_json,
                    use_cases_json, sources_json, missing_fields_json, reviews_json, created_at
                ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item["id"],
                    item["name"],
                    item.get("brand", ""),
                    item["category"],
                    float(item["price"]),
                    item.get("price_currency", "INR"),
                    item.get("source_type", "catalog"),
                    item.get("source_url", ""),
                    float(item.get("rating", 4.2)),
                    int(item.get("review_count", 100)),
                    json.dumps(item.get("specs", {})),
                    json.dumps(item.get("scores", {})),
                    json.dumps(item.get("use_cases", ["General Use"])),
                    json.dumps(item.get("sources", [])),
                    json.dumps(item.get("missing_fields", [])),
                    json.dumps(item.get("reviews", [])),
                    now,
                ),
            )

        # Seed 2 example saved comparisons for the demo account on first run
        saved_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM saved_comparisons WHERE user_id = ?", (demo_user_id,)
        ).fetchone()["cnt"]
        if saved_count == 0:
            from services.ai_service import DEFAULT_WEIGHTS, generate_rich_comparison

            seed_jobs = [
                {
                    "title": "Flagship Phones Under ₹80k",
                    "notes": "Comparing iPhone 16 vs Galaxy S25 vs OnePlus 13R for daily productivity and photography.",
                    "products": ["Apple iPhone 16", "Samsung Galaxy S25", "OnePlus 13R"],
                    "budget": 80000,
                    "use_case": "Professional",
                    "pinned": 1,
                },
                {
                    "title": "Best Student & Coding Laptops",
                    "notes": "Evaluating battery life, portability, and display clarity for college CS coursework.",
                    "products": ["Apple MacBook Air 13\" M3", "ASUS Zenbook 14 OLED (UX3405)", "Lenovo ThinkPad E14 Gen 6"],
                    "budget": 100000,
                    "use_case": "Student",
                    "pinned": 0,
                },
            ]
            for job in seed_jobs:
                res = generate_rich_comparison(
                    product_queries=job["products"],
                    budget=job["budget"],
                    use_case=job["use_case"],
                    weights=DEFAULT_WEIGHTS.copy(),
                    user_id=demo_user_id,
                    conn=conn,
                )
                req_payload = {
                    "products": job["products"],
                    "budget": job["budget"],
                    "use_case": job["use_case"],
                    "weights": DEFAULT_WEIGHTS.copy(),
                    "natural_query": "",
                }
                conn.execute(
                    """
                    INSERT INTO saved_comparisons (
                        user_id, title, notes, pinned, category, use_case, budget, winner_name,
                        product_names_json, weights_json, request_json, result_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        demo_user_id,
                        job["title"],
                        job["notes"],
                        job["pinned"],
                        res.get("detected_category", "Mixed"),
                        job["use_case"],
                        job["budget"],
                        res["recommendation"]["winner_name"],
                        json.dumps([p["name"] for p in res["products"]]),
                        json.dumps(res["weights_used"]),
                        json.dumps(req_payload),
                        json.dumps(res),
                        now,
                        now,
                    ),
                )


def row_to_product(row) -> dict:
    return {
        "id": row["id"],
        "user_id": row["user_id"],
        "dataset_id": row["dataset_id"],
        "name": row["name"],
        "brand": row["brand"] or "",
        "category": row["category"],
        "price": row["price"],
        "price_currency": row["price_currency"] or "INR",
        "source_type": row["source_type"] or "catalog",
        "source_url": row["source_url"] or "",
        "rating": row["rating"],
        "review_count": row["review_count"],
        "specs": json.loads(row["specs_json"] or "{}"),
        "scores": json.loads(row["scores_json"] or "{}"),
        "use_cases": json.loads(row["use_cases_json"] or "[]"),
        "sources": json.loads(row["sources_json"] or "[]"),
        "missing_fields": json.loads(row["missing_fields_json"] or "[]"),
        "reviews": json.loads(row["reviews_json"] or "[]"),
        "created_at": row["created_at"],
    }
