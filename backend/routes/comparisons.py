"""Comparison execution, saved comparisons CRUD, dashboard metrics, and report export routes."""

import json
import re
from collections import Counter

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from database import get_db, utc_now
from models.schemas import (
    CompareRequest,
    ExportReportRequest,
    SaveComparisonRequest,
    UpdateComparisonRequest,
)
from services.ai_service import generate_rich_comparison
from services.report_service import build_report
from services.security import get_current_user, get_optional_user

router = APIRouter(prefix="/api", tags=["Comparisons & Reports"])


def _safe_filename(title: str, ext: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", title).strip("_").lower()[:60] or "researchai_report"
    return f"{slug}.{ext}"


@router.post("/compare")
def compare_products_api(payload: CompareRequest, user: dict = Depends(get_optional_user)):
    try:
        weights_dict = payload.weights.model_dump() if payload.weights else None
        result = generate_rich_comparison(
            product_queries=payload.products,
            budget=payload.budget,
            use_case=payload.use_case,
            weights=weights_dict,
            natural_query=payload.natural_query,
            user_id=user["id"] if user else None,
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/comparisons/save", status_code=201)
def save_comparison(payload: SaveComparisonRequest, current_user: dict = Depends(get_current_user)):
    res = payload.result_payload or {}
    products = res.get("products") or []
    rec = res.get("recommendation") or {}
    now = utc_now()

    with get_db() as conn:
        cursor = conn.execute(
            """
            INSERT INTO saved_comparisons (
                user_id, title, notes, pinned, category, use_case, budget, winner_name,
                product_names_json, weights_json, request_json, result_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                current_user["id"],
                payload.title.strip(),
                payload.notes.strip(),
                1 if payload.pinned else 0,
                res.get("detected_category", "Mixed"),
                res.get("use_case", "General Use"),
                float(res.get("budget") or 0),
                rec.get("winner_name", ""),
                json.dumps([p.get("name", "") for p in products]),
                json.dumps(res.get("weights_used") or {}),
                json.dumps(payload.request_payload or {}),
                json.dumps(res),
                now,
                now,
            ),
        )
        cid = cursor.lastrowid

    return {
        "id": cid,
        "title": payload.title.strip(),
        "notes": payload.notes.strip(),
        "pinned": payload.pinned,
        "category": res.get("detected_category", "Mixed"),
        "use_case": res.get("use_case", "General Use"),
        "budget": float(res.get("budget") or 0),
        "winner_name": rec.get("winner_name", ""),
        "product_names": [p.get("name", "") for p in products],
        "created_at": now,
        "updated_at": now,
    }


@router.get("/comparisons")
def list_saved_comparisons(
    search: str = Query(default=""),
    use_case: str = Query(default="All"),
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        sql = "SELECT * FROM saved_comparisons WHERE user_id = ?"
        params = [current_user["id"]]
        if use_case and use_case != "All":
            sql += " AND use_case = ?"
            params.append(use_case)
        if search.strip():
            like = f"%{search.strip()}%"
            sql += " AND (title LIKE ? OR product_names_json LIKE ? OR winner_name LIKE ? OR notes LIKE ?)"
            params.extend([like, like, like, like])
        sql += " ORDER BY pinned DESC, updated_at DESC"
        rows = conn.execute(sql, params).fetchall()

    items = []
    for r in rows:
        res_preview = json.loads(r["result_json"] or "{}")
        items.append({
            "id": r["id"],
            "title": r["title"],
            "notes": r["notes"] or "",
            "pinned": bool(r["pinned"]),
            "category": r["category"] or "Mixed",
            "use_case": r["use_case"] or "General Use",
            "budget": r["budget"] or 0,
            "winner_name": r["winner_name"] or "",
            "winner_score": (res_preview.get("recommendation") or {}).get("winner_score", 0),
            "completeness": (res_preview.get("data_quality") or {}).get("average_completeness", 0),
            "conflict_count": (res_preview.get("data_quality") or {}).get("total_conflicts", 0),
            "product_names": json.loads(r["product_names_json"] or "[]"),
            "weights": json.loads(r["weights_json"] or "{}"),
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        })
    return {"comparisons": items}


@router.get("/comparisons/{comparison_id}")
def get_saved_comparison(comparison_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        r = conn.execute(
            "SELECT * FROM saved_comparisons WHERE id = ? AND user_id = ?",
            (comparison_id, current_user["id"]),
        ).fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Saved comparison not found.")
    return {
        "id": r["id"],
        "title": r["title"],
        "notes": r["notes"] or "",
        "pinned": bool(r["pinned"]),
        "category": r["category"],
        "use_case": r["use_case"],
        "budget": r["budget"],
        "winner_name": r["winner_name"],
        "product_names": json.loads(r["product_names_json"] or "[]"),
        "weights": json.loads(r["weights_json"] or "{}"),
        "request_payload": json.loads(r["request_json"] or "{}"),
        "result_payload": json.loads(r["result_json"] or "{}"),
        "created_at": r["created_at"],
        "updated_at": r["updated_at"],
    }


@router.patch("/comparisons/{comparison_id}")
def update_saved_comparison(
    comparison_id: int,
    payload: UpdateComparisonRequest,
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM saved_comparisons WHERE id = ? AND user_id = ?",
            (comparison_id, current_user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Saved comparison not found.")

        new_title = payload.title.strip() if payload.title is not None else row["title"]
        new_notes = payload.notes.strip() if payload.notes is not None else row["notes"]
        new_pinned = (1 if payload.pinned else 0) if payload.pinned is not None else row["pinned"]
        now = utc_now()
        conn.execute(
            "UPDATE saved_comparisons SET title = ?, notes = ?, pinned = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (new_title, new_notes, new_pinned, now, comparison_id, current_user["id"]),
        )
    return {"id": comparison_id, "title": new_title, "notes": new_notes, "pinned": bool(new_pinned), "updated_at": now}


@router.delete("/comparisons/{comparison_id}")
def delete_saved_comparison(comparison_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        res = conn.execute(
            "DELETE FROM saved_comparisons WHERE id = ? AND user_id = ?",
            (comparison_id, current_user["id"]),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Saved comparison not found.")
    return {"message": "Saved comparison deleted."}


@router.post("/reports/export")
def export_report_from_payload(payload: ExportReportRequest):
    content, media_type, ext = build_report(
        title=payload.title,
        fmt=payload.format,
        result=payload.result_payload,
        notes=payload.notes,
        sections=payload.sections,
    )
    filename = _safe_filename(payload.title, ext)
    return Response(
        content=content.encode("utf-8"),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/comparisons/{comparison_id}/export")
def export_saved_comparison_report(
    comparison_id: int,
    format: str = Query(default="html"),
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        r = conn.execute(
            "SELECT * FROM saved_comparisons WHERE id = ? AND user_id = ?",
            (comparison_id, current_user["id"]),
        ).fetchone()
    if not r:
        raise HTTPException(status_code=404, detail="Saved comparison not found.")
    result = json.loads(r["result_json"] or "{}")
    content, media_type, ext = build_report(r["title"], format, result, r["notes"] or "")
    filename = _safe_filename(r["title"], ext)
    return Response(
        content=content.encode("utf-8"),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/dashboard/summary")
def get_dashboard_summary(current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        total_products = conn.execute(
            "SELECT COUNT(*) AS cnt FROM products WHERE user_id IS NULL OR user_id = ?", (uid,)
        ).fetchone()["cnt"]
        total_datasets = conn.execute(
            "SELECT COUNT(*) AS cnt FROM datasets WHERE user_id = ?", (uid,)
        ).fetchone()["cnt"]
        total_url_imports = conn.execute(
            "SELECT COUNT(*) AS cnt FROM products WHERE user_id = ? AND source_type = 'url'", (uid,)
        ).fetchone()["cnt"]
        cat_rows = conn.execute(
            "SELECT category, COUNT(*) AS count FROM products WHERE user_id IS NULL OR user_id = ? GROUP BY category ORDER BY count DESC",
            (uid,),
        ).fetchall()
        saved_rows = conn.execute(
            "SELECT id, title, pinned, category, use_case, budget, winner_name, product_names_json, result_json, updated_at FROM saved_comparisons WHERE user_id = ? ORDER BY pinned DESC, updated_at DESC",
            (uid,),
        ).fetchall()
        top_products_rows = conn.execute(
            "SELECT id, name, brand, category, price, rating, review_count, use_cases_json FROM products WHERE user_id IS NULL ORDER BY rating DESC, review_count DESC LIMIT 6"
        ).fetchall()

    completeness_vals = []
    conflicts_total = 0
    recent = []
    uc_counts: Counter = Counter()
    for r in saved_rows:
        res_obj = json.loads(r["result_json"] or "{}")
        dq = res_obj.get("data_quality") or {}
        comp = dq.get("average_completeness", 0)
        if comp:
            completeness_vals.append(comp)
        conflicts_total += dq.get("total_conflicts", 0)
        uc_counts[r["use_case"] or "General Use"] += 1
        if len(recent) < 5:
            recent.append({
                "id": r["id"],
                "title": r["title"],
                "pinned": bool(r["pinned"]),
                "category": r["category"] or "Mixed",
                "use_case": r["use_case"] or "General Use",
                "budget": r["budget"] or 0,
                "winner_name": r["winner_name"] or "",
                "winner_score": (res_obj.get("recommendation") or {}).get("winner_score", 0),
                "product_names": json.loads(r["product_names_json"] or "[]"),
                "updated_at": r["updated_at"],
            })

    avg_quality = round(sum(completeness_vals) / len(completeness_vals)) if completeness_vals else 91

    return {
        "metrics": {
            "saved_comparisons": len(saved_rows),
            "products_indexed": total_products,
            "datasets_uploaded": total_datasets,
            "url_imports": total_url_imports,
            "avg_data_quality": avg_quality,
            "conflicts_detected": conflicts_total,
        },
        "categories": [dict(r) for r in cat_rows],
        "use_case_distribution": [{"use_case": k, "count": v} for k, v in uc_counts.most_common()],
        "recent_comparisons": recent,
        "featured_products": [
            {
                "id": p["id"],
                "name": p["name"],
                "brand": p["brand"],
                "category": p["category"],
                "price": p["price"],
                "rating": p["rating"],
                "review_count": p["review_count"],
                "use_cases": json.loads(p["use_cases_json"] or "[]"),
            }
            for p in top_products_rows
        ],
    }
