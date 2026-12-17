# 여백 · Research Workspace

Single-user project knowledge workspace with a Korean UI, independent Home conversations, project-scoped knowledge, runner-first creation, document revision history and reviewable model-generated proposals. This repository publishes the **v39 R2 candidate**. Source publication does not imply activation on an existing service or user acceptance of the design.

## Workspace layout

The R2 shell uses compact project/topic navigation, cross-project conversation tabs, an agent-aware chat header and a docked composer. Project **＋** opens one sheet for the name and actual execution engine; a project row's **＋** creates a conversation and opens its tab. A saved role profile is optional, not a prerequisite registration wizard. Home is independent. Documents, references and materials live in a hidden-by-default context inspector; existing editing, save and revision paths remain accessible there. Light/dark themes and tablet navigation are supported.

The layout draws general interaction and surface principles from locally inspected installed Orca web/wide-layout assets. It is implemented with this application's own HTML/CSS/JavaScript, without Orca source, logos or branded assets. Pixel equivalence to the desktop application is not claimed.

## Run locally

Requires Python 3.10+ and a modern browser. Local mode uses the Python standard library; optional remote authentication tests need PyJWT and cryptography.

```sh
python3 server.py --port 8765
```

Open the private `open.html` file whose location the terminal prints, then select **작업공간 열기**. The app binds only to loopback. A bare URL does not authenticate API requests. Never share the bootstrap file or its capability. Stop with Ctrl-C; after restarting, use the newly generated bootstrap file.

The default database is created under `data/`. For a separate new local database:

```sh
python3 server.py --port 8766 --data data/demo.sqlite3
```

Data must remain inside this checkout. SQLite databases, backups, user conversations, attachments, logs, sessions and deployment evidence are not included. Do not copy someone else's database or authentication files into a public repository.

## Claude Code is the only execution engine

The UI distinguishes **execution engine**, optional **role profile**, and **model**. Only the local Claude Code runner is enabled; it references the existing login. Project/topic creation can select this engine directly without registering a profile first. Choose one of the model identifiers allowed by this implementation (`claude-opus-5-5` or `claude-sonnet-5-5`). Availability depends on your CLI/provider; neither a selectable model nor an installed executable establishes live model access. The app accepts only a login reference, never credentials.

Codex and Hermes are shown disabled with reasons, not presented as working adapters. A read-only sandbox does not establish tool-free execution, and requested model/usage metadata is not the same as returned canonical provider identity. These executors remain unconnected until both safety and identity boundaries can be enforced without weakening restrictions. Their existing login files are not copied or read by the app. No CLI installation or new key is required by this candidate.

The existing candidate has a fixed `CLI` executable constant in `server.py`; on another machine it must point to your own Claude Code executable before model execution. The runner must support the flags in `run_job`, including restricted/tool-free execution and JSON output. Do not weaken those restrictions to bypass an incompatible CLI. The app checks returned canonical model/provider identity and rejects mismatches. Only one model job can run at a time; it does not automatically retry failed calls.

**보내기** invokes the model. The composer **저장** records a message without invoking it. Ctrl/⌘ Enter sends, except during IME composition. Document proposals require review before application. Crossref search is a separate network action; metadata is not evidence that a full paper was read. Zotero sync, PDF acquisition, automation and a deep context/retrieval engine are not implemented.

## Focused offline checks

Use an isolated Python environment if installing optional dependencies:

```sh
python3 -m pip install PyJWT cryptography
mkdir -p .scratch
TMPDIR="$PWD/.scratch" python3 -m unittest discover -s tests -p test_access_jwt.py -v
node --check app/item39/app.js
node --check app/item39r2/shell.js
```

The authentication tests generate dummy RSA keys/claims in memory, mock key retrieval and use only temporary fixture databases and ephemeral loopback ports; they do not call a model or Cloudflare. `tests/test_item39.py` covers the compatible registered-profile contract and mocked model execution. `tests/test_item39r2.py` covers runner-first creation, disabled-engine rejection, profile scope/version checks and existing row/revision preservation. Their fixed local scratch-directory assumption needs adapting in a different development environment. Browser/model fixtures and private operational evidence are intentionally not published; offline success is not a live-login/model result.

Remote Access verification code is included separately from credentials. Its existing fixed origin/issuer configuration is deployment-specific, not a hosted service offered by this repository. Local mode is the public quick start. Do not expose the loopback backend directly or assume that adding a reverse proxy enables safe remote access; protected ingress, correct audience configuration and deployment review are required.

## Included source

- `server.py`, `local_auth.py`, `remote_auth.py`: real SQLite/API backend, local bootstrap and remote assertion verification.
- `app/item39r2/`: new shell HTML, CSS and navigation/creation layer, served on a fresh backend start.
- `app/item39/`: preserved v39 assets; its scope/storage/composer core is reused by R2 without modifying the running service's files.
- `app/fonts.css`, `app/login.html`, `app/login.js`: runtime font and login assets.
- Selected offline tests only; no operational reports, original product/context documents or real-user evidence.

## Third-party notices and licensing

Embedded NanumGothic fonts are distributed under SIL Open Font License 1.1; see `THIRD_PARTY_NOTICES.md` and `licenses/NanumGothic-OFL.txt`. No license is granted here for the project's own code merely by publishing its source. Third-party font terms apply only to those assets.
