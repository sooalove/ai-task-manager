# 합(合) — 업무 일정·리소스 관리 (ai-task-manager)

> **HAP** = **H**armony · **A**utomation · **P**artnership — 사람 사이의 합(Harmony) · 일정의 합계(Automation) · 힘을 합치다(Partnership)

공수(Hour) 기반 팀 업무 관리 도구. 여러 명이 한 서버에 붙어 일정·공수·가동률을 함께 관리합니다.

상세 설계: `docs/superpowers/specs/2026-12-04-ai-task-manager-design.md`

## 로컬적용
```bash
# 1. GitHub의 최신 수정 내역 내려받기
git pull origin main

# 2. 새 코드로 이미지 재빌드 및 컨테이너 교체 실행
docker compose up -d --build
```

## 서버에 적용
```bash
# 1. 공용 서버(일반 리눅스 x86_64/amd64 기준)용 이미지 빌드
docker build --platform linux/amd64 -t ai-task-manager:latest .

# 2. 완성된 이미지를 tar 파일 하나로 추출
docker save -o ai-task-manager.tar ai-task-manager:latest
# 1. 공용 서버(일반 리눅스 x86_64/amd64 기준)용 이미지 빌드
docker build --platform linux/amd64 -t ai-task-manager:latest .

# 2. 완성된 이미지를 tar 파일 하나로 추출
docker save -o ai-task-manager.tar ai-task-manager:latest

# 폐쇄망 서버로 파일 2개 전송
scp ai-task-manager.tar compose.yaml 사용자명@공용서버IP:~/ai-task-manager/

# compose.yaml 파일수정
build: . 줄을 지우거나 주석(#) 처리하고, image: ai-task-manager:latest를 추가합니다

# 1. tar 파일에서 도커 이미지 등록
docker load -i ai-task-manager.tar

# 3. 컨테이너 실행 (--build 옵션 붙이지 않음)
docker compose up -d
```

## 빠른 시작 (Docker 권장)

```bash
docker compose up -d --build     # 또는 npm run docker:up
# → http://localhost:3100
```

처음 접속하면 **파트 이름 · 파트장 이름 · 사번(6자리)** 을 입력하는 초기 설정 화면이 뜹니다.
이후 파트장이 설정 화면에서 **이름 + 사번**으로 구성원을 추가하면 계정이 바로 만들어집니다.
팀원은 같은 주소로 접속해 자기 이름을 고르고 **초기 비밀번호 `사번1234!`** 로 로그인한 뒤,
그 자리에서 새 비밀번호를 설정합니다.

```bash
npm run docker:logs   # 로그 보기
npm run docker:down   # 중지
```

데이터는 SQLite 파일 하나(`./data/app.db`)에 저장되며 컨테이너를 지워도 남습니다.
**백업은 서버가 자동으로 합니다** — 기동 시 + 24시간마다 `./data/backups/`에 WAL 내용까지 포함한
전체 스냅샷을 남기고 14세대를 보관합니다 (`npm run backup`으로 수동 실행도 가능).
`app.db` 파일을 직접 `cp`로 복사하면 WAL에만 있는 최근 커밋이 빠질 수 있으니,
수동 백업은 반드시 `npm run backup`(또는 `sqlite3 app.db ".backup 대상파일"`)을 쓰세요.

포트를 바꾸려면 `PORT=9000 docker compose up -d`.

## 로컬 개발

```bash
npm install
npm run dev:server   # API 서버 (3100) — 터미널 1
npm run dev          # 화면 (5173, /api 요청은 3100으로 프록시) — 터미널 2

npm test             # 전체 테스트
npm run build        # 타입 검사 + 프로덕션 빌드
npm start            # 빌드 결과물 + API를 한 프로세스로 서빙
```

이 앱은 **서버 전용**입니다 — 서버에 연결되지 않으면 '연결 실패' 화면에서 멈추고
브라우저 로컬 저장으로 빠지지 않습니다 (브라우저마다 데이터가 갈라지는 사고 방지).
개발 중에도 `npm run dev:server`를 함께 띄워야 화면이 동작합니다.
참고: `crypto.randomUUID` 폴백이 있어 HTTPS가 아닌 사내망 `http://서버IP` 접속에서도 동작합니다.

## 핵심 기능

- **공수 가중 진행률**: 하위 TASK 공수 가중 평균으로 상위 진행률 자동 계산
- **이중 지연 경보**: 마감 D-1 + 기간 경과율 대비 진척 부진 자동 감지 🚨
- **가동률 관리**: 파트원별 일 8h 기준 과부하🔴/적정🟢/여유🟡, 연차·반차 반영
- **반복 설정**: 구글 캘린더식 반복(매 N주 · 반복 요일 · 종료 없음/날짜/N회)으로 회차를 미리 생성,
  삭제 시 *이 TASK만 / 이후 전체 / 모든 반복* 중 선택
- **업무 프로세스 템플릿**: 완료한 업무를 하위 구성·체크리스트째 템플릿으로 저장.
  버전과 변경 이력(누가·언제·무엇을)을 남기고, 다음 등록 때 그대로 불러옵니다
- **커스텀 속성**: 설정에서 선택형 속성을 정의하고, '구분 기준'으로 지정하면 제목 앞 배지 + 정렬 기준
- **타임라인**: 일/주/월 단위, 세 화면이 같은 열 체계를 공유

## 구조

```
src/            화면 (React + TypeScript + Tailwind, 상태는 Zustand)
  domain/       순수 계산 — 진행률·지연 판별·가동률·반복 규칙 (UI 의존 없음)
  data/         저장소 — repository.ts(인터페이스) / localStorage / remote(서버)
server/         API + 정적 서빙 (Node 내장 http·node:sqlite만 사용, 런타임 의존성 0)
  db.js         SQLite 스키마·세션·비밀번호
  app.js        REST 엔드포인트
```

### 동기화 방식

화면은 지금까지처럼 동기로 읽고 쓰고, 저장소 계층이 **바뀐 항목만 추려(diff)** 서버에 보냅니다.
전체 문서를 덮어쓰지 않으므로 서로 다른 TASK를 고친 두 사람의 작업이 모두 남습니다.
다른 사람의 변경은 5초 주기로 받아옵니다.

### 계정과 비밀번호

- 모든 계정은 **사번 6자리**를 가집니다. 식별 키는 내부 id라 사번을 바꿔도 기존 데이터가 유지됩니다
- 파트장이 구성원을 추가하면 초기 비밀번호가 **`사번1234!`** 로 자동 설정됩니다 (예: 사번 200002 → `2000021234!`)
- 초기 비밀번호로 로그인하면 **비밀번호 변경 화면을 반드시 거쳐야** 앱에 들어갑니다.
  새 비밀번호는 8자 이상이어야 하고 초기 비밀번호와 같을 수 없습니다
- 파트장은 **비밀번호 초기화**로 `사번1234!` 상태로 되돌릴 수 있고, 이때 그 사용자의 기존 로그인은 모두 해제됩니다
- 사번은 파트 안에서 중복될 수 없습니다

### 보안 수준

- 비밀번호는 **scrypt + 사용자별 솔트**로 서버에만 저장되며, 해시는 API 응답에 나가지 않습니다
- 세션 토큰은 각 브라우저에만 보관되어 사용자끼리 섞이지 않습니다
- 비밀번호 변경은 **본인 또는 같은 파트의 파트장**만 가능합니다
- 사내망 소규모 팀을 전제로 한 수준입니다. 인터넷에 직접 노출한다면 앞단에 HTTPS 리버스 프록시를 두세요

## API

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/health` | 서버 상태, 초기화 여부 |
| POST | `/api/setup` | 최초 1회 — 파트·파트장 생성 (사번 필요) |
| GET | `/api/members` | 로그인 화면용 구성원 목록 |
| POST | `/api/members` | 구성원 추가 — 초기 비밀번호 자동 발급 (파트장) |
| POST | `/api/members/employee-no` | 사번 변경 (파트장) |
| POST | `/api/auth/login` · `/api/auth/logout` | 로그인 / 로그아웃 |
| GET | `/api/state` | 공유 상태 전체 (인증 필요) |
| POST | `/api/ops` | 변경분 반영 (인증 필요) |
| POST | `/api/members/password` | 본인 변경 / 파트장 초기화 |
