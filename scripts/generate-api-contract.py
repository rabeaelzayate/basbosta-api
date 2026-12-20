import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIXES = {
    "attachments": "/api/v1/attachments",
    "authentication": "/api/v1/auth",
    "calendar": "/api/v1/calendar",
    "calls": "/api/v1/calls",
    "conversations": "/api/v1/conversation",
    "dreams": "/api/v1/dreams",
    "encryption": "/api/v1/encryption",
    "love-notes": "/api/v1/love-notes",
    "memories": "/api/v1/memories",
    "messages": "/api/v1/messages",
    "notifications": "/api/v1/notifications",
    "realtime": "/api/v1/realtime",
    "relationship": "/api/v1/relationship",
    "scheduled-messages": "/api/v1/scheduled-messages",
    "usage": "/api/v1/usage",
    "users": "/api/v1",
}
ROUTE = re.compile(
    r"\b\w+Routes\.(get|post|patch|delete)\(\s*\"([^\"]+)\""
)
PATH_PARAM = re.compile(r":([A-Za-z][A-Za-z0-9_]*)")


def read_routes() -> list[tuple[str, str, str]]:
    routes = {("GET", "/health", "Health") , ("GET", "/ready", "Readiness"), ("GET", "/api/v1", "API root")}
    for file in sorted((ROOT / "src/modules").glob("*/routes.ts")):
        module = file.parent.name
        prefix = PREFIXES[module]
        source = file.read_text(encoding="utf-8")
        for method, route in ROUTE.findall(source):
            path = prefix if route == "/" else prefix + route
            path = PATH_PARAM.sub(r"{\1}", path)
            routes.add((method.upper(), path, module))
    return sorted(routes)


def operation_id(method: str, path: str) -> str:
    words = re.findall(r"[A-Za-z0-9]+", path)
    return method.lower() + "".join(word[:1].upper() + word[1:] for word in words)


def build_openapi(routes: list[tuple[str, str, str]]) -> dict:
    paths: dict[str, dict] = {}
    for method, path, module in routes:
        parameters = [
            {
                "name": name,
                "in": "path",
                "required": True,
                "schema": {"type": "string"},
            }
            for name in PATH_PARAM.findall(path)
        ]
        operation = {
            "operationId": operation_id(method, path),
            "summary": f"{method} {path}",
            "tags": [module],
            "parameters": parameters,
            "responses": {
                "200": {
                    "description": "Successful response. Some create operations return 201.",
                    "content": {
                        "application/json": {
                            "schema": {"$ref": "#/components/schemas/SuccessResponse"}
                        }
                    },
                },
                "400": {"description": "Invalid request"},
                "401": {"description": "Authentication or session required"},
                "403": {"description": "Account or resource access denied"},
                "404": {"description": "Resource not found"},
            },
        }
        if (path, method) == ("/api/v1/auth/session", "POST"):
            operation["security"] = [{"FirebaseBearer": []}]
        elif path in ("/health", "/ready", "/api/v1"):
            operation["security"] = []
        else:
            operation["security"] = [{"FirebaseBearer": [], "BasbostaSession": []}]
        if method in ("POST", "PATCH") and path not in (
            "/api/v1/auth/logout",
            "/api/v1/auth/logout-all",
            "/api/v1/notifications/read-all",
        ):
            operation["requestBody"] = {
                "required": method == "POST",
                "description": "See API_REFERENCE.md for the request fields for this route.",
                "content": {
                    "application/json": {
                        "schema": {"type": "object", "additionalProperties": True}
                    }
                },
            }
        paths.setdefault(path, {})[method.lower()] = operation
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "Basbosta API",
            "version": "1.0.0",
            "description": "Private two-user API. Request fields are documented in API_REFERENCE.md and each module's Zod schema.",
        },
        "servers": [{"url": "https://basbosta-api.YOUR_SUBDOMAIN.workers.dev"}],
        "security": [{"FirebaseBearer": [], "BasbostaSession": []}],
        "components": {
            "securitySchemes": {
                "FirebaseBearer": {"type": "http", "scheme": "bearer", "bearerFormat": "Firebase ID token"},
                "BasbostaSession": {"type": "apiKey", "in": "header", "name": "X-Basbosta-Session"},
            },
            "schemas": {
                "SuccessResponse": {
                    "type": "object",
                    "required": ["success"],
                    "properties": {"success": {"const": True}, "message": {"type": "string"}, "data": {}},
                },
                "ErrorResponse": {
                    "type": "object",
                    "required": ["success", "code", "message"],
                    "properties": {"success": {"const": False}, "code": {"type": "string"}, "message": {"type": "string"}, "requestId": {"type": "string"}},
                },
            },
        },
        "paths": paths,
    }


def build_postman(routes: list[tuple[str, str, str]]) -> dict:
    items = []
    for method, path, module in routes:
        postman_path = [
            segment[1:-1] if segment.startswith("{") and segment.endswith("}") else segment
            for segment in path.removeprefix("/api/v1/").removeprefix("/").split("/")
            if segment
        ]
        raw_url = "{{baseUrl}}" + path
        for name in PATH_PARAM.findall(path):
            raw_url = raw_url.replace("{" + name + "}", "{{" + name + "}}")
        url = {"raw": raw_url}
        request = {
            "method": method,
            "header": [{"key": "Authorization", "value": "Bearer {{firebaseIdToken}}", "type": "text"}],
            "url": url,
            "description": f"{module} route. Provide the body required by API_REFERENCE.md when this operation accepts JSON.",
        }
        if path != "/api/v1/auth/session" and path not in ("/health", "/ready", "/api/v1"):
            request["header"].append({"key": "X-Basbosta-Session", "value": "{{sessionToken}}", "type": "text"})
        if method in ("POST", "PATCH"):
            request["header"].append({"key": "Content-Type", "value": "application/json", "type": "text"})
            request["body"] = {"mode": "raw", "raw": "{}", "options": {"raw": {"language": "json"}}}
        items.append({"name": f"{method} {path}", "request": request})
    return {
        "info": {
            "name": "Basbosta API",
            "description": "Generated route inventory. Add request fields from API_REFERENCE.md before invoking a write operation.",
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
        },
        "variable": [
            {"key": "baseUrl", "value": "https://basbosta-api.YOUR_SUBDOMAIN.workers.dev"},
            {"key": "firebaseIdToken", "value": ""},
            {"key": "sessionToken", "value": ""},
        ]
        + [
            {"key": name, "value": "00000000-0000-4000-8000-000000000000"}
            for name in sorted({parameter for _, path, _ in routes for parameter in PATH_PARAM.findall(path)})
        ],
        "item": items,
    }


def write_or_check(path: Path, value: dict, check: bool) -> bool:
    rendered = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    if check:
        return path.exists() and path.read_text(encoding="utf-8") == rendered
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(rendered, encoding="utf-8", newline="\n")
    return True


def main() -> int:
    check = "--check" in sys.argv
    routes = read_routes()
    files = [
        (ROOT / "openapi.json", build_openapi(routes)),
        (ROOT / "postman" / "Basbosta.postman_collection.json", build_postman(routes)),
        (
            ROOT / "postman" / "Basbosta.postman_environment.json",
            {
                "name": "Basbosta local",
                "values": [
                    {"key": "baseUrl", "value": "http://127.0.0.1:8787", "enabled": True},
                    {"key": "firebaseIdToken", "value": "", "enabled": True},
                    {"key": "sessionToken", "value": "", "enabled": True},
                ],
                "_postman_variable_scope": "environment",
                "_postman_exported_using": "Basbosta contract generator",
            },
        ),
    ]
    results = [write_or_check(path, value, check) for path, value in files]
    if not all(results):
        print("Generated API contract files are stale. Run python scripts/generate-api-contract.py.")
        return 1
    print(f"API contract contains {len(routes)} routes; OpenAPI and Postman files are current.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
