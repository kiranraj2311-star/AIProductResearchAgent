"""FastAPI entrypoint for ResearchAI — AI Smart Product Research & Comparison Agent."""

from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import BaseModel

from database import init_db
from routes.auth import router as auth_router
from routes.comparisons import router as comparisons_router
from routes.products import router as products_router
from services.ai_service import generate_comparison
from services.llm_service import flush_langfuse, get_groq_config, get_langfuse_config
from services.metrics import register_metrics

load_dotenv()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield
    flush_langfuse()


app = FastAPI(
    title="ResearchAI — AI Smart Product Research and Comparison Agent",
    description="Full-stack AI-powered product research, review sentiment analysis, weighted comparison, and report generation platform.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routers
app.include_router(auth_router)
app.include_router(products_router)
app.include_router(comparisons_router)

# Prometheus monitoring: exposes request count, duration, exact status codes, errors
# and custom ResearchAI app/DB/user metrics at the single /metrics endpoint.
register_metrics()
Instrumentator(
    should_group_status_codes=False,
    should_ignore_untemplated=True,
    should_instrument_requests_inprogress=True,
    excluded_handlers=["/metrics"],
).instrument(app).expose(app, endpoint="/metrics", include_in_schema=True)


# Legacy request model kept for backward compatibility
class ProductRequest(BaseModel):
    product1: str
    product2: str
    budget: float = 0
    useCase: str = "Student"


@app.get("/")
def home():
    groq_cfg = get_groq_config()
    lf_cfg = get_langfuse_config()
    return {
        "message": "Welcome to ResearchAI — AI Smart Product Research Agent",
        "status": "Backend is running successfully",
        "version": "2.0.0",
        "groq_enabled": groq_cfg["configured"],
        "groq_model": groq_cfg["model"],
        "langfuse_enabled": lf_cfg["configured"],
        "docs_url": "http://127.0.0.1:8001/docs",
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "ResearchAI Product Research Agent",
        "version": "2.0.0",
    }


@app.post("/compare")
def compare_products_legacy(data: ProductRequest):
    return generate_comparison(
        data.product1,
        data.product2,
        data.budget,
        data.useCase,
    )
