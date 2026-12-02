"""Settings, read as on AWS: SSM parameters under APP_CONFIG_PREFIX, and the database password from the secret they name.

Locally, AWS_ENDPOINT_URL, AWS_CA_BUNDLE and AWS_SHARED_CREDENTIALS_FILE point the SDK at the emulator. On AWS, they
are not set, and the task's role gives access. The code is the same.
"""
import json
import os
from dataclasses import dataclass
from urllib.parse import quote

import boto3


# Each sample has its own schema in the shared database, so that switching stacks keeps their tables apart.
SCHEMA = "fastapi"


@dataclass(frozen=True)
class Settings:
    db_host: str
    db_port: int
    db_name: str
    db_user: str
    db_password: str
    cache_url: str

    @property
    def database_url(self) -> str:
        return f"postgresql+psycopg://{quote(self.db_user)}:{quote(self.db_password)}@{self.db_host}:{self.db_port}/{self.db_name}"

    def public(self) -> dict:
        """What may be shown: no password."""
        return {"db": f"{self.db_host}:{self.db_port}/{self.db_name}", "db_user": self.db_user, "cache": self.cache_url}


def load() -> Settings:
    prefix = os.environ.get("APP_CONFIG_PREFIX", "/tf-demo").rstrip("/")
    ssm = boto3.client("ssm")
    params = {}
    for page in ssm.get_paginator("get_parameters_by_path").paginate(Path=prefix, Recursive=True):
        params.update({p["Name"][len(prefix) + 1 :]: p["Value"] for p in page["Parameters"]})
    secret = json.loads(boto3.client("secretsmanager").get_secret_value(SecretId=params["db/secret-arn"])["SecretString"])
    return Settings(
        db_host=params["db/host"],
        db_port=int(params["db/port"]),
        db_name=params["db/name"],
        db_user=secret["username"],
        db_password=secret["password"],
        cache_url=params["cache/url"],
    )
