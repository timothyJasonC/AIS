from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    db_host: str = "db"
    db_port: int = 5432
    db_user: str = "median_app"
    db_password: str = "median_app_pw"
    db_name: str = "median"

    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720

    default_id_kantor: str = "02040001"
    default_id_cabang: str = "000001"

    seed_admin_username: str = "admin"
    seed_admin_password: str = "admin123"

    class Config:
        env_file = ".env"


settings = Settings()
