# ai-task-manager

파트 일정·리소스 관리 앱. 프런트(React 19 + Zustand + Tailwind v4) + 서버(Node 내장 http + node:sqlite, 외부 의존성 없음) + Docker 운영.

## DB 변경 규칙 (필수)

운영 데이터가 있다 — 서버 `data/app.db`(도커 `./data` 볼륨)와 단독 모드 브라우저 localStorage.
스키마 변경이 기존 데이터에 영향을 주면 **이행 스크립트와 적용 절차(백업 포함)를 반드시 함께 제공**한다.
세부 기준과 절차는 `docs/db-migrations.md`를 따를 것.

- 서버: `server/db.js`의 `DB_MIGRATIONS`에 버전 단계 추가 (`meta.dbSchemaVersion`으로 추적, 트랜잭션 적용)
- 클라이언트: `src/data/localStorageRepository.ts`의 `migrate()`에 같은 변환 반영
- 마이그레이션 없는 파괴적 변경(컬럼 삭제·타입 변경·테이블 재생성) 금지, 적용 전 백업 필수

## 자주 쓰는 명령

- 테스트: `npm test` / 빌드(타입체크 포함): `npm run build`
- 개발: `npm run dev`(프런트) + `npm run dev:server` / 운영: `npm run docker:up`
