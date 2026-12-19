# DB 스키마 변경과 데이터 이행(마이그레이션) 규칙

> **규칙 (2026-12-08 수립):** DB에 저장된 운영 데이터가 있는 한, 스키마 변경이 기존 데이터에
> 영향을 주는 경우 반드시 ① 영향도 분석, ② 데이터 보존 이행 스크립트, ③ 적용 절차(백업 포함)를
> 함께 제공한다. 마이그레이션 없는 파괴적 변경(컬럼 삭제·타입 변경·테이블 재생성)은 금지.

## 저장 구조 요약

| 위치 | 내용 |
|---|---|
| 서버 SQLite (`data/app.db`, 도커에서는 `./data` 볼륨) | `entities`(컬렉션별 JSON 문서), `credentials`, `sessions`, `meta` |
| 브라우저 localStorage (`ai-task-manager` 키, 단독 모드) | `AppData` JSON 전체 |

두 저장소 모두 **문서(JSON) 중심**이라 변경 유형에 따라 필요한 작업이 다르다.

## 변경 유형별 작업 기준

1. **컬렉션/필드 추가 (추가 전용)** — 기존 데이터 무영향.
   - 서버: `server/db.js`의 `COLLECTIONS`에 이름 추가.
   - 클라이언트: `AppData`·`emptyData()`에 필드 추가 + `migrate()`에서 기본값 채움.
   - 별도 이행 스크립트 불필요. 단, 테스트로 "옛 데이터 로드 시 기본값 채움"을 증명한다.
2. **기존 문서의 필드 의미·형태 변경, 테이블 DDL 변경 (파괴적)** — 이행 필수.
   - `server/db.js`의 `DB_MIGRATIONS` 배열에 다음 버전 단계를 추가한다:
     ```js
     { version: N, name: '무엇을-어떻게', up: (db) => { /* 기존 행을 보존 변환하는 SQL/JS */ } }
     ```
   - 각 단계는 트랜잭션으로 실행되고 실패 시 롤백된다. 적용된 버전은 `meta.dbSchemaVersion`에
     기록되어 서버 기동(`openDb`) 시 미적용 단계만 순차 실행된다(멱등).
   - 브라우저 데이터는 `src/data/localStorageRepository.ts`의 `migrate()`에 같은 변환을 추가하고,
     되돌릴 수 없는 변환이면 `SCHEMA_VERSION`을 올린다.
   - 문서 JSON 내부 구조 변환은 `up`에서 `entities`를 읽어 `JSON.parse → 변환 → UPDATE` 한다.

## 백업 파일 읽는 법 (data/backups)

| 접두어 | 의미 |
|---|---|
| `manual-` | 수동 백업 — 설정 > 데이터 백업 > [지금 서버 백업] 또는 `npm run backup` |
| `startup-` | 서버 기동 직전 자동 스냅샷 (마이그레이션 적용 전 상태) |
| `daily-` | 운영 중 24시간 주기 자동 백업 |
| `app-` | 라벨 도입(2026-12-19) 이전 형식 |

복원: 컨테이너를 내리고 원하는 백업을 `data/app.db`로 복사 후 재기동.

## 적용 절차 (서버 운영 DB)

1. **백업** — 적용 전 반드시:
   ```bash
   # 도커 운영 중이면 먼저 내리거나, sqlite3 백업 명령으로 일관된 사본을 뜬다
   sqlite3 data/app.db "PRAGMA wal_checkpoint(TRUNCATE);"
   cp data/app.db "data/app.db.bak-$(date +%Y%m%d-%H%M%S)"
   ```
2. **적용** — 새 버전 배포 후 서버 기동 시 자동 적용된다:
   ```bash
   npm run docker:up   # 또는 npm start
   ```
   기동 로그와 `sqlite3 data/app.db "SELECT value FROM meta WHERE key='dbSchemaVersion';"`로
   버전이 올라갔는지 확인한다.
3. **검증** — 로그인 → 주요 화면 확인. 테스트는 배포 전에 `npm test`로 통과 상태여야 한다.
4. **복구** — 문제가 생기면 컨테이너를 내리고 백업 파일을 되돌린 뒤 이전 이미지로 기동한다:
   ```bash
   npm run docker:down
   cp data/app.db.bak-<시각> data/app.db
   ```

## 이력

| 날짜 | 버전 | 변경 | 기존 데이터 영향 | 이행 |
|---|---|---|---|---|
| 2026-12-08 | v1 (baseline) | `feedback` 컬렉션 추가(개선 요청 게시판), 버전 관리 체계 도입 | **없음** — 추가 전용. `entities` DDL 불변, 옛 localStorage는 `migrate()`가 `feedback: []` 채움 | 불필요 (v1은 버전 기록만) |
| 2026-12-11 | v1 유지 | ~~`Task.workLog`(일자별 수행시간 기록)~~ **같은 날 철회** — 요구는 '기록'이 아니라 예상 공수의 일자별 분배 표시였음. 분배는 파생 계산(`dailyHoursForTask`)이라 스키마 변경 없음 | **없음** — 그 사이 저장된 workLog 필드가 문서 JSON에 남아 있어도 앱이 읽지 않아 무해 | 불필요 |
| 2026-12-11 | v1 유지 | `Task.plannedStarts` 추가 — 일 뷰 시간대 플래너('yyyy-MM-dd' → 'HH:mm' 시작 시각). 블록 길이는 하루 분량에서 파생 | **없음** — 추가 전용 옵션 필드 | 불필요 |
| 2026-12-12 | **v2** | `strip-worklog` — 철회된 workLog 잔존 필드를 tasks 문서에서 제거 (마이그레이션 체계의 첫 실변환) | 잔존 필드만 삭제, 나머지 보존 — 기동 시 자동 적용·실패 시 롤백 | `DB_MIGRATIONS` v2 + 보존 테스트. 적용 전 자동 백업이 기동 시 선행됨 |
| 2026-12-15 | **v3** | `merge-prerequisites-into-description` — '필요 사항' 필드 폐지. 기존 값은 상세 내용 맨 앞에 `## 필요 사항` 섹션으로 병합 (tasks·templates·템플릿 children 전부) | **데이터 보존** — 내용은 상세 내용으로 이동, 빈 값만 제거. 같은 변환을 localStorage `migrate()`에도 적용 | `DB_MIGRATIONS` v3 + 서버·클라이언트 병합 테스트. 기동 시 자동 백업 선행 |
