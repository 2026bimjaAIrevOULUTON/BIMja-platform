# Contributing to BIMja

Thank you for helping improve BIMja. The most useful contributions are:

- **Bug reports.** Tell us what you did, what you expected and what happened. Attach the IFC file if you can share it, or a small one that shows the same problem.
- **Feature requests.** Describe the project task you are trying to finish (for example "issue a fire strategy drawing at RIBA Stage 4"), not only the button you want.
- **Drawing and standards feedback.** If a drawing does not match ISO 19650, US NCS or IS/NBC practice, show the sheet and say which rule it breaks.

Use [Issues](https://github.com/2026bimjaAIrevOULUTON/BIMja-platform/issues/new/choose) for all of these.

## Code contributions
BIMja's source code is public but not open source (see [LICENSE](LICENSE)). Before you open a pull request, please open an issue so we can agree the change first.

By submitting a pull request, you agree that BIMja may use, modify and distribute your contribution under any licence, including the BIMja licence, and you confirm that you wrote it or have the right to submit it. Do not submit code copied from other projects unless its licence is MIT, ISC, Apache-2.0 or MPL-2.0 and you say where it came from. GPL and AGPL code cannot be accepted.

## Working on the code
```bash
npm ci
npm run dev      # http://localhost:5173
npm test         # must pass before a pull request
```
- Every capability is a command in `src/commands/registry.js`. A parity test checks that each command is reachable from the UI and from `window.bimja`.
- After adding or changing a command, run `node scripts/gen-skill-commands.mjs` so the agent skill's command list stays in sync (a test fails otherwise).
- Keep the first-load size under the budget: `npm run build && npm run budget`.
- Agents working on the code should read [AGENTS.md](AGENTS.md).
