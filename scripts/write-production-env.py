#!/usr/bin/env python3
import ipaddress
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote


REQUIRED = (
    "DOCKERHUB_USERNAME",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD",
    "EMAIL_VERIFICATION_SECRET",
    "PRODUCTION_IP",
    "TLS_CERT_DIR",
    "IMAGE_TAG",
)


def quote_compose_value(value: str) -> str:
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def main() -> None:
    values = {key: os.environ.get(key, "") for key in REQUIRED}
    missing = [key for key, value in values.items() if not value]
    if missing:
        raise SystemExit(f"Missing required deployment values: {', '.join(missing)}")

    try:
        ipaddress.IPv4Address(values["PRODUCTION_IP"])
    except ipaddress.AddressValueError as exc:
        raise SystemExit("PRODUCTION_IP must be a valid IPv4 address.") from exc

    if len(values["EMAIL_VERIFICATION_SECRET"]) < 32:
        raise SystemExit("EMAIL_VERIFICATION_SECRET must contain at least 32 characters.")
    if len(values["ADMIN_PASSWORD"]) < 12:
        raise SystemExit("ADMIN_PASSWORD must contain at least 12 characters.")
    agent_public_key = os.environ.get("AGENT_UPDATE_PUBLIC_KEY", "")
    if agent_public_key and "-----BEGIN PUBLIC KEY-----" not in agent_public_key:
        raise SystemExit("AGENT_UPDATE_PUBLIC_KEY must contain the RSA public key PEM.")
    if "PRIVATE KEY" in agent_public_key:
        raise SystemExit("AGENT_UPDATE_PUBLIC_KEY must not contain a private key.")

    database_url = (
        "postgresql://"
        f"{quote(values['POSTGRES_USER'], safe='')}:"
        f"{quote(values['POSTGRES_PASSWORD'], safe='')}@postgres:5432/"
        f"{quote(values['POSTGRES_DB'], safe='')}?schema=public"
    )
    output = {
        **values,
        "DATABASE_URL": database_url,
        "EMAIL_VERIFICATION_SECRET": values["EMAIL_VERIFICATION_SECRET"],
        "MAIL_HOST": os.environ.get("MAIL_HOST", ""),
        "MAIL_PORT": os.environ.get("MAIL_PORT", "587"),
        "MAIL_SECURE": os.environ.get("MAIL_SECURE", "false"),
        "MAIL_USER": os.environ.get("MAIL_USER", ""),
        "MAIL_PASSWORD": os.environ.get("MAIL_PASSWORD", ""),
        "MAIL_FROM": os.environ.get("MAIL_FROM", ""),
        "AGENT_UPDATE_PUBLIC_KEY": agent_public_key,
        "FRONTEND_ORIGIN": f"https://{values['PRODUCTION_IP']}:8443",
    }

    env_file = Path(
        os.environ.get(
            "PRODUCTION_ENV_FILE",
            str(Path.home() / ".local/share/itam/production/.env"),
        )
    )
    env_file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    env_file.parent.chmod(0o700)
    with NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        newline="\n",
        dir=env_file.parent,
        prefix=".env.",
        delete=False,
    ) as file:
        temp_file = Path(file.name)
        for key, value in output.items():
            file.write(f"{key}={quote_compose_value(value)}\n")
    temp_file.chmod(0o600)
    temp_file.replace(env_file)
    env_file.chmod(0o600)


if __name__ == "__main__":
    main()
