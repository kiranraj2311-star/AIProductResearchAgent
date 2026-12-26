"""AI-powered Smart Product Research & Comparison Engine.

Capabilities:
- Natural-language query parsing (budget, category, use case, priorities, product names)
- Flexible product lookup across curated catalog, user-uploaded datasets, and live URLs
- Customer review sentiment scoring, aspect analysis, and frequent pros/cons extraction
- Weighted multi-criteria scoring (price/value, performance, durability, features, battery, reviews)
- Budget fit analysis & budget-friendly alternatives
- Use-case recommendation matrix (Student, Professional, Gaming, Photography, General Use)
- Missing & conflicting product information detection across sources
- Optional Groq LLM executive summary enrichment when GROQ_API_KEY is configured
"""

import os
import re
from collections import Counter
from typing import Dict, List, Optional, Tuple

from services.llm_service import generate_groq_comparison_analysis
from services.scraper_service import extract_product_from_url

DEFAULT_WEIGHTS = {
    "price": 25.0,
    "performance": 25.0,
    "durability": 15.0,
    "features": 15.0,
    "battery": 10.0,
    "reviews": 10.0,
}

USE_CASE_PROFILES = {
    "Student": {
        "weights": {"price": 30, "performance": 18, "durability": 12, "features": 13, "battery": 17, "reviews": 10},
        "focus": "value for money, all-day battery life, portability, and dependable ratings",
    },
    "Professional": {
        "weights": {"price": 15, "performance": 26, "durability": 20, "features": 17, "battery": 12, "reviews": 10},
        "focus": "reliability, sustained performance, durable build, and multitasking features",
    },
    "Gaming": {
        "weights": {"price": 18, "performance": 38, "durability": 12, "features": 14, "battery": 8, "reviews": 10},
        "focus": "raw performance, high refresh displays, thermal/gaming capability, and strong value",
    },
    "Photography": {
        "weights": {"price": 15, "performance": 22, "durability": 14, "features": 24, "battery": 10, "reviews": 15},
        "focus": "camera & display accuracy, creator features, performance, and trusted user feedback",
    },
    "General Use": {
        "weights": {"price": 25, "performance": 20, "durability": 15, "features": 15, "battery": 15, "reviews": 10},
        "focus": "balanced everyday reliability, comfort, battery longevity, and affordability",
    },
}

POSITIVE_WORDS = {
    "great", "best", "awesome", "amazing", "smooth", "fast", "solid", "stunning", "crisp",
    "bright", "unbeatable", "love", "unreal", "clean", "reliable", "dependable", "comfortable",
    "effortlessly", "outstanding", "stellar", "rich", "silences", "sharp", "value", "durable",
    "premium", "snappy", "quiet", "cool", "versatile", "vivid", "plush", "accurate", "insane",
    "super", "legendary", "worthy", "joy", "easily", "controlled", "ideal", "perfect",
}

NEGATIVE_WORDS = {
    "bad", "weak", "slow", "heavy", "loud", "dim", "mediocre", "dated", "poor", "short",
    "warm", "throttle", "limited", "pricey", "steep", "bulkier", "bulky", "delicate", "flexes",
    "washed", "glare", "struggle", "sluggish", "basic", "average", "extra", "dies", "drains",
    "nonexistent", "no ", "lack", "overheating", "modest", "bulky", "soft", "plain",
}

ADVANTAGE_PATTERNS = [
    ("Long battery life", ("battery", "hours", "two days", "all day", "mah", "fast charge", "120-hour")),
    ("Strong performance & speed", ("fast", "smooth", "effortlessly", "snappy", "fps", "chip", "snapdragon", "m3", "m2", "rtx", "zero lag")),
    ("Vibrant / sharp display", ("display", "screen", "oled", "amoled", "retina", "120hz", "144hz", "165hz", "sharp", "crisp", "bright", "colors")),
    ("Durable & premium build", ("build", "solid", "aluminum", "metal", "durable", "mil-std", "ip68", "ceramic", "steel", "tank", "hinge")),
    ("Excellent value for money", ("value", "price", "under", "unbeatable", "budget", "rupee", "half")),
    ("Great camera & media quality", ("camera", "photo", "video", "portrait", "night sight", "zoom", "mic", "anc", "sound", "speakers")),
    ("Lightweight & portable", ("light", "compact", "portable", "1.24", "162g", "one hand", "comfort", "plush")),
    ("Rich features & ports", ("ports", "upgradeable", "thunderbolt", "sd", "s pen", "dex", "multipoint", "updates", "eq")),
]

LIMITATION_PATTERNS = [
    ("Limited battery or slow charging", ("short battery", "dies quickly", "average battery", "drains", "slow charging", "25w", "23w", "without the charger", "5 hours")),
    ("Loud fans / thermal warmth", ("loud", "jet engine", "warm", "throttle", "overheating")),
    ("Missing ports / accessories", ("dongle", "only two", "no usb-c", "no adapter", "sold separately", "no wireless", "no bluetooth", "extra", "no speakers")),
    ("Mediocre display brightness / 60Hz", ("60hz", "dim", "250 nits", "washed out", "glare", "45% ntsc", "soft at 27")),
    ("Heavy / bulky form factor", ("heavy", "brick", "bulky", "bulkier", "2.3 kg", "not meant for commuting")),
    ("Non-upgradeable / fragile build", ("nonexistent", "plastic", "flexes", "delicate", "non-folding", "fingerprints")),
    ("Weak gaming or camera edge", ("struggle", "not built for heavy", "basic at night", "mediocre", "not the best choice for hardcore", "sluggish")),
    ("Higher price point", ("pricey", "steep", "expensive", "costs extra")),
]


def _load_available_products(conn, user_id: Optional[int] = None) -> List[dict]:
    from database import row_to_product

    if user_id is not None:
        rows = conn.execute(
            "SELECT * FROM products WHERE user_id IS NULL OR user_id = ? ORDER BY source_type, name",
            (user_id,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM products WHERE user_id IS NULL ORDER BY name").fetchall()
    return [row_to_product(r) for r in rows]


def parse_natural_query(query: str, conn, user_id: Optional[int] = None) -> dict:
    """Extracts budget (INR), category, use case, priorities, and matched products
    from a natural-language user prompt."""
    q = query.strip()
    ql = q.lower()

    # Budget extraction (supports "₹80,000", "80k", "1.2 lakh", "under 50000")
    budget = 0.0
    lakh_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l)\b", ql)
    k_match = re.search(r"(?:₹|rs\.?|inr|under|below|around|budget|max)?\s*(\d+(?:\.\d+)?)\s*k\b", ql)
    num_match = re.search(r"(?:₹|rs\.?|inr|under|below|around|budget|within)\s*([\d,]{4,9})", ql)

    if lakh_match:
        budget = float(lakh_match.group(1)) * 100_000
    elif k_match:
        budget = float(k_match.group(1)) * 1_000
    elif num_match:
        budget = float(num_match.group(1).replace(",", ""))

    # Category detection
    category = ""
    category_map = [
        ("Laptop", ("laptop", "ultrabook", "notebook", "macbook", "coding", "gaming laptop", "thinkpad", "victus", "vivobook", "loq", "ideapad", "omen", "xps", "surface laptop", "gram", "inbook", "magicbook", "yoga slim", "predator", "tuf", "zephyrus", "msi", "gigabyte", "aspire", "alienware", "razer blade", "chuwi", "avita", "fujitsu", "zebronics nbc")),
        ("Smartphone", ("phone", "smartphone", "mobile", "iphone", "galaxy", "oneplus", "pixel", "5g", "poco", "redmi", "xiaomi", "realme", "iqoo", "vivo", "oppo", "motorola", "cmf", "honor", "lava", "agni", "infinix", "tecno", "hmd", "nokia", "rog phone", "narzo", "fold", "flip", "razr", "redmagic", "xperia", "itel")),
        ("Headphones", ("headphone", "headset", "anc", "earphone", "earbud", "tws", "airpods", "audio", "sony xm", "bose", "boat", "jbl tune", "buds3", "nothing ear", "sennheiser", "audio-technica", "m50x", "hd 560s")),
        ("Accessories", ("accessory", "accessories", "charger", "adapter", "gan", "power bank", "powerbank", "mouse", "keyboard", "mechanical", "ssd", "hdd", "hard disk", "usb hub", "dongle", "stand", "backpack", "bag", "case", "cover", "speaker", "stylus", "pencil", "mic", "microphone", "webcam", "router", "wifi", "mesh", "controller", "dualsense", "kindle", "e-reader", "seagate", "belkin", "ugreen", "urbn", "elgato", "stream deck", "cooling pad", "rog ally", "legion go", "cosmic byte", "ant esports")),
        ("Tablet", ("tablet", "ipad", "tab", "note taking", "note-taking")),
        ("Monitor", ("monitor", "external display", "qhd", "165hz monitor", "180hz", "desk setup", "odyssey")),
        ("Smartwatch", ("smartwatch", "watch", "wear os", "fitness tracker", "amazfit", "apple watch", "noise", "fire-boltt", "fastrack", "colorfit")),
        ("Camera", ("camera", "mirrorless", "dslr", "vlogging", "vlog", "gopro", "action cam", "zv-e10", "eos r50")),
    ]
    for cat, keywords in category_map:
        if any(k in ql for k in keywords):
            category = cat
            break

    # Use case detection
    use_case = "General Use"
    if any(k in ql for k in ("student", "college", "study", "coding", "university", "lecture", "school")):
        use_case = "Student"
    elif any(k in ql for k in ("gaming", "gamer", "fps", "rtx", "esports", "aaa")):
        use_case = "Gaming"
    elif any(k in ql for k in ("photo", "camera", "creator", "video edit", "editing", "design", "vlog")):
        use_case = "Photography"
    elif any(k in ql for k in ("work", "office", "professional", "business", "developer", "meeting", "travel")):
        use_case = "Professional"

    # Priority weight adjustments
    weights = dict(USE_CASE_PROFILES[use_case]["weights"])
    if any(k in ql for k in ("battery", "long lasting", "all day")):
        weights["battery"] = min(40, weights["battery"] + 12)
    if any(k in ql for k in ("cheap", "budget", "value", "affordable", "under")):
        weights["price"] = min(45, weights["price"] + 10)
    if any(k in ql for k in ("durable", "build", "tough", "reliable", "long term", "ip68")):
        weights["durability"] = min(35, weights["durability"] + 12)
    if any(k in ql for k in ("fast", "powerful", "performance", "speed", "heavy")):
        weights["performance"] = min(45, weights["performance"] + 10)

    # Match catalog products accurately (handles model numbers like "15", "16", "4", "m2", "s25")
    all_products = _load_available_products(conn, user_id)
    q_words = set(re.findall(r"[a-z0-9]+", ql))
    stop_tokens = {"the", "and", "for", "with", "gen", "inch", "5g", "usb", "kit", "pro", "plus", "mini", "max"}
    mentioned = []
    for p in all_products:
        pname = p["name"].lower()
        pbrand = (p.get("brand") or "").lower()
        # Name without leading brand, e.g. "apple iphone 15" -> "iphone 15"
        short_name = re.sub(rf"^{re.escape(pbrand)}\s+", "", pname).strip() if pbrand else pname
        short_base = re.sub(r"\s*\([^)]*\)", "", short_name).strip()
        all_tokens = [t for t in re.split(r"[^a-z0-9]+", short_base) if t and t not in stop_tokens and (len(t) >= 2 or t.isdigit())]
        # Require exact word-boundary hit on tokens
        token_hits = sum(1 for t in all_tokens if t in q_words)
        exact_hit = (pname in ql) or (len(short_base) >= 5 and re.search(rf"\b{re.escape(short_base)}\b", ql))
        num_hit_bonus = sum(1.5 for t in all_tokens if any(ch.isdigit() for ch in t) and t in q_words)

        if exact_hit:
            mentioned.append((12.0 + token_hits + num_hit_bonus, p))
        elif all_tokens and token_hits >= 2 and (token_hits / len(all_tokens)) >= 0.5:
            mentioned.append((5.0 + token_hits + num_hit_bonus, p))
        elif pbrand and len(pbrand) >= 4 and pbrand in q_words and (not category or p["category"] == category):
            mentioned.append((2.0 + token_hits, p))

    if mentioned:
        # Prefer strong exact/multi-token matches over weak brand-only matches
        mentioned.sort(key=lambda x: (x[0], x[1].get("rating", 0)), reverse=True)
        strong = [x for x in mentioned if x[0] >= 5.0]
        pool = strong if len(strong) >= 2 else mentioned
        selected = []
        seen_ids = set()
        for _, p in pool:
            if p["id"] not in seen_ids:
                selected.append(p)
                seen_ids.add(p["id"])
            if len(selected) >= 4:
                break
    else:
        candidates = [p for p in all_products if (not category or p["category"] == category)]
        if budget > 0:
            within = [p for p in candidates if p["price"] <= budget * 1.15]
            candidates = within if len(within) >= 2 else candidates
        candidates.sort(
            key=lambda p: (
                1 if use_case in p.get("use_cases", []) else 0,
                p.get("scores", {}).get("performance", 70) + p.get("rating", 4.0) * 10,
            ),
            reverse=True,
        )
        selected = candidates[:3]

    # Ensure we always return at least 2 suggestions if available
    if len(selected) < 2 and len(all_products) >= 2:
        existing_ids = {p["id"] for p in selected}
        for p in all_products:
            if p["id"] not in existing_ids:
                selected.append(p)
            if len(selected) >= 3:
                break

    detected_hints = []
    if budget > 0:
        detected_hints.append(f"Budget ≤ ₹{int(budget):,}")
    if category:
        detected_hints.append(f"Category: {category}")
    detected_hints.append(f"Use Case: {use_case}")

    return {
        "query": q,
        "budget": budget,
        "category": category or (selected[0]["category"] if selected else "General"),
        "use_case": use_case,
        "weights": weights,
        "detected_hints": detected_hints,
        "suggested_products": [{"id": p["id"], "name": p["name"], "category": p["category"], "price": p["price"]} for p in selected],
    }


def _resolve_products(product_queries: List[str], conn, user_id: Optional[int] = None) -> List[dict]:
    all_products = _load_available_products(conn, user_id)
    resolved: List[dict] = []
    seen_ids = set()

    for raw in product_queries:
        item = (raw or "").strip()
        if not item:
            continue

        # Direct URL ingestion
        if item.startswith(("http://", "https://")) or re.match(r"^[a-z0-9-]+\.[a-z]{2,}/", item.lower()):
            try:
                p = extract_product_from_url(item)
                if p["id"] not in seen_ids:
                    resolved.append(p)
                    seen_ids.add(p["id"])
                continue
            except Exception:
                pass

        # Exact ID match
        by_id = next((p for p in all_products if p["id"] == item), None)
        if by_id:
            if by_id["id"] not in seen_ids:
                resolved.append(by_id)
                seen_ids.add(by_id["id"])
            continue

        # Exact/case-insensitive name match
        il = item.lower()
        by_name = next((p for p in all_products if p["name"].lower() == il), None)
        if by_name:
            if by_name["id"] not in seen_ids:
                resolved.append(by_name)
                seen_ids.add(by_name["id"])
            continue

        # Token similarity match
        q_tokens = set(re.findall(r"[a-z0-9]+", il))
        best_p = None
        best_score = 0.0
        for p in all_products:
            if p["id"] in seen_ids:
                continue
            p_tokens = set(re.findall(r"[a-z0-9]+", f"{p['name']} {p.get('brand', '')} {p['category']}".lower()))
            overlap = len(q_tokens & p_tokens)
            substring_bonus = 2.0 if (il in p["name"].lower() or p["name"].lower() in il) else 0.0
            score = overlap / max(1, len(q_tokens)) + substring_bonus
            if score > best_score and (overlap >= 1 or substring_bonus > 0):
                best_score = score
                best_p = p

        if best_p and best_score >= 0.45:
            resolved.append(best_p)
            seen_ids.add(best_p["id"])
        else:
            # Synthesize a graceful custom placeholder so user-typed unknown products still work!
            synth_id = f"custom-{re.sub(r'[^a-z0-9]+', '-', il).strip('-')[:24]}"
            if synth_id in seen_ids:
                continue
            resolved.append({
                "id": synth_id,
                "name": item,
                "brand": item.split()[0] if item.split() else "Custom",
                "category": "Custom Entry",
                "price": 0.0,
                "price_currency": "INR",
                "source_type": "custom",
                "source_url": "",
                "rating": 4.0,
                "review_count": 0,
                "specs": {"note": "Not found in indexed catalog or uploaded datasets. Upload a CSV/JSON dataset or paste a product URL for richer specs."},
                "scores": {"performance": 70, "durability": 70, "features": 70, "battery": 70, "portability": 70, "gaming": 65, "camera_audio": 70},
                "use_cases": ["General Use"],
                "sources": [{"source": "User Input", "price": 0}],
                "missing_fields": ["price", "processor", "ram", "storage", "display", "battery", "weight", "warranty", "reviews"],
                "reviews": [],
            })
            seen_ids.add(synth_id)

    return resolved[:5]


def _analyze_reviews(product: dict) -> dict:
    reviews = product.get("reviews", []) or []
    base_rating = float(product.get("rating", 4.0))
    total_count = int(product.get("review_count", len(reviews)))

    positive_reviews = []
    neutral_reviews = []
    negative_reviews = []
    aspect_sentiment: Dict[str, List[int]] = {}
    adv_counter: Counter = Counter()
    lim_counter: Counter = Counter()

    for rev in reviews:
        text = f"{rev.get('title', '')} {rev.get('text', '')}".strip()
        tl = text.lower()
        r = int(round(float(rev.get("rating", 4))))
        pos_hits = sum(1 for w in POSITIVE_WORDS if re.search(rf"\b{re.escape(w.strip())}\b", tl))
        neg_hits = sum(1 for w in NEGATIVE_WORDS if re.search(rf"\b{re.escape(w.strip())}\b", tl))

        if r >= 4 or (r == 3 and pos_hits > neg_hits + 1):
            sentiment = "positive"
            positive_reviews.append(rev)
        elif r <= 2 or neg_hits > pos_hits + 1:
            sentiment = "negative"
            negative_reviews.append(rev)
        else:
            sentiment = "neutral"
            neutral_reviews.append(rev)

        aspect = (rev.get("aspect") or "general").title()
        aspect_sentiment.setdefault(aspect, []).append(
            100 if sentiment == "positive" else (55 if sentiment == "neutral" else 20)
        )

        if sentiment in ("positive", "neutral"):
            for label, keys in ADVANTAGE_PATTERNS:
                if any(k in tl for k in keys):
                    adv_counter[label] += 1
        if sentiment in ("negative", "neutral") or any(w in tl for w in ("though", "but", "however", "only")):
            for label, keys in LIMITATION_PATTERNS:
                if any(k in tl for k in keys):
                    lim_counter[label] += 1

    sample_n = len(reviews)
    if sample_n > 0:
        pos_pct = round(len(positive_reviews) / sample_n * 100)
        neg_pct = round(len(negative_reviews) / sample_n * 100)
        neu_pct = max(0, 100 - pos_pct - neg_pct)
    else:
        # Derive realistic distribution hint from aggregate rating
        pos_pct = min(90, max(45, int(round((base_rating / 5.0) * 88))))
        neg_pct = max(4, int(round((5.0 - base_rating) * 10)))
        neu_pct = max(0, 100 - pos_pct - neg_pct)

    # Synthetic star rating breakdown calibrated to average rating
    rating_dist = {
        "5": min(85, max(20, int(round(pos_pct * 0.78)))),
        "4": max(5, int(round(pos_pct * 0.22))),
        "3": max(3, neu_pct),
        "2": max(1, int(round(neg_pct * 0.55))),
        "1": max(1, int(round(neg_pct * 0.45))),
    }
    r_sum = sum(rating_dist.values())
    if r_sum > 0:
        rating_dist = {k: round(v / r_sum * 100) for k, v in rating_dist.items()}
        diff = 100 - sum(rating_dist.values())
        if diff != 0:
            rating_dist["5"] = max(0, rating_dist["5"] + diff)

    advantages = [{"label": label, "mentions": cnt, "share_pct": round(cnt / max(1, sample_n) * 100)} for label, cnt in adv_counter.most_common(4)]
    limitations = [{"label": label, "mentions": cnt, "share_pct": round(cnt / max(1, sample_n) * 100)} for label, cnt in lim_counter.most_common(4)]

    if not advantages:
        advantages = [{"label": f"Solid overall rating ({base_rating}/5)", "mentions": 1, "share_pct": 100}]
    if not limitations:
        limitations = [{"label": "Limited negative feedback samples available", "mentions": 0, "share_pct": 0}]

    positive_summary = (
        f"Customers consistently praise {', '.join(a['label'].lower() for a in advantages[:2])}."
        if sample_n > 0
        else f"Aggregate rating of {base_rating}/5 indicates generally satisfied buyers; upload reviews for deeper aspect mining."
    )
    negative_summary = (
        f"Recurring caveats center on {', '.join(l['label'].lower() for l in limitations[:2])}."
        if lim_counter
        else "Few recurring complaints were detected in the available feedback."
    )

    aspect_scores = {k: round(sum(v) / len(v)) for k, v in aspect_sentiment.items()}

    return {
        "average_rating": base_rating,
        "total_reviews": total_count,
        "analyzed_sample_count": sample_n,
        "sentiment": {"positive": pos_pct, "neutral": neu_pct, "negative": neg_pct},
        "rating_distribution": rating_dist,
        "aspect_scores": aspect_scores,
        "advantages": advantages,
        "limitations": limitations,
        "positive_summary": positive_summary,
        "negative_summary": negative_summary,
        "top_positive_quote": positive_reviews[0] if positive_reviews else None,
        "top_negative_quote": (negative_reviews[0] if negative_reviews else (neutral_reviews[0] if neutral_reviews else None)),
        "reviews": reviews,
    }


def _compute_price_value_score(product: dict, all_products: List[dict], budget: float) -> float:
    price = float(product.get("price") or 0)
    if price <= 0:
        return 60.0
    valid_prices = [float(p["price"]) for p in all_products if float(p.get("price") or 0) > 0]
    min_p = min(valid_prices) if valid_prices else price
    max_p = max(valid_prices) if valid_prices else price
    if max_p == min_p:
        rel_score = 82.0
    else:
        rel_score = 96.0 - ((price - min_p) / (max_p - min_p)) * 34.0

    # Reward products fitting cleanly inside user budget; penalize overshooting
    if budget > 0:
        if price <= budget:
            ratio = price / budget
            # Sweet spot: using 65-95% of budget maximizes value without overspending
            budget_bonus = 6.0 if ratio >= 0.55 else 3.0
            rel_score = min(99.0, rel_score + budget_bonus)
        else:
            over_pct = (price - budget) / budget
            rel_score = max(18.0, rel_score - min(50.0, over_pct * 65.0))

    return round(max(10.0, min(99.0, rel_score)), 1)


def _normalize_weights(raw_weights: Optional[dict], use_case: str) -> Dict[str, float]:
    base = dict(USE_CASE_PROFILES.get(use_case, USE_CASE_PROFILES["General Use"])["weights"])
    if raw_weights:
        for k in DEFAULT_WEIGHTS:
            if k in raw_weights and raw_weights[k] is not None:
                base[k] = max(0.0, float(raw_weights[k]))
    total = sum(base.values())
    if total <= 0:
        return dict(DEFAULT_WEIGHTS)
    return {k: round((v / total) * 100.0, 1) for k, v in base.items()}


def _detect_data_quality(products: List[dict]) -> dict:
    all_spec_keys = sorted({k for p in products for k in (p.get("specs") or {}).keys()})
    product_audits = []
    conflicts = []
    missing_summary = []

    for p in products:
        specs = p.get("specs") or {}
        declared_missing = list(p.get("missing_fields") or [])
        cross_missing = [k for k in all_spec_keys if k not in specs and k != "note" and k != "source_domain"]
        combined_missing = sorted(set(declared_missing + cross_missing))

        # Completeness score
        denom = max(1, len(all_spec_keys) + 2)
        present = len(specs) + (1 if float(p.get("price") or 0) > 0 else 0) + (1 if p.get("reviews") else 0)
        completeness = max(18, min(100, int(round((present / denom) * 100))))

        # Source conflict detection
        sources = p.get("sources") or []
        p_conflicts = []
        if len(sources) >= 2:
            field_values: Dict[str, List[Tuple[str, str]]] = {}
            for s in sources:
                sname = str(s.get("source", "Source"))
                for fk, fv in s.items():
                    if fk in ("source", "url", "status") or fv in ("", None):
                        continue
                    field_values.setdefault(fk, []).append((sname, str(fv)))
            for fk, vals in field_values.items():
                unique_vals = {v for _, v in vals}
                if len(unique_vals) > 1:
                    severity = "high" if fk in ("display", "refresh_rate", "warranty", "contrast") else "medium"
                    if fk == "price":
                        nums = []
                        for _, v in vals:
                            try:
                                nums.append(float(re.sub(r"[^\d.]", "", v)))
                            except ValueError:
                                pass
                        if len(nums) >= 2 and max(nums) > 0:
                            diff_pct = (max(nums) - min(nums)) / max(nums) * 100
                            severity = "high" if diff_pct >= 12 else ("medium" if diff_pct >= 5 else "low")
                    conflict_obj = {
                        "product_name": p["name"],
                        "field": fk.replace("_", " ").title(),
                        "severity": severity,
                        "values": [{"source": sname, "value": val} for sname, val in vals],
                        "summary": f"Differing {fk.replace('_', ' ')} reported across {len(vals)} sources.",
                    }
                    p_conflicts.append(conflict_obj)
                    conflicts.append(conflict_obj)

        product_audits.append({
            "product_id": p["id"],
            "product_name": p["name"],
            "source_type": p.get("source_type", "catalog"),
            "source_count": len(sources),
            "completeness_score": completeness,
            "missing_fields": [m.replace("_", " ").title() for m in combined_missing[:8]],
            "conflict_count": len(p_conflicts),
            "has_reviews": len(p.get("reviews") or []) > 0,
        })

        if combined_missing:
            missing_summary.append({
                "product_name": p["name"],
                "missing_fields": [m.replace("_", " ").title() for m in combined_missing[:8]],
            })

    avg_completeness = round(
        sum(a["completeness_score"] for a in product_audits) / max(1, len(product_audits))
    )

    return {
        "average_completeness": avg_completeness,
        "total_conflicts": len(conflicts),
        "total_missing_items": sum(len(m["missing_fields"]) for m in missing_summary),
        "product_audits": product_audits,
        "conflicts": conflicts,
        "missing_summary": missing_summary,
    }


def _build_comparison_table(products: List[dict], metric_scores: Dict[str, dict], budget: float) -> List[dict]:
    def parse_storage_gb(val):
        s = str(val or "").lower()
        m = re.search(r"(\d+(?:\.\d+)?)\s*(tb|gb|mb)", s)
        if not m:
            return None
        num, unit = float(m.group(1)), m.group(2)
        return num * 1024 if unit == "tb" else (num / 1024 if unit == "mb" else num)

    def parse_ram_gb(val):
        s = str(val or "").lower()
        m = re.search(r"(\d+(?:\.\d+)?)\s*gb", s)
        return float(m.group(1)) if m else None

    def parse_weight_g(val):
        s = str(val or "").lower()
        m = re.search(r"(\d+(?:\.\d+)?)\s*(kg|g)\b", s)
        if not m:
            return None
        num, unit = float(m.group(1)), m.group(2)
        return num * 1000 if unit == "kg" else num

    def parse_battery_comparable(val):
        s = str(val or "").lower()
        m_mah = re.search(r"(\d+(?:\.\d+)?)\s*mah", s)
        if m_mah:
            return ("mah", float(m_mah.group(1)))
        m_wh = re.search(r"(\d+(?:\.\d+)?)\s*wh", s)
        if m_wh:
            return ("wh", float(m_wh.group(1)))
        m_hr = re.search(r"(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)", s)
        if m_hr:
            return ("hr", float(m_hr.group(1)))
        return None

    rows = []

    def add_row(group: str, label: str, values: List[str], winner_idx: Optional[int] = None):
        non_empty = {str(v).strip().lower() for v in values}
        rows.append({
            "group": group,
            "label": label,
            "values": values,
            "winner_product_id": products[winner_idx]["id"] if (winner_idx is not None and 0 <= winner_idx < len(products)) else None,
            "differs": len(non_empty) > 1,
        })

    # Overview rows
    prices = [float(p.get("price") or 0) for p in products]
    valid_price_idx = [i for i, pr in enumerate(prices) if pr > 0]
    cheapest_idx = None
    if len(valid_price_idx) >= 2 and len({prices[i] for i in valid_price_idx}) > 1:
        cheapest_idx = min(valid_price_idx, key=lambda i: prices[i])
    add_row("Overview", "Price (INR)", [f"₹{int(pr):,}" if pr > 0 else "Not listed" for pr in prices], cheapest_idx)

    if budget > 0:
        status_vals = []
        for pr in prices:
            if pr <= 0:
                status_vals.append("Unknown")
            elif pr <= budget:
                status_vals.append(f"Under budget (₹{int(budget - pr):,} left)")
            else:
                status_vals.append(f"Over by ₹{int(pr - budget):,}")
        add_row("Overview", "Budget Fit", status_vals, cheapest_idx)

    ratings = [float(p.get("rating") or 0) for p in products]
    best_r_idx = max(range(len(products)), key=lambda i: ratings[i]) if (products and len(set(ratings)) > 1) else None
    add_row("Overview", "Customer Rating", [f"{p.get('rating', 0)}/5 ({int(p.get('review_count', 0)):,} reviews)" for p in products], best_r_idx)
    add_row("Overview", "Category & Brand", [f"{p.get('brand', '')} · {p.get('category', '')}".strip(" ·") for p in products], None)
    add_row("Overview", "Data Source", [p.get("source_type", "catalog").title() for p in products], None)

    # Dimension scores
    for dim_key, dim_label in [
        ("weighted_total", "Overall Weighted Score"),
        ("price", "Price & Value Score"),
        ("performance", "Performance Score"),
        ("durability", "Durability Score"),
        ("features", "Features Score"),
        ("battery", "Battery & Longevity"),
        ("reviews", "Customer Review Score"),
    ]:
        vals = [metric_scores[p["id"]][dim_key] for p in products]
        best_i = max(range(len(vals)), key=lambda i: vals[i]) if len(set(vals)) > 1 else None
        add_row("Scores", dim_label, [f"{v}/100" for v in vals], best_i)

    # Technical Specifications (union across products) with unit-safe comparisons
    spec_keys = sorted({k for p in products for k in (p.get("specs") or {}).keys()})
    for sk in spec_keys:
        if sk == "note":
            continue
        raw_vals = [str((p.get("specs") or {}).get(sk, "Not specified")) for p in products]
        win_i = None
        if sk == "storage":
            parsed = [(i, parse_storage_gb(v)) for i, v in enumerate(raw_vals) if v != "Not specified"]
            parsed = [(i, n) for i, n in parsed if n is not None]
            if len(parsed) >= 2 and len({n for _, n in parsed}) > 1:
                win_i = max(parsed, key=lambda x: x[1])[0]
        elif sk == "ram":
            parsed = [(i, parse_ram_gb(v)) for i, v in enumerate(raw_vals) if v != "Not specified"]
            parsed = [(i, n) for i, n in parsed if n is not None]
            if len(parsed) >= 2 and len({n for _, n in parsed}) > 1:
                win_i = max(parsed, key=lambda x: x[1])[0]
        elif sk == "battery":
            parsed = [(i, parse_battery_comparable(v)) for i, v in enumerate(raw_vals) if v != "Not specified"]
            parsed = [(i, b) for i, b in parsed if b is not None]
            units = {b[0] for _, b in parsed}
            if len(parsed) >= 2 and len(units) == 1 and len({b[1] for _, b in parsed}) > 1:
                win_i = max(parsed, key=lambda x: x[1][1])[0]
        elif sk == "weight":
            parsed = [(i, parse_weight_g(v)) for i, v in enumerate(raw_vals) if v != "Not specified"]
            parsed = [(i, n) for i, n in parsed if n is not None]
            if len(parsed) >= 2 and len({n for _, n in parsed}) > 1:
                win_i = min(parsed, key=lambda x: x[1])[0]
        add_row("Specifications", sk.replace("_", " ").title(), raw_vals, win_i)

    return rows


def _optional_groq_summary(winner: dict, runner_up: Optional[dict], use_case: str, budget: float, reasons: List[str]) -> Optional[str]:
    """Backward-compatible wrapper around the structured Groq Llama service."""
    ranked_subset = [winner] + ([runner_up] if runner_up else [])
    analysis, _ = generate_groq_comparison_analysis(
        ranked_products=ranked_subset,
        use_case=use_case,
        budget=budget,
        detected_category=winner.get("category", "Mixed"),
        weights_used=DEFAULT_WEIGHTS,
        deterministic_reasons=reasons,
        confidence=80,
        score_gap=0.0,
        data_quality={},
    )
    return analysis["summary"] if analysis else None


def _budget_alternatives(all_products: List[dict], selected_ids: set, category: str, budget: float) -> List[dict]:
    if budget <= 0:
        return []
    alts = [
        p for p in all_products
        if p["id"] not in selected_ids
        and (not category or category == "Mixed" or p["category"] == category)
        and 0 < float(p.get("price") or 0) <= budget
    ]
    alts.sort(key=lambda p: (p.get("rating", 0) * 15 + p.get("scores", {}).get("performance", 70)), reverse=True)
    return [
        {
            "id": p["id"],
            "name": p["name"],
            "price": p["price"],
            "rating": p["rating"],
            "category": p["category"],
            "savings": round(budget - float(p["price"]), 0),
        }
        for p in alts[:3]
    ]


def generate_rich_comparison(
    product_queries: List[str],
    budget: float = 0,
    use_case: str = "Student",
    weights: Optional[dict] = None,
    natural_query: str = "",
    user_id: Optional[int] = None,
    conn=None,
) -> dict:
    """Runs the complete multi-criteria AI comparison pipeline."""
    from database import get_db

    if conn is None:
        with get_db() as new_conn:
            return generate_rich_comparison(
                product_queries=product_queries,
                budget=budget,
                use_case=use_case,
                weights=weights,
                natural_query=natural_query,
                user_id=user_id,
                conn=new_conn,
            )

    parsed_nl = None
    if natural_query and natural_query.strip():
        parsed_nl = parse_natural_query(natural_query, conn, user_id)
        if not product_queries or len([x for x in product_queries if x.strip()]) < 2:
            product_queries = [s["name"] for s in parsed_nl["suggested_products"]]
        if budget <= 0 and parsed_nl["budget"] > 0:
            budget = parsed_nl["budget"]
        if use_case == "Student" and parsed_nl["use_case"]:
            use_case = parsed_nl["use_case"]
        if not weights:
            weights = parsed_nl["weights"]

    products = _resolve_products(product_queries, conn, user_id)
    if len(products) < 2:
        raise ValueError("Please provide at least two valid products (names, URLs, or a natural-language query).")

    norm_weights = _normalize_weights(weights, use_case)
    all_products = _load_available_products(conn, user_id)

    review_analyses: Dict[str, dict] = {}
    metric_scores: Dict[str, dict] = {}
    enriched_products = []

    for p in products:
        pid = p["id"]
        rev_analysis = _analyze_reviews(p)
        review_analyses[pid] = rev_analysis

        raw_scores = p.get("scores") or {}
        price_val = _compute_price_value_score(p, products, budget)
        perf_val = float(raw_scores.get("performance", 72))
        dur_val = float(raw_scores.get("durability", 74))
        feat_val = float(raw_scores.get("features", 74))
        batt_val = float(raw_scores.get("battery", 74))
        rev_val = round(min(99.0, float(p.get("rating", 4.0)) * 18.0 + rev_analysis["sentiment"]["positive"] * 0.12), 1)

        weighted_total = round(
            (price_val * norm_weights["price"]
             + perf_val * norm_weights["performance"]
             + dur_val * norm_weights["durability"]
             + feat_val * norm_weights["features"]
             + batt_val * norm_weights["battery"]
             + rev_val * norm_weights["reviews"]) / 100.0,
            1,
        )

        dims = {
            "price": round(price_val, 1),
            "performance": round(perf_val, 1),
            "durability": round(dur_val, 1),
            "features": round(feat_val, 1),
            "battery": round(batt_val, 1),
            "reviews": round(rev_val, 1),
            "weighted_total": weighted_total,
        }
        metric_scores[pid] = dims

        pr = float(p.get("price") or 0)
        if budget > 0 and pr > 0:
            if pr <= budget:
                budget_status = "under"
                budget_delta = round(budget - pr, 0)
            elif pr <= budget * 1.1:
                budget_status = "near"
                budget_delta = round(pr - budget, 0)
            else:
                budget_status = "over"
                budget_delta = round(pr - budget, 0)
        else:
            budget_status = "unspecified"
            budget_delta = 0

        enriched_products.append({
            **p,
            "dimension_scores": dims,
            "budget_status": budget_status,
            "budget_delta": budget_delta,
            "review_analysis": rev_analysis,
        })

    # Rank products by weighted total
    ranked = sorted(enriched_products, key=lambda x: x["dimension_scores"]["weighted_total"], reverse=True)
    winner = ranked[0]
    runner_up = ranked[1] if len(ranked) > 1 else None
    gap = round(winner["dimension_scores"]["weighted_total"] - (runner_up["dimension_scores"]["weighted_total"] if runner_up else 0), 1)
    confidence = min(97, max(62, int(round(72 + gap * 2.4))))

    # Supporting reasons for final recommendation
    reasons = []
    w_scores = winner["dimension_scores"]
    best_dim = max(["price", "performance", "durability", "features", "battery", "reviews"], key=lambda k: w_scores[k])
    reasons.append(f"Achieved the highest weighted score ({w_scores['weighted_total']}/100) tailored for {use_case} priorities, leading in {best_dim} ({w_scores[best_dim]}/100).")
    if budget > 0 and winner["price"] > 0:
        if winner["budget_status"] == "under":
            reasons.append(f"Fits comfortably within your ₹{int(budget):,} budget at ₹{int(winner['price']):,}, leaving ₹{int(winner['budget_delta']):,} headroom.")
        elif winner["budget_status"] == "near":
            reasons.append(f"Sits just {round(winner['budget_delta'] / budget * 100, 1)}% above your target budget (₹{int(winner['price']):,}) while delivering superior overall scores.")
        else:
            reasons.append(f"Exceeds your ₹{int(budget):,} budget by ₹{int(winner['budget_delta']):,}; consider the Best Value pick or budget alternatives below if strict cost control is required.")
    w_rev = winner["review_analysis"]
    reasons.append(f"Backed by {w_rev['average_rating']}/5 customer rating with {w_rev['sentiment']['positive']}% positive review sentiment.")
    if w_rev["advantages"]:
        reasons.append(f"Top praised strength: {w_rev['advantages'][0]['label']}.")
    if runner_up:
        ru_lead = max(
            ["price", "performance", "durability", "features", "battery", "reviews"],
            key=lambda k: runner_up["dimension_scores"][k] - winner["dimension_scores"][k],
        )
        if runner_up["dimension_scores"][ru_lead] > winner["dimension_scores"][ru_lead]:
            reasons.append(f"Trade-off: {runner_up['name']} edges ahead in {ru_lead} ({runner_up['dimension_scores'][ru_lead]} vs {winner['dimension_scores'][ru_lead]}).")

    # Category awards
    awards = {
        "overall_pick": {"product_id": winner["id"], "name": winner["name"], "score": w_scores["weighted_total"]},
        "best_value": {"product_id": max(enriched_products, key=lambda x: x["dimension_scores"]["price"])["id"], "name": max(enriched_products, key=lambda x: x["dimension_scores"]["price"])["name"], "score": max(x["dimension_scores"]["price"] for x in enriched_products)},
        "top_performance": {"product_id": max(enriched_products, key=lambda x: x["dimension_scores"]["performance"])["id"], "name": max(enriched_products, key=lambda x: x["dimension_scores"]["performance"])["name"], "score": max(x["dimension_scores"]["performance"] for x in enriched_products)},
        "most_durable": {"product_id": max(enriched_products, key=lambda x: x["dimension_scores"]["durability"])["id"], "name": max(enriched_products, key=lambda x: x["dimension_scores"]["durability"])["name"], "score": max(x["dimension_scores"]["durability"] for x in enriched_products)},
        "best_battery": {"product_id": max(enriched_products, key=lambda x: x["dimension_scores"]["battery"])["id"], "name": max(enriched_products, key=lambda x: x["dimension_scores"]["battery"])["name"], "score": max(x["dimension_scores"]["battery"] for x in enriched_products)},
    }

    # Use-case recommendation matrix (which product wins for EACH persona)
    use_case_matrix = []
    for uc_name, uc_info in USE_CASE_PROFILES.items():
        uw = _normalize_weights(uc_info["weights"], uc_name)
        uc_scored = []
        for ep in enriched_products:
            ds = ep["dimension_scores"]
            sc = round(
                (ds["price"] * uw["price"]
                 + ds["performance"] * uw["performance"]
                 + ds["durability"] * uw["durability"]
                 + ds["features"] * uw["features"]
                 + ds["battery"] * uw["battery"]
                 + ds["reviews"] * uw["reviews"]) / 100.0,
                1,
            )
            uc_scored.append((sc, ep))
        uc_scored.sort(key=lambda t: t[0], reverse=True)
        best_sc, best_ep = uc_scored[0]
        use_case_matrix.append({
            "use_case": uc_name,
            "focus": uc_info["focus"],
            "winner_id": best_ep["id"],
            "winner_name": best_ep["name"],
            "score": best_sc,
            "is_selected": uc_name == use_case,
        })

    categories = {p["category"] for p in products}
    detected_category = next(iter(categories)) if len(categories) == 1 else "Mixed"

    data_quality = _detect_data_quality(products)
    comparison_table = _build_comparison_table(products, metric_scores, budget)
    alternatives = _budget_alternatives(all_products, {p["id"] for p in products}, detected_category, budget)

    llm_analysis, llm_meta = generate_groq_comparison_analysis(
        ranked_products=ranked,
        use_case=use_case,
        budget=budget,
        detected_category=detected_category,
        weights_used=norm_weights,
        deterministic_reasons=reasons,
        confidence=confidence,
        score_gap=gap,
        data_quality=data_quality,
    )
    llm_summary = llm_analysis["summary"] if llm_analysis else None
    default_summary = (
        f"For {use_case} needs"
        f"{f' within a ₹{int(budget):,} budget' if budget > 0 else ''}, "
        f"{winner['name']} stands out with a weighted score of {w_scores['weighted_total']}/100, "
        f"combining strong {best_dim} performance and {winner['review_analysis']['sentiment']['positive']}% positive customer sentiment."
    )
    ai_engine_label = (
        f"Groq ({llm_meta['model']}) + Multi-Criteria Engine"
        if llm_meta.get("used")
        else "ResearchAI Multi-Criteria Engine"
    )

    return {
        "detected_category": detected_category,
        "budget": budget,
        "use_case": use_case,
        "weights_used": norm_weights,
        "parsed_query": parsed_nl,
        "products": enriched_products,
        "ranking": [
            {
                "rank": idx + 1,
                "product_id": ep["id"],
                "name": ep["name"],
                "price": ep["price"],
                "weighted_score": ep["dimension_scores"]["weighted_total"],
                "budget_status": ep["budget_status"],
            }
            for idx, ep in enumerate(ranked)
        ],
        "recommendation": {
            "winner_id": winner["id"],
            "winner_name": winner["name"],
            "winner_price": winner["price"],
            "winner_score": w_scores["weighted_total"],
            "runner_up_name": runner_up["name"] if runner_up else None,
            "score_gap": gap,
            "confidence": confidence,
            "summary": llm_summary or default_summary,
            "ai_engine": ai_engine_label,
            "llm_analysis": llm_analysis,
            "llm_meta": llm_meta,
            "reasons": reasons,
            "awards": awards,
            "budget_alternatives": alternatives,
        },
        "use_case_matrix": use_case_matrix,
        "comparison_table": comparison_table,
        "data_quality": data_quality,
    }


def generate_comparison(product1: str, product2: str, budget: float, useCase: str):
    """Legacy entrypoint kept compatible with the original POST /compare route."""
    return generate_rich_comparison(
        product_queries=[product1, product2],
        budget=budget,
        use_case=useCase,
    )
