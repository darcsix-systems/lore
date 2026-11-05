# API Guide

This guide covers the public HTTP API[^1]. All endpoints return JSON.

## Authentication

Send a bearer token in the `Authorization` header. Tokens expire after $T = 3600$ seconds, so clients should refresh once
$$
t_{refresh} = T \cdot 0.8
$$
has elapsed.

## Making requests

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/v2/items` | List items |
| `POST` | `/v2/items` | Create an item |
| `DELETE` | `/v2/items/{id}` | Remove an item |

```ts
interface Item {
  id: string;
  name: string;
  tags?: string[];
}

export async function list(token: string): Promise<Item[]> {
  const res = await fetch('/v2/items', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).items;
}
```

```json
{ "items": [{ "id": "a1", "name": "First", "tags": ["x", "y"] }] }
```

### Retry behaviour

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Service
  C->>S: POST /v2/items
  S-->>C: 503 Retry-After: 2
  C->>S: POST /v2/items (retry)
  S-->>C: 201 Created
```

### Checklist

- [x] Read the authentication section
- [x] Send a first request
- [ ] Handle `429` responses

## Errors

Error bodies follow one shape. See the [architecture overview](architecture.adoc#_failure_handling) for what happens behind the scenes.

[^1]: The API is versioned in the path; `v2` is current.
