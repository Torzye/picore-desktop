# Third-party references

`server/vendor/dsh/` contains the executable JavaScript implementations from DeepSeek Harness npm releases `@deepseek-ai/dsh-tool-fs`, `@deepseek-ai/dsh-tool-bash`, and `@deepseek-ai/dsh-fs-local`, all at `0.0.1-rc.1`. The three package-specific BSD-3-Clause license files are retained there. Imports of Cordis services are adapted to PiCore in `pi-interop.mjs`. PiCore supplies subprocess execution, filesystem scope, and approvals in `server/coding-tools.mjs`.

PiCore is an independently written prototype inspired by OpenMausBot's product organization and driver architecture. OpenMausBot is by Milind Soni and contributors, licensed under Apache-2.0: https://github.com/milind-soni/OpenMausBot .

The `reference/` directory includes upstream screenshots, documentation and source excerpts used for inspection. The upstream Apache-2.0 text is retained in `reference/LICENSE.OpenMausBot`. PiCore's Midnight palette and the Codex confinement flags are derived from those references. PiCore uses its own name, SVG mark and UI components.

Pi Durable, Pi AI, Chord, MCP SDK, React, Vite, Tailwind and other dependencies retain their respective licenses in installed packages and upstream repositories. Pi Durable's installed version is locked to 1.6.1 in package-lock.json; it is explicitly experimental.

Provider icons in `public/providers/` are from [Simple Icons](https://github.com/simple-icons/simple-icons), which distributes its collection under CC0-1.0. The marks belong to their respective owners.

The composer interactions draw on [React Bits Voice Pill](https://reactbits.dev/micro/voice-pill) and [Sling Button](https://reactbits.dev/micro/sling-button). The trajectory view draws on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) and uses PiCore's own persisted events.

The sidebar inbox icon is inspired by [serious-cow-81](https://uiverse.io/Knights-kalpesh/serious-cow-81) by Knights-kalpesh (Kalpesh Koli), a variation of Yaya12085 (Yaya Mohamed)'s MIT-licensed Uiverse tooltip.
