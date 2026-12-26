"""Safe, SSRF-guarded URL extractor for collecting permitted product metadata
(JSON-LD Product schema, OpenGraph tags, HTML spec tables, prices, and review snippets)."""

import ipaddress
import json
import re
import socket
import uuid
from typing import Dict, List, Optional
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

USER_AGENT = (
    "ResearchAI-ProductAgent/1.0 (+http://localhost:5173; educational product comparison research)"
)


def _is_safe_public_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    hostname = parsed.hostname
    if not hostname:
        return False
    if hostname.lower() in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
        return False
    try:
        addr_info = socket.getaddrinfo(hostname, None)
        for info in addr_info:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
    except Exception:
        # If DNS resolution fails (e.g., offline), allow the fetch to fail cleanly later
        return True
    return True


def _extract_price(text: str) -> float:
    if not text:
        return 0.0
    # Prefer INR / ₹ / Rs patterns first, then generic numbers
    m = re.search(r"(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)", text, re.IGNORECASE)
    if m:
        return float(m.group(1).replace(",", ""))
    m_usd = re.search(r"\$\s*([\d,]+(?:\.\d{1,2})?)", text)
    if m_usd:
        # Approximate USD->INR conversion for apples-to-apples comparison
        return round(float(m_usd.group(1).replace(",", "")) * 84.0, 2)
    m_num = re.search(r"([\d,]{3,9}(?:\.\d{1,2})?)", text)
    if m_num:
        return float(m_num.group(1).replace(",", ""))
    return 0.0


def _infer_category(text: str) -> str:
    t = text.lower()
    if any(k in t for k in ("laptop", "macbook", "notebook", "thinkpad", "zenbook", "inspiron", "pavilion", "legion")):
        return "Laptop"
    if any(k in t for k in ("phone", "iphone", "galaxy s", "pixel", "oneplus", "smartphone", "5g")):
        return "Smartphone"
    if any(k in t for k in ("headphone", "earbud", "headset", "wh-1000", "airpods", "quietcomfort", "anc")):
        return "Headphones"
    if any(k in t for k in ("tablet", "ipad", "galaxy tab", "pad ")):
        return "Tablet"
    if any(k in t for k in ("monitor", "display", "ultragear", "ultrasharp", "144hz", "165hz")):
        return "Monitor"
    return "General"


def _parse_json_ld(soup: BeautifulSoup) -> dict:
    extracted = {}
    for script in soup.find_all("script", type="application/ld+json"):
        raw = script.string or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        candidates = data if isinstance(data, list) else [data]
        for node in candidates:
            if not isinstance(node, dict):
                continue
            graph = node.get("@graph")
            if isinstance(graph, list):
                candidates.extend(graph)
                continue
            node_type = str(node.get("@type", "")).lower()
            if "product" in node_type:
                extracted["name"] = extracted.get("name") or node.get("name")
                extracted["description"] = extracted.get("description") or node.get("description")
                brand = node.get("brand")
                if isinstance(brand, dict):
                    extracted["brand"] = brand.get("name", "")
                elif isinstance(brand, str):
                    extracted["brand"] = brand
                offers = node.get("offers")
                if isinstance(offers, list) and offers:
                    offers = offers[0]
                if isinstance(offers, dict):
                    price = offers.get("price") or offers.get("lowPrice")
                    currency = offers.get("priceCurrency", "INR")
                    if price:
                        try:
                            val = float(str(price).replace(",", ""))
                            if currency == "USD":
                                val = round(val * 84.0, 2)
                            extracted["price"] = val
                            extracted["currency"] = currency
                        except ValueError:
                            pass
                agg = node.get("aggregateRating")
                if isinstance(agg, dict):
                    try:
                        extracted["rating"] = float(agg.get("ratingValue", 4.2))
                        extracted["review_count"] = int(agg.get("reviewCount", 50))
                    except (ValueError, TypeError):
                        pass
                reviews = node.get("review")
                if isinstance(reviews, list):
                    parsed_revs = []
                    for r in reviews[:8]:
                        if isinstance(r, dict):
                            body = r.get("reviewBody") or r.get("description") or ""
                            r_rating = 4
                            rr = r.get("reviewRating")
                            if isinstance(rr, dict) and rr.get("ratingValue"):
                                try:
                                    r_rating = int(round(float(rr["ratingValue"])))
                                except ValueError:
                                    pass
                            if body:
                                parsed_revs.append({
                                    "rating": max(1, min(5, r_rating)),
                                    "title": str(r.get("name") or "Web Review")[:80],
                                    "text": str(body)[:400],
                                    "aspect": "general",
                                })
                    if parsed_revs:
                        extracted["reviews"] = parsed_revs
    return extracted


def _parse_spec_tables(soup: BeautifulSoup) -> Dict[str, str]:
    specs: Dict[str, str] = {}
    for tr in soup.find_all("tr"):
        cells = tr.find_all(["th", "td"])
        if len(cells) >= 2:
            k = cells[0].get_text(" ", strip=True)
            v = cells[1].get_text(" ", strip=True)
            if 2 <= len(k) <= 45 and 1 <= len(v) <= 140:
                norm_key = re.sub(r"[^a-z0-9]+", "_", k.lower()).strip("_")
                if norm_key and norm_key not in specs:
                    specs[norm_key] = v
            if len(specs) >= 14:
                break
    return specs


def _fallback_product_from_url(url: str, reason: str) -> dict:
    parsed = urlparse(url)
    domain = (parsed.hostname or "web-source").replace("www.", "")
    slug_parts = [p for p in parsed.path.split("/") if p and not p.isdigit()]
    raw_name = slug_parts[-1] if slug_parts else domain.split(".")[0]
    cleaned = re.sub(r"[-_]+", " ", re.sub(r"\.(html?|php|aspx?)$", "", raw_name, flags=re.I)).strip()
    display_name = cleaned.title()[:70] if cleaned else f"Product from {domain}"
    category = _infer_category(f"{display_name} {url}")

    return {
        "id": f"url-{uuid.uuid4().hex[:10]}",
        "name": display_name,
        "brand": domain.split(".")[0].title(),
        "category": category,
        "price": 0.0,
        "price_currency": "INR",
        "source_type": "url",
        "source_url": url,
        "rating": 4.0,
        "review_count": 0,
        "specs": {
            "source_domain": domain,
            "extraction_note": reason,
        },
        "scores": {
            "performance": 70,
            "durability": 70,
            "features": 70,
            "battery": 70,
            "portability": 70,
            "gaming": 65,
            "camera_audio": 70,
        },
        "use_cases": ["General Use"],
        "sources": [{"source": domain, "price": 0, "url": url, "status": "limited_access"}],
        "missing_fields": ["price", "processor", "display", "battery", "weight", "warranty"],
        "reviews": [],
        "fetch_status": "fallback",
        "fetch_message": reason,
    }


def extract_product_from_url(url: str) -> dict:
    """Fetches a permitted public product URL and extracts structured specs, price,
    ratings, and reviews. Gracefully returns a structured partial record if blocked/offline."""
    url = url.strip()
    if not url.startswith(("http://", "https://")):
        url = "https://" + url

    if not _is_safe_public_url(url):
        raise ValueError("URL is not permitted (only public http/https product URLs are allowed).")

    parsed = urlparse(url)
    domain = (parsed.hostname or "web-source").replace("www.", "")

    try:
        with httpx.Client(timeout=8.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}) as client:
            resp = client.get(url)
            if resp.status_code >= 400:
                return _fallback_product_from_url(
                    url,
                    f"Source returned HTTP {resp.status_code} (site may restrict automated access). Added as partial entry — you can compare or enrich it via CSV/JSON upload.",
                )
            html = resp.text[:500_000]
    except Exception as exc:
        return _fallback_product_from_url(
            url,
            f"Could not reach live URL ({type(exc).__name__}). Created a partial record from URL metadata so you can continue comparing.",
        )

    soup = BeautifulSoup(html, "html.parser")
    ld = _parse_json_ld(soup)
    specs = _parse_spec_tables(soup)

    og_title = soup.find("meta", property="og:title")
    og_desc = soup.find("meta", property="og:description")
    meta_desc = soup.find("meta", attrs={"name": "description"})
    h1 = soup.find("h1")

    name = (
        ld.get("name")
        or (og_title["content"].strip() if og_title and og_title.get("content") else "")
        or (h1.get_text(" ", strip=True) if h1 else "")
        or (soup.title.get_text(" ", strip=True) if soup.title else "")
        or domain
    )
    name = re.sub(r"\s+", " ", name).strip()[:90]

    description = (
        ld.get("description")
        or (og_desc["content"].strip() if og_desc and og_desc.get("content") else "")
        or (meta_desc["content"].strip() if meta_desc and meta_desc.get("content") else "")
    )
    if description:
        specs.setdefault("summary", description[:220])

    price = float(ld.get("price") or 0.0)
    if price <= 0:
        price_meta = soup.find("meta", property="product:price:amount")
        if price_meta and price_meta.get("content"):
            price = _extract_price(price_meta["content"])
        else:
            price = _extract_price(soup.get_text(" ", strip=True)[:8000])

    category = _infer_category(f"{name} {description} {url}")
    rating = float(ld.get("rating") or 4.1)
    review_count = int(ld.get("review_count") or len(ld.get("reviews", [])))

    expected_keys = ["processor", "ram", "storage", "display", "battery", "weight", "warranty"]
    missing_fields = [k for k in expected_keys if not any(k in sk for sk in specs.keys())]
    if price <= 0:
        missing_fields.insert(0, "price")

    return {
        "id": f"url-{uuid.uuid4().hex[:10]}",
        "name": name,
        "brand": ld.get("brand") or domain.split(".")[0].title(),
        "category": category,
        "price": price,
        "price_currency": "INR",
        "source_type": "url",
        "source_url": url,
        "rating": round(rating, 1),
        "review_count": review_count,
        "specs": specs or {"source_domain": domain},
        "scores": {
            "performance": 76,
            "durability": 74,
            "features": min(90, 68 + len(specs) * 2),
            "battery": 74,
            "portability": 74,
            "gaming": 68,
            "camera_audio": 74,
        },
        "use_cases": ["General Use"],
        "sources": [{"source": domain, "price": price, "url": url}],
        "missing_fields": missing_fields,
        "reviews": ld.get("reviews", []),
        "fetch_status": "ok",
        "fetch_message": f"Extracted {len(specs)} specifications from {domain}.",
    }
