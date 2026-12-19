# 여백 · Research Workspace

한국어 단일 사용자용 프로젝트 지식 작업공간입니다. 독립 Home 대화, 프로젝트별 주제·문서·자료, 실행기 우선 생성, 문서 버전 이력과 검토 후 반영하는 모델 제안을 지원합니다. 현재 소스는 **item55 후보**이며, 소스 공개는 운영 서비스 적용이나 사용자 화면 수락을 뜻하지 않습니다.

## Workspace layout

Home/프로젝트/주제 탐색과 프로젝트를 넘나드는 열린 대화 탭을 유지합니다. 모든 탭에 프로젝트 이름을 표시하고 같은 프로젝트의 동명 주제는 짧은 ID로 구분합니다. 사이드바 상태는 저장된 실제 작업 상태이며 가상의 진행률이 아닙니다. 상단의 문서 패널 동작, composer의 보내기/저장만, 접힌 실행 설정을 구분했습니다. 문서 제목은 한 번만 노출하고 문서 전환을 접을 수 있으며 편집기는 가용 높이를 사용합니다. 문서 패널은 닫기·너비 전환을 지원하고 태블릿에서 대화와 문서를 왕복해도 편집 초안을 보존합니다. 두 테마를 유지합니다. 프로젝트와 대화의 **＋**는 실행기 우선 생성 시트이며 역할 프로필 등록은 필수가 아닙니다. Home 첫 전송도 별도 프로필 등록 대신 실행 설정을 먼저 선택합니다.

## 전송 맥락과 원문 근거

- 문서 열람/편집과 전송 선택은 별개입니다. 일반 대화는 문서 전문을 기본 첨부하지 않습니다. **전송 맥락**에서 문서·자료·다른 주제의 결론/반례 메시지를 버전과 함께 명시 선택할 수 있습니다. 선택과 제외는 대화별로 저장됩니다.
- **이번 입력 제외**는 문서 전문, 현재 대화, 고정 선택, 자동 발췌와 그 파생 참조보다 우선합니다. 필수 문서 수정 대상이나 명시 포함과 충돌하면 전송을 차단합니다. 정정·삭제된 원본에 의존한 요약/응답/반영 문서의 자동 재사용을 막으며 과거 객체·원문 버전은 삭제하지 않습니다. 입력 이력이 없거나 판별이 불확실한 파생 결과는 미확인으로 취급합니다. 단순 추가 발언은 정정과 구별하여 이후 내용 미반영으로 표시합니다. 무효 내용을 강제로 포함하는 우회 기능은 없습니다.
- **입력 미리보기**는 `/api/input-preview`의 읽기 전용 서버 조립 결과입니다. 모델 호출과 DB 쓰기는 하지 않습니다. 실제 작업도 같은 조립 함수를 사용하고 전송한 발췌문, 범위, 버전, 확보 수준, 절단 여부와 SHA-256을 기록합니다. 표시는 **전송한 입력**이며 모델이 실제 참고했음을 주장하지 않습니다. 오래된 작업에 없던 발췌문을 소급해서 만들어 채우지 않습니다.
- 명시 항목을 먼저 확보하고 자동 요약/자료/문서를 결정론적으로 순환 배분합니다. 기존 한도인 12개·32,000자와 자동 항목당 6,000자를 유지합니다. 명시 항목의 예산 초과나 선택 버전 변경은 조용히 누락하지 않고 전송 차단과 미리보기 경고로 알립니다. 자동 발췌는 전문 첨부와 다른 범위이며 전체 프로젝트를 읽는 기능이 아닙니다.
- 검색은 일치 구절을 담은 결과를 보여 주고 정확한 메시지/구절로 이동합니다. 검색 결과를 현재 대화의 입력 근거로 직접 연결할 수 있습니다. 서버는 프로젝트를 넘는 원문 참조를 거부합니다. 추천·임베딩·자동 학습·새 실행기는 추가하지 않았습니다.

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
node --check app/item55/workspace.js
python3 -m unittest discover -s tests -p test_item55.py -v
```

The authentication tests generate dummy RSA keys/claims in memory, mock key retrieval and use only temporary fixture databases and ephemeral loopback ports; they do not call a model or Cloudflare. `tests/test_item39.py` covers the compatible registered-profile contract and mocked model execution. `tests/test_item39r2.py` covers runner-first creation, disabled-engine rejection, profile scope/version checks and existing row/revision preservation. Their fixed local scratch-directory assumption needs adapting in a different development environment. Browser/model fixtures and private operational evidence are intentionally not published; offline success is not a live-login/model result.

Remote Access verification code is included separately from credentials. Its existing fixed origin/issuer configuration is deployment-specific, not a hosted service offered by this repository. Local mode is the public quick start. Do not expose the loopback backend directly or assume that adding a reverse proxy enables safe remote access; protected ingress, correct audience configuration and deployment review are required.

## Included source

- `server.py`, `local_auth.py`, `remote_auth.py`: real SQLite/API backend, local bootstrap and remote assertion verification.
- `app/item55/`: 별도 버전 경로로 제공하는 후보 HTML/CSS와 입력 선택·미리보기·원문 연결 계층입니다.
- `app/item39r2/`, `app/item39/`: 보존한 이전 자산입니다. item55가 기존 스코프·초안·편집 리비전·생성 로직을 재사용합니다. 실행 중인 이전 서버가 참조하는 파일은 수정하지 않습니다.
- `app/fonts.css`, `app/login.html`, `app/login.js`: runtime font and login assets.
- Selected offline tests only; no operational reports, original product/context documents or real-user evidence.

`tests/test_item55.py`는 격리 SQLite에서 기본 전문 첨부 해제, 제외 우선 및 파생 체인, 원문 정정/삭제/추가 구분, 미리보기 무쓰기, 실제 발췌 해시, 명시 버전 및 프로젝트 격리, 문서 과밀 후보와 예산 경고를 검증합니다. 실행 결과는 실제 provider 가용성의 증거가 아닙니다. 운영 적용은 별도 승인 후에만 수행해야 하며, 승인 전에는 현재 프로세스와 `127.0.0.1:8765` 운영 바인딩을 유지합니다. 적용 전 미저장 편집 보존, 실행 작업/검색 확인, 별도의 최신 보호 SQLite online backup이 필요합니다. 이 후보는 자동 서비스 재시작이나 DB 파괴적 마이그레이션을 수행하지 않습니다.

## Third-party notices and licensing

Embedded NanumGothic fonts are distributed under SIL Open Font License 1.1; see `THIRD_PARTY_NOTICES.md` and `licenses/NanumGothic-OFL.txt`. No license is granted here for the project's own code merely by publishing its source. Third-party font terms apply only to those assets.
