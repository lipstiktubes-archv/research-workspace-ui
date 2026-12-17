# 여백 · Research Workspace

Single-user research and writing workspace with a Korean UI, independent Home conversations, project-scoped knowledge, registered agent selection, document revision history and reviewable model-generated proposals. This repository publishes the **v39 implementation**, not the earlier static mockup or a placeholder.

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

The UI can register multiple agent profiles, but they all use **one local Claude Code runner and its existing login**. Other providers, API-key login, Codex and independent multi-agent executors are not supported. The app accepts only a login reference, never credentials. Choose a registered profile and one of the model identifiers allowed by this implementation (`claude-opus-5-5` or `claude-sonnet-5-5`). Availability depends on your CLI/provider; no live-call guarantee is implied by publication.

The existing candidate has a fixed `CLI` executable constant in `server.py`; on another machine it must point to your own Claude Code executable before model execution. The runner must support the flags in `run_job`, including restricted/tool-free execution and JSON output. Do not weaken those restrictions to bypass an incompatible CLI. The app checks returned canonical model/provider identity and rejects mismatches. Only one model job can run at a time; it does not automatically retry failed calls.

**보내기** invokes the model. **메시지만 저장** does not. Document proposals require review before application. Crossref search is a separate network action; metadata is not evidence that a full paper was read. Zotero sync, PDF acquisition, automation and a deep context/retrieval engine are not implemented.

## Focused offline checks

Use an isolated Python environment if installing optional dependencies:

```sh
python3 -m pip install PyJWT cryptography
mkdir -p .scratch
TMPDIR="$PWD/.scratch" python3 -m unittest discover -s tests -p test_access_jwt.py -v
node --check app/item39/app.js
```

The authentication tests generate dummy RSA keys/claims in memory, mock key retrieval and use only temporary fixture databases and ephemeral loopback ports; they do not call a model or Cloudflare. `tests/test_item39.py` also covers explicit agent selection with mocked model execution; its inherited fixed scratch-directory assumption needs adapting in a different development environment. The source is intentionally published without changing that candidate.

Remote Access verification code is included separately from credentials. Its existing fixed origin/issuer configuration is deployment-specific, not a hosted service offered by this repository. Local mode is the public quick start. Do not expose the loopback backend directly or assume that adding a reverse proxy enables safe remote access; protected ingress, correct audience configuration and deployment review are required.

## Included source

- `server.py`, `local_auth.py`, `remote_auth.py`: real SQLite/API backend, local bootstrap and remote assertion verification.
- `app/item39/`: active v39 HTML, JavaScript and CSS.
- `app/fonts.css`, `app/login.html`, `app/login.js`: runtime font and login assets.
- Selected offline tests only; no operational reports, original product/context documents or real-user evidence.

## Third-party notices and licensing

Embedded NanumGothic fonts are distributed under SIL Open Font License 1.1; see `THIRD_PARTY_NOTICES.md` and `licenses/NanumGothic-OFL.txt`. No license is granted here for the project's own code merely by publishing its source. Third-party font terms apply only to those assets.
