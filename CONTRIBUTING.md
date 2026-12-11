# Contributing to PushFTP

Thank you for your interest in contributing to PushFTP!

## Development Setup

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Guidelines

- Keep the UI minimal and clutter-free.
- Maintain zero telemetry and zero external data collection.
- Keep both Turkish (`tr`) and English (`en`) strings in `src/i18n/index.ts` updated.
- Add tests under `tests/` for core engine, transport, or CLI changes.

## Licensing Notice

PushFTP is licensed under a **Non-Commercial Source-Available License** owned by **Yuşa Han Çığ** ([`LICENSE`](LICENSE)). By submitting a contribution, you agree that your contribution is subject to the terms of [`LICENSE`](LICENSE). For commercial licensing inquiries, contact `support@yusahancig.com.tr`.
