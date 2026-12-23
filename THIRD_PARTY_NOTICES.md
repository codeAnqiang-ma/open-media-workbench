# Third-Party Notices & License Compliance

Open Media Workbench is licensed under the **Apache License 2.0** (see [LICENSE](./LICENSE) and [NOTICE](./NOTICE)).

## 1. Upstream Derivative Base

- **HyperFrames** (`https://github.com/heygen-com/hyperframes`, commit `295219d`)
  - License: **Apache License 2.0**
  - Scope preserved: HTML-to-MP4 rendering engine, timeline editor, Studio shell, 450+ motion blocks & components registry (`registry/`), local Hono preview server, and CLI framework.
  - Original third-party notices preserved in [CREDITS.md](./CREDITS.md).

## 2. Core Runtime & Build Dependencies (Permissive / Compatible)

- **React 19 / Tailwind CSS v4 / Hono v4 / citty / adm-zip / Vite / Vitest** — MIT License.
- **mediabunny** — MPL-2.0 (weak copyleft, file-level, compatible with Apache-2.0 distribution).
- **FFmpeg / ffprobe** — invoked strictly as an external CLI process installed by the user on their OS; no GPL/LGPL libraries are statically linked into Open Media Workbench.
- **GSAP** — used under GSAP Standard License as inherited from upstream HyperFrames registry blocks (see `CREDITS.md`).

## 3. Clean-Room & Copyleft Isolation Policy

All newly authored Self-Media Workbench modules (`packages/studio-server/src/workbench/`, `packages/studio/src/components/workbench/`, `packages/cli/src/commands/workbench*.ts`) are written from scratch under Apache-2.0.
No GPLv3 / AGPLv3 third-party repositories (e.g., MaterialSearch, Immich, douyin-mcp) are copied, vendored, or linked into this codebase.
