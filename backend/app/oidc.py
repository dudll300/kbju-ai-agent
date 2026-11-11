"""Real OIDC authorization-code login with PKCE, nonce and signed state cookie."""

import base64
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlparse
import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse, JSONResponse, HTMLResponse
from sqlalchemy.exc import IntegrityError
from app.dependencies import get_db, get_settings
from app.models import User, Profile
from app.security import create_access_token, signing_key

router = APIRouter(prefix="/auth/external", tags=["Auth"])
COOKIE = "nutriai_oidc"


def discovery(settings):
    if not settings.oidc_issuer or not settings.oidc_client_id:
        raise HTTPException(503, "Внешний вход не настроен")
    if urlparse(settings.oidc_issuer).scheme != "https":
        raise HTTPException(503, "OIDC_ISSUER должен использовать HTTPS")
    try:
        response = httpx.get(
            settings.oidc_issuer.rstrip("/") + "/.well-known/openid-configuration",
            timeout=5,
        )
        response.raise_for_status()
        data = response.json()
        if data["issuer"] != settings.oidc_issuer:
            raise ValueError("issuer")
        for key in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
            if urlparse(data[key]).scheme != "https":
                raise ValueError("endpoint")
        return data
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(
            502, "Не удалось получить конфигурацию провайдера входа"
        ) from None


@router.get("")
def start(client_origin: str | None = None, settings=Depends(get_settings)):
    if client_origin is not None and client_origin not in settings.cors_origins:
        raise HTTPException(400, "Недопустимый адрес приложения")
    metadata = discovery(settings)
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .rstrip(b"=")
        .decode()
    )
    now = datetime.now(timezone.utc)
    cookie = jwt.encode(
        {
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
            "iat": now,
            "exp": now + timedelta(minutes=5),
            "purpose": "oidc",
            "client_origin": client_origin,
        },
        signing_key(settings),
        algorithm="HS256",
    )
    response = RedirectResponse(
        metadata["authorization_endpoint"]
        + "?"
        + urlencode(
            {
                "client_id": settings.oidc_client_id,
                "redirect_uri": settings.oidc_redirect_uri,
                "response_type": "code",
                "scope": "openid email",
                "state": state,
                "nonce": nonce,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        ),
        status_code=302,
    )
    response.set_cookie(
        COOKIE,
        cookie,
        max_age=300,
        httponly=True,
        samesite="lax",
        secure=settings.oidc_redirect_uri.startswith("https://"),
        path="/auth/external",
    )
    return response


def verified_claims(code, flow, metadata, settings):
    try:
        with httpx.Client(timeout=5) as client:
            token = client.post(
                metadata["token_endpoint"],
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": settings.oidc_redirect_uri,
                    "client_id": settings.oidc_client_id,
                    "client_secret": settings.oidc_client_secret.get_secret_value(),
                    "code_verifier": flow["verifier"],
                },
            )
            token.raise_for_status()
            id_token = token.json()["id_token"]
            header = jwt.get_unverified_header(id_token)
            if header.get("alg") not in ("RS256", "ES256"):
                raise ValueError("algorithm")
            keys = client.get(metadata["jwks_uri"])
            keys.raise_for_status()
            jwk = next(
                key
                for key in keys.json()["keys"]
                if key.get("kid") == header.get("kid")
            )
            key = jwt.PyJWK.from_dict(jwk, algorithm=header["alg"])
            claims = jwt.decode(
                id_token,
                key.key,
                algorithms=[header["alg"]],
                audience=settings.oidc_client_id,
                issuer=settings.oidc_issuer,
                options={"require": ["sub", "exp", "iat", "iss", "aud", "nonce"]},
            )
            if not secrets.compare_digest(claims["nonce"], flow["nonce"]):
                raise ValueError("nonce")
            if claims.get("azp", settings.oidc_client_id) != settings.oidc_client_id:
                raise ValueError("azp")
            if not isinstance(claims["sub"], str) or not claims["sub"]:
                raise ValueError("subject")
            if claims.get("email_verified") is not True:
                raise ValueError("unverified email")
            from pydantic import TypeAdapter, EmailStr

            claims["email"] = str(
                TypeAdapter(EmailStr).validate_python(claims["email"])
            ).lower()
            return claims
    except (
        httpx.HTTPError,
        jwt.PyJWTError,
        ValueError,
        KeyError,
        StopIteration,
        TypeError,
    ):
        raise HTTPException(401, "Провайдер не подтвердил вход") from None


def finish_login(code, flow, db, settings):
    claims = verified_claims(code, flow, discovery(settings), settings)
    external_id = hashlib.sha256(
        (settings.oidc_issuer + "\0" + claims["sub"]).encode()
    ).hexdigest()
    user = db.query(User).filter(User.external_id == external_id).first()
    if user is None:
        if db.query(User).filter(User.email == claims["email"]).first():
            raise HTTPException(
                409,
                "Email уже занят: войдите прежним способом. Автоматическая привязка отключена",
            )
        user = User(email=claims["email"], external_id=external_id)
        user.profile = Profile()
        db.add(user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(
                409, "Учётная запись уже создана, повторите вход"
            ) from None
    return {
        "access_token": create_access_token(user, settings),
        "token_type": "bearer",
        "user_id": user.id,
        "email": user.email,
    }


def popup_response(origin, payload):
    nonce = secrets.token_urlsafe(24)
    data = json.dumps({"type": "nutriai:oidc", **payload}).replace("<", "\\u003c")
    target = json.dumps(origin).replace("<", "\\u003c")
    html = (
        "<!doctype html><html lang='ru'><meta charset='utf-8'><title>Вход в NutriAI</title>"
        "<p>Вернитесь в окно NutriAI Tracker.</p>"
        f"<script nonce='{nonce}'>if(window.opener){{window.opener.postMessage({data},{target});window.close();}}</script></html>"
    )
    return HTMLResponse(
        html,
        headers={
            "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{nonce}'; base-uri 'none'; frame-ancestors 'none'",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
        },
    )


@router.get("/callback")
def callback(
    request: Request,
    state: str = "",
    code: str | None = None,
    error: str | None = None,
    db=Depends(get_db),
    settings=Depends(get_settings),
):
    try:
        flow = jwt.decode(
            request.cookies.get(COOKIE, ""),
            signing_key(settings),
            algorithms=["HS256"],
            options={
                "require": ["exp", "iat", "state", "nonce", "verifier", "purpose"]
            },
        )
        if flow["purpose"] != "oidc" or not secrets.compare_digest(
            state, flow["state"]
        ):
            raise ValueError("state")
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(401, "Неверный или просроченный запрос входа") from None
    origin = flow.get("client_origin")
    if origin is not None and origin not in settings.cors_origins:
        raise HTTPException(400, "Недопустимый адрес приложения")
    try:
        if error or not code:
            raise HTTPException(401, "Внешний вход отменён. Попробуйте снова.")
        result = finish_login(code, flow, db, settings)
        response = (
            popup_response(origin, {"result": result})
            if origin
            else JSONResponse(result)
        )
    except HTTPException as failure:
        if not origin:
            raise
        text = (
            "Этот email уже зарегистрирован. Войдите прежним способом."
            if failure.status_code == 409
            else "Не удалось подтвердить внешний вход. Попробуйте снова."
        )
        response = popup_response(origin, {"error": text})
    response.delete_cookie(COOKIE, path="/auth/external")
    response.headers["Cache-Control"] = "no-store"
    return response
