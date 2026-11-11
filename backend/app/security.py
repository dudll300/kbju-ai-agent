"""Password hashing and expiring, purpose-bound JWTs."""

from datetime import datetime, timedelta, timezone
import jwt
from pwdlib import PasswordHash
from fastapi import HTTPException

password_hash = PasswordHash.recommended()
# Constant work even for an unknown email.
DUMMY_HASH = password_hash.hash("not-a-user-password")


def signing_key(settings):
    key = settings.secret_key.get_secret_value()
    if len(key) < 32:
        raise HTTPException(503, "Задайте SECRET_KEY длиной не менее 32 символов")
    return key


def create_access_token(user, settings):
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": str(user.id),
            "iat": now,
            "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
            "iss": "nutriai",
            "aud": "nutriai-api",
            "purpose": "access",
        },
        signing_key(settings),
        algorithm="HS256",
    )


def decode_access_token(token, settings):
    try:
        payload = jwt.decode(
            token,
            signing_key(settings),
            algorithms=["HS256"],
            issuer="nutriai",
            audience="nutriai-api",
            options={"require": ["sub", "exp", "iat", "purpose"]},
        )
        if payload["purpose"] != "access":
            raise ValueError()
        return int(payload["sub"])
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(
            401,
            "Не удалось подтвердить учётные данные",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None
