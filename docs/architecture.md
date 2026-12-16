# Architecture

```mermaid
flowchart TD
    Client([Frontend])

    subgraph Server [Backend]
        Route[Route]
        Controller[Controller]
        DAO[DAO]
        Database[(SQLite)]

        subgraph Models [Models]
            DTO[DTO]
            Entity[Entity]
        end
    end

    Client == "HTTP JSON" ==> Route
    Route --> Controller
    Controller --> DAO
    DAO == "sql" ==> Database
    Controller -.-> Entity
    DAO -.-> Entity
    Controller -.-> DTO
    Route -.-> DTO
```

## Backend layers (`backend/src/`)

| Folder | Responsibility |
|---|---|
| `routes/` | Map each path to a controller; send the response or the error JSON |
| `controllers/` | Business logic and validation; throw `AppError` |
| `dao/` | SQL queries only; return entities |
| `domain/` | Pure business rules; importable by any layer |
| `models/entities/` | Shape of DB rows |
| `models/dto/` | Shape of API payloads |
| `models/errors/` | `AppError` and subclasses |
| `services/` | Shared helpers for mapping, error responses and authentication, plus coordination of waiting list offers and expiry checks |
| `database/` | DB connection and reset (`database.ts`), SQL file loading (`sql-files.ts`), demo data seed (`seed/`) and schema scripts (`sql/`) |
| `notifications/` | Outgoing emails and the periodic missing-hiker alert check |
| `config/` | Configuration from environment variables |
| `tests/` | Vitest + Supertest tests |

## Rules

- Dependencies go one way: Route → Controller → DAO. 
- A DAO knows nothing about HTTP; a route never runs SQL.
- The API returns DTOs, never DB entities.
