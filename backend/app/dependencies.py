"""Request-scoped PostgreSQL sessions and authenticated ownership."""

from fastapi import Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from app.models import User
from app.security import decode_access_token

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


def get_settings(request: Request):
    return request.app.state.settings


def get_db(request: Request):
    database = request.app.state.database
    if database.engine is None:
        raise HTTPException(503, "PostgreSQL не настроен")
    with Session(database.engine, expire_on_commit=False) as session:
        yield session


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
    settings=Depends(get_settings),
):
    user_id = decode_access_token(token, settings)
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(
            401,
            "Не удалось подтвердить учётные данные",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
