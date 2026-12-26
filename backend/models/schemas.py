"""Pydantic models for all API requests and responses."""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(default="Researcher", max_length=60)


class LoginRequest(BaseModel):
    email: str
    password: str


class FeatureWeights(BaseModel):
    price: float = Field(default=25, ge=0, le=100)
    performance: float = Field(default=25, ge=0, le=100)
    durability: float = Field(default=15, ge=0, le=100)
    features: float = Field(default=15, ge=0, le=100)
    battery: float = Field(default=10, ge=0, le=100)
    reviews: float = Field(default=10, ge=0, le=100)


class CompareRequest(BaseModel):
    products: List[str] = Field(default_factory=list, description="2+ product names, IDs, or URLs")
    budget: float = Field(default=0, ge=0)
    use_case: str = Field(default="Student")
    natural_query: str = Field(default="")
    weights: Optional[FeatureWeights] = None


class ParseQueryRequest(BaseModel):
    query: str = Field(..., min_length=3, max_length=600)


class ExtractUrlRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=1000)
    save_to_catalog: bool = True


class DatasetUploadRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=160)
    file_format: str = Field(default="csv", description="csv or json")
    content: str = Field(..., min_length=2)


class SaveComparisonRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=140)
    notes: str = Field(default="", max_length=1000)
    pinned: bool = False
    request_payload: Dict[str, Any] = Field(default_factory=dict)
    result_payload: Dict[str, Any]


class UpdateComparisonRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=140)
    notes: Optional[str] = Field(default=None, max_length=1000)
    pinned: Optional[bool] = None


class ExportReportRequest(BaseModel):
    title: str = Field(default="Product Research Report")
    format: str = Field(default="html", description="html, md, csv, or json")
    result_payload: Dict[str, Any]
    notes: str = Field(default="")
    sections: Optional[List[str]] = Field(
        default=None,
        description="Optional subset: verdict, table, use_cases, reviews, data_quality",
    )


class SentimentAnalyzeRequest(BaseModel):
    products: List[str] = Field(..., min_length=1, max_length=6)
