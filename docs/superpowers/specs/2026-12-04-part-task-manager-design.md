# 파트 일정·리소스 관리 앱 (part-task-manager) — 설계 스펙

> 작성일: 2026-12-04
> 상태: 사용자 승인 대기 → 승인 후 구현 계획(writing-plans) 단계로 전환
> 참고 문서: `/Users/kiyoungkim/Documents/AIS/part_task_management_spec.md` (이전 브레인스토밍 기준 문서 — 본 스펙이 이를 대체함)

---

## 1. 개요

파트(팀) 단위 업무를 **공수(Hour)** 기반으로 관리하는 웹 애플리케이션.
단순 건수 기반 진행률의 착시를 없애고, 지연을 조기에 경보하며, 파트원별 부하를
한눈에 보여주고, 반복 업무의 노하우를 템플릿으로 축적한다.

### 1.1 확정된 핵심 결정 (브레인스토밍 결과)

| 항목 | 결정 |
|---|---|
| 핵심 사용자 | 개인 뷰(내 일정)와 파트장 뷰(파트 전체) **둘 다 1순위** |
| 핵심 문제 | ① 공수 가중 진행률 ② 지연 조기 경보 ③ 리소스 부하 관리 ④ 반복 업무 템플릿 — 전부 1차 범위 |
| 사용 규모 | **여러 파트/팀**이 각자의 공간을 갖는 구조 (데이터 모델부터 멀티파트 전제) |
| 배포/인증 | **프로토타입 우선.** 로컬에서 도는 완성형 앱으로 기능 검증 후 인프라·인증 결정 |
| 도메인 규칙 | 고정값이 아니라 **설정 메뉴에서 파트별 조정** (기존 기획서 값은 기본값) |
| 완료 조건 | **체크리스트.** 체크 비율이 진행률에 자동 반영. 체크리스트 없는 TASK는 수동 % |
| 가용 시간 | 연차(0h)·반차(4h)·사용자 지정 시간을 날짜별 등록 → 그날 가동률 분모에 반영 |
| 일별 공수 배분 | 1차는 균등 배분(예상 공수 ÷ 영업일수). 요일별 커스텀 배분은 2차 |
| 주기 생성 | 1차는 수동 일괄 생성(템플릿 화면의 버튼). 자동(cron) 생성은 2차 |

### 1.2 1차 버전에서 의도적으로 제외 (2차 후보)

- 드래그 앤 드롭 업무 재배치 (1차는 편집 모달로 담당자/일정 변경)
- 요일별 커스텀 공수 배분
- 월간 뷰 (1차는 주간 뷰 중심)
- 알림/푸시
- 로그인·인증, 서버 배포 (저장소 추상화로 전환 경로만 확보)

---

## 2. 아키텍처

### 2.1 기술 스택

- **React + TypeScript + Vite** — SPA
- **Tailwind CSS** — 스타일
- **Zustand** — 상태 관리
- **date-fns** — 날짜 계산
- **Vitest** — 테스트
- 저장: **localStorage** (저장소 추상화 뒤에 숨김)

### 2.2 구조 원칙

```
src/
  domain/          # 순수 계산 로직 (UI·저장소 무관, 단위 테스트의 본체)
    progress.ts    #   가중 진행률, 상위 롤업, 체크리스트→진행률
    risk.ts        #   이중 지연 판별
    workload.ts    #   일별 공수 배분, 가동률 판정
    recurrence.ts  #   다음 주기 계산, 템플릿 갱신
  data/
    repository.ts  # Repository 인터페이스 (추후 서버 API 구현으로 교체 가능)
    localStorageRepository.ts
    schema.ts      # 저장 스키마 + 버전 + 마이그레이션 훅
  store/           # Zustand 스토어 (repository 주입)
  ui/              # 화면·컴포넌트
```

- **파생 값은 저장하지 않는다.** 지연 임박, 공수 편차, 상위 TASK 롤업(시작/마감/총공수/가중
  진행률/상태)은 전부 조회 시점에 `domain/` 함수로 계산한다.
- **현재 사용자 시뮬레이션:** 로그인 대신 상단 셀렉터로 파트·현재 사용자를 전환하며
  파트원/파트장 시점을 검증한다. 추후 인증 도입 시 이 지점만 교체.
- **JSON 내보내기/가져오기**로 데이터 백업·공유 보완.

---

## 3. 데이터 모델

```ts
type ID = string; // uuid

interface Part { id: ID; name: string; createdAt: string }

interface Member {
  id: ID; partId: ID; name: string;
  role: 'LEADER' | 'MEMBER';
}

type CycleType = 'SINGLE' | 'DAILY' | 'WEEKLY' | 'MONTHLY'
  | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL' | 'ONGOING';

type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';

interface ChecklistItem { id: ID; text: string; done: boolean }

interface Task {
  id: ID; partId: ID;
  parentTaskId?: ID;          // 있으면 하위 TASK (최대 2단계)
  templateId?: ID;            // 템플릿에서 생성된 경우 원본 참조
  cycleType: CycleType;       // 상위/단일 TASK만 의미. 하위는 상위 상속
  title: string;
  description?: string;
  prerequisites?: string;     // 필요 사항
  assigneeId?: ID;            // 단일/하위 TASK는 필수, 상위는 선택(대표 책임자)
  startDate: string;          // ISO date
  endDate: string;
  status: TaskStatus;         // 하위 있는 상위 TASK는 파생값 (저장은 하되 롤업이 우선)
  estimatedHours: number;     // 0.5 단위, 최소 0.5. 하위 있는 상위는 파생
  actualHours?: number;       // DONE 시 입력
  progress: number;           // 0~100. 체크리스트 있으면 파생, 하위 있는 상위는 파생
  checklist: ChecklistItem[]; // 완료 조건
  createdAt: string; updatedAt: string;
}

interface TaskTemplate {
  id: ID; partId: ID;
  cycleType: CycleType;       // SINGLE 제외
  title: string;
  description?: string;
  prerequisites?: string;
  estimatedHours: number;
  checklist: { text: string }[];        // done 상태 없는 원형
  children: Omit<TaskTemplate, 'children' | 'cycleType' | 'partId'>[]; // 하위 템플릿
  defaultAssigneeId?: ID;
  lastGeneratedPeriodKey?: string;      // 중복 생성 방지용 (예: '2026-W49', '2026-12')
  updatedAt: string;
}

interface CapacityOverride {
  id: ID; partId: ID; memberId: ID;
  date: string;               // ISO date
  availableHours: number;     // 연차=0, 반차=4, 또는 사용자 지정
  label: '연차' | '반차' | '기타';
}

interface PartSettings {
  partId: ID;
  standardDailyHours: number;     // 기본 8.0
  overloadThresholdHours: number; // 기본 8.0 (초과 시 🔴)
  idleThresholdHours: number;     // 기본 5.0 (미만 시 🟡)
  workingWeekdays: number[];      // 기본 [1,2,3,4,5] (월~금)
  holidays: string[];             // ISO date 목록
  hourUnit: number;               // 기본 0.5
  varianceThresholdRatio: number; // 기본 0.3 (+30% 초과 시 ⚠️)
  dueSoonDays: number;            // 기본 1 (D-1)
  progressLagEnabled: boolean;    // 기본 true (진척 부진 판별)
  enabledCycleTypes: CycleType[]; // 기본 전체
  cycleGenerationMode: 'MANUAL';  // 1차는 MANUAL 고정 (2차에서 'AUTO' 추가)
}
```

저장 루트에는 `schemaVersion: number`를 포함한다.

---

## 4. 핵심 계산 규칙 (domain/ 모듈 명세)

### 4.1 진행률 (`progress.ts`)

- **체크리스트 TASK:** `progress = round(done 수 ÷ 전체 수 × 100)`. UI에서 수동 입력 잠김.
- **체크리스트 없는 TASK:** 수동 % 입력 (0~100).
- **상위 TASK (하위 ≥ 1):**
  - 진행률 = `Σ(하위 estimatedHours × 하위 progress) ÷ Σ(하위 estimatedHours)`
  - 총 예상 공수 = 하위 합계, 시작일 = 하위 최소, 마감일 = 하위 최대 — 모두 읽기 전용 롤업
  - 상태 파생: 하위 전부 DONE → DONE / 하나라도 IN_PROGRESS 또는 DONE → IN_PROGRESS / 전부 TODO → TODO
- 검증 예시: `A(2.0h, 100%) + B(6.0h, 0%)` → 상위 진행률 **25%**

### 4.2 지연 판별 (`risk.ts`)

`status !== 'DONE'`이면서 아래 중 하나면 🚨 지연 임박:

1. **마감 임박:** `today >= endDate - dueSoonDays(영업일 아님, 달력일 기준)`
2. **진척 부진:** `progressLagEnabled`이고 `today >= startDate`일 때,
   `경과 영업일 비율(%) > progress(%)`
   - 경과 비율 = `(시작일~오늘의 영업일 수) ÷ (시작일~마감일의 영업일 수)` (당일 포함)
   - 시작일 전 TASK는 발동하지 않음 (오탐 방지)

### 4.3 가동률 (`workload.ts`)

- TASK의 일평균 부하 = `estimatedHours ÷ 기간 내 영업일 수` (영업일 = workingWeekdays − holidays)
- 담당자별·날짜별로 배정 TASK의 일평균 부하를 합산
- **그날의 가용시간** = CapacityOverride 있으면 그 값, 없으면 `standardDailyHours`
- **판정 (비율 기준 — 반차인 날도 일관):**
  - 🔴 과부하: `부하 > 가용시간 × (overloadThresholdHours ÷ standardDailyHours)`
  - 🟡 여유: `부하 < 가용시간 × (idleThresholdHours ÷ standardDailyHours)`
  - 🟢 적정: 그 사이
- **DONE TASK는 내일 이후 날짜의 부하 집계에서 제외** (과거 칸은 유지)
- 주간 합계(주 X.Xh)와 주간 대표 상태(과부하 일수 ≥ 1이면 🔴 우선)도 제공

### 4.4 공수 편차

- DONE 처리 시 `actualHours` 입력 프롬프트 (건너뛰기 가능)
- `actualHours > estimatedHours × (1 + varianceThresholdRatio)` → ⚠️ 공수 편차 배지
- 배지는 DONE 상태에서만 표시 (DONE 취소 시 actualHours는 보존, 배지는 숨김)

### 4.5 주기 생성·템플릿 (`recurrence.ts`)

- **다음 기간 계산:** WEEKLY → 다음 주 (주 시작 월요일), MONTHLY → 다음 달,
  QUARTERLY/SEMI_ANNUAL/ANNUAL → 해당 간격, DAILY → 다음 영업일,
  ONGOING → 기간 자동 산정 없음(생성 시 날짜 직접 입력, 수시 생성 가능)
- 생성 시 기간 키(`2026-W50`, `2027-01` 등)를 `lastGeneratedPeriodKey`와 대조해
  **같은 기간 중복 생성 방지** — 이미 있으면 건너뛰고 "이미 생성됨" 알림
- 템플릿 → TASK 복제: 제목, 설명, 필요사항, 체크리스트(미체크 상태), 예상 공수,
  기본 담당자, 하위 구조 전체
- **템플릿 학습 루프:** `cycleType !== 'SINGLE'`인 TASK를 DONE 처리하면
  "이번 회차의 실제 공수·체크리스트·필요사항으로 템플릿을 갱신할까요?" 확인
  → 승인 시 템플릿의 estimatedHours(실제값), checklist, prerequisites 갱신

---

## 5. 화면 구성

네비게이션: **[내 일정] [파트 전체] [템플릿] [설정]** + 상단 파트/현재 사용자 전환 셀렉터

### 5.1 내 일정 (My Dashboard)

- 상단 요약 카드 3개: `예정(건수/총h)` `진행 중(건수/총h)` `지연 임박(건수/총h)`
- 내 TASK 주간 타임라인: 바 내부에 `[주기배지] 업무명 (예상h · 진행률%)`
- 바에서 바로: 체크리스트 토글, 진행률 조정, 완료 처리(+actualHours 입력)

### 5.2 파트 전체 — 탭 A: 파트원별 주간현황

- 행 = 파트원(주간 가동률 요약), 열 = 영업일(월~금)
- 셀: 일별 부하 `X.Xh` + 🔴🟢🟡, 연차/반차 표시
- 행 하단: 해당 파트원의 TASK 바 (지연 🚨, 편차 ⚠️ 배지)
- 필터: 전체 인원 / 과부하만 / 여유만 / 지연임박만

### 5.3 파트 전체 — 탭 B: TASK별 진행현황

- 상위/하위 트리(접기·펼치기) + 주간 바
- 상위 행: `[주기배지] 제목 (총 Xh · 가중진행률 X%)` + 🚨/⚠️ 배지
- 필터: 상태 / 주기 / 담당자 / 지연임박만

### 5.4 템플릿

- 템플릿 목록 (주기, 예상 공수, 마지막 생성 기간)
- `[다음 주기 생성]` — 선택 또는 일괄, 중복 기간은 건너뜀
- 템플릿 편집 (체크리스트·하위 구조 포함)

### 5.5 설정

| 그룹 | 항목 | 기본값 |
|---|---|---|
| 파트/구성원 | 파트 생성·이름 변경, 파트원 추가/제거, 역할 지정 | — |
| 근무 기준 | 하루 표준 근무시간 | 8.0h |
| | 가동률 경계 (과부하/여유) | >8h 🔴 / <5h 🟡 |
| | 영업일, 공휴일 등록 | 월~금 |
| 공수 규칙 | 공수 입력 단위 | 0.5h |
| | 공수 편차 임계치 | +30% |
| 지연 판별 | 마감 임박 기준 | D-1 |
| | 진척 부진 판별 사용 | 켬 |
| 주기/템플릿 | 활성 주기 유형 | 전체 |
| | 다음 주기 생성 방식 | 수동 |
| 데이터 | JSON 내보내기/가져오기 | — |

### 5.6 TASK 등록·편집 모달 (공통)

- 제목, 설명, 필요사항, 주기(상위/단일만), 담당자, 시작/마감일, 예상 공수(0.5 단위),
  체크리스트 편집, 하위 TASK 추가(상위에서)
- 하위가 있는 상위는 일정·공수·진행률 필드가 읽기 전용(롤업 표시)

---

## 6. 엣지 케이스 규칙

1. 시작일 > 마감일 입력 차단 (저장 전 검증)
2. 기간 내 영업일 0일 → 저장 시 경고, 부하는 시작일 하루에 집중 배분
3. 진척 부진 판별은 시작일 이후에만 발동
4. 체크리스트 항목을 모두 삭제 → 마지막 자동 진행률 값을 유지한 채 수동 모드 복귀
5. DONE 취소 → actualHours 보존, 편차 배지는 숨김
6. 파트원 제거 → 담당 TASK는 미배정 전환 + 미배정 경고 노출 (데이터 삭제 없음)
7. 주기 중복 생성 방지 (기간 키 대조)
8. localStorage 파싱 실패 → 빈 상태로 덮어쓰지 않고 복구 안내 + JSON 가져오기 유도
9. 공수 입력은 `hourUnit`(0.5) 단위·최소값 검증
10. 하위 TASK 추가로 상위 기간이 자동 확장 (롤업이므로 자연 처리)
11. 2단계 초과 계층 생성 차단 (하위 TASK에는 하위 추가 불가)

---

## 7. 테스트 전략

- **domain/ 4개 모듈은 TDD** — 단위 테스트가 본체
  - progress: 가중 평균(2h·100% + 6h·0% = 25%), 체크리스트 비율, 상태 파생, 롤업
  - risk: D-1 당일/전일/경계, 시작 전 미발동, 경과 영업일 비율 (공휴일 포함 케이스)
  - workload: 균등 배분, 반차 날 비율 판정, DONE 제외, 영업일 0일 케이스
  - recurrence: 주기별 다음 기간 (월말/분기/연 경계), 기간 키 중복 방지, 템플릿 갱신
- **data/:** localStorage 모킹으로 저장↔복원 round-trip, 스키마 버전 마이그레이션
- **UI:** 핵심 플로우 1~2개 컴포넌트 테스트 (TASK 생성 → 상위 롤업 반영)
- **수동 검증 시나리오 (E2E 대체):**
  1. 파트 2개 생성 → 전환 시 데이터 완전 분리 확인
  2. 상위+하위 2개 TASK 생성 → 롤업(기간/공수/진행률/상태) 확인
  3. 체크리스트 3개 중 1개 체크 → 진행률 33% 자동 반영
  4. 마감 내일인 TASK → 🚨 / 4일 일정 3일차 진행률 50% → 🚨
  5. 한 명에게 9h/일 배정 → 🔴, 반차 등록일에 5h 배정 → 🔴 (비율 판정)
  6. 주별 템플릿 → 다음 주기 생성 → 같은 주 재생성 시 건너뜀
  7. 반복 TASK 완료(실제 공수 입력) → 템플릿 갱신 확인 → 다음 생성에 반영
  8. JSON 내보내기 → 데이터 삭제 → 가져오기 복원

---

## 8. 구현 이후 로드맵 (참고)

1. **2차:** 드래그 앤 드롭 재배치, 요일별 커스텀 배분, 월간 뷰, 주기 자동 생성(cron)
2. **서비스화:** Repository를 서버 API 구현으로 교체, 로그인·권한(파트장/파트원),
   PostgreSQL, 사내 배포 — 배포·인증 방식은 프로토타입 검증 후 결정
