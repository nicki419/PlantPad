# Changelog

Notable changes to this fork of [PlantPad](https://github.com/Tokushiro/PlantPad).
Newest first.

## Unreleased

### Removed

- **AI assistant ("Planty")** — the whole feature is gone: the sidebar panel and
  its header toggle, `/api/planty/chat|providers|models`, the admin BYOK settings
  endpoints (`/api/admin/settings`), the per-user access toggle, the
  `planty_enabled` flag on user responses, and the Gemini / Groq / Ollama
  provider keys. No API key, database row, or environment variable remains; the
  `users.planty_enabled` column survives only as an unread, unused column on
  databases created before the removal. `httpx` stays (Google OAuth uses it).
  Upstream still ships the feature, so re-apply this removal when merging
  `upstream/main` — see `docs/upstream-sync.md`.
