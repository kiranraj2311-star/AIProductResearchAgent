"""Authentication routes: register, login, profile check."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status

from database import get_db, utc_now
from models.schemas import LoginRequest, RegisterRequest
from services.metrics import record_user_activity, remove_user_activity
from services.security import (
    create_access_token,
    get_current_user,
    get_optional_user,
    hash_password,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest):
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    with get_db() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        cursor = conn.execute(
            "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
            (payload.name.strip(), email, hash_password(payload.password), payload.role.strip() or "Researcher", utc_now()),
        )
        user_id = cursor.lastrowid

    record_user_activity(user_id)
    token = create_access_token(user_id=user_id, email=email, name=payload.name.strip())
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "name": payload.name.strip(),
            "email": email,
            "role": payload.role.strip() or "Researcher",
        },
    }


@router.post("/login")
def login_user(payload: LoginRequest):
    email = payload.email.strip().lower()
    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()

    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password. Try the Demo Account or register a new user.",
        )

    record_user_activity(user["id"])
    token = create_access_token(user_id=user["id"], email=user["email"], name=user["name"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "name": user["name"],
            "email": user["email"],
            "role": user["role"],
            "created_at": user["created_at"],
        },
    }


@router.get("/me")
def get_me(current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, name, email, role, created_at FROM users WHERE id = ?", (current_user["id"],)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="User not found.")
    return dict(row)


@router.post("/logout")
def logout_user(current_user: Optional[dict] = Depends(get_optional_user)):
    if current_user:
        remove_user_activity(current_user["id"])
    return {"message": "Signed out successfully."}
