# 파트 일정·리소스 관리 앱 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공수(Hour) 기반 파트 일정·리소스 관리 웹앱 프로토타입 — 가중 진행률, 이중 지연 경보, 가동률, 반복 템플릿을 갖춘 React SPA.

**Architecture:** 순수 계산 로직(`src/domain/`)과 저장소 추상화(`src/data/`)를 UI에서 완전히 분리한 React SPA. 파생값(롤업·지연·편차)은 저장하지 않고 조회 시점에 계산. localStorage 저장이지만 Repository 인터페이스 뒤에 숨겨 추후 서버 전환 가능.

**Tech Stack:** React 19 + TypeScript + Vite, Tailwind CSS v4 (`@tailwindcss/vite` 플러그인), Zustand(`create<T>()()` 커리드 폼), date-fns, Vitest + @testing-library/react(jsdom).

**Spec:** `docs/superpowers/specs/2026-12-04-part-task-manager-design.md` — 본 계획의 모든 규칙·수치는 이 스펙에서 온다. 실행자는 스펙을 먼저 읽을 것.

## Global Constraints

- 프로젝트 루트는 `/Users/kiyoungkim/dev/part-task-manager` (git 저장소 초기화됨; 2026-12-04 iCloud 파일 퇴거 문제로 ~/Documents/AIS에서 이동). 모든 경로는 이 루트 기준.
- 모든 날짜는 `'yyyy-MM-dd'` 문자열(ISO). 문자열 비교(`a <= b`)가 날짜 비교와 동치임을 활용한다.
- 모든 UI 문구는 한국어.
- 파생값(상위 롤업, 지연 임박, 공수 편차)은 절대 저장하지 않는다 — 조회 시점 계산만.
- 공수 입력: 최소 `hourUnit`(기본 0.5h), `hourUnit` 단위 검증 (부동소수점은 epsilon 1e-9 비교).
- `PartSettings`는 구조적으로 `WorkCalendar`(workingWeekdays, holidays)와 `RiskSettings`를 만족하므로 그대로 전달 가능.
- 테스트 실행: `npx vitest run` (watch 금지). 빌드 검증: `npm run build`.
- TypeScript strict 모드. `any` 금지.
- 커밋 메시지 끝에 빈 줄 후 `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- 요일 픽스처(검증 완료): 2026-12-07(월)·12-09(수)·12-11(금)·12-13(일), ISO 주차 2026-W50. 2027-01-01(금), 2027-01-29(금), 2027-01-31(일).

## 파일 구조 맵

```
src/
  types.ts                      # 도메인 타입 전체 (Task 2)
  domain/
    dates.ts                    # 영업일 계산 (Task 2)
    progress.ts                 # 진행률·롤업·TaskView·편차 (Task 3)
    risk.ts                     # 이중 지연 판별 (Task 4)
    workload.ts                 # 가동률 (Task 5)
    recurrence.ts               # 주기·템플릿 (Task 6)
  data/
    repository.ts               # AppData·Repository 인터페이스·기본 설정 (Task 7)
    localStorageRepository.ts   # localStorage 구현·migrate·export/import (Task 7)
    seed.ts                     # 데모 시드 데이터 (Task 8)
  store/
    useAppStore.ts              # Zustand 스토어·검증·액션 (Task 8)
  ui/
    format.ts                   # 표시 유틸 (Task 9)
    useWeek.ts                  # 주간 네비 훅 (Task 9)
    ganttUtils.ts               # 주간 바 배치 (Task 9)
    components/Badge.tsx, ProgressBar.tsx, Modal.tsx, WeekBar.tsx, TaskBar.tsx  (Task 9)
    TaskModal.tsx               # TASK 등록·편집 + 완료 다이얼로그 (Task 10)
    screens/MyDashboard.tsx     # 내 일정 (Task 11)
    screens/PartMembersTab.tsx  # 탭 A 파트원별 (Task 12)
    screens/PartTasksTab.tsx    # 탭 B TASK별 (Task 13)
    screens/PartOverview.tsx    # 탭 컨테이너 (Task 13)
    screens/TemplatesScreen.tsx # 템플릿 (Task 14)
    screens/SettingsScreen.tsx  # 설정 (Task 15)
  App.tsx, main.tsx, index.css  # 셸 (Task 1 스캐폴드, Task 9 확장)
```

---

### Task 1: 프로젝트 스캐폴드

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`
- Create: `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/test/setup.ts`
- Test: `src/App.test.tsx`

**Interfaces:**
- Produces: `npm run dev/build/test` 스크립트, Tailwind·Vitest·jsdom 동작 환경. `App` 컴포넌트는 "파트 일정·리소스 관리" 제목을 렌더링(이 텍스트는 Task 9 이후에도 header에 유지되어 스모크 테스트가 계속 통과해야 함).

- [ ] **Step 1: npm 초기화 및 의존성 설치**

```bash
cd /Users/kiyoungkim/Documents/AIS/part-task-manager
npm init -y
npm i react react-dom zustand date-fns
npm i -D vite @vitejs/plugin-react typescript @types/react @types/react-dom vitest jsdom @testing-library/react @testing-library/jest-dom tailwindcss @tailwindcss/vite
```

- [ ] **Step 2: package.json 정리**

생성된 `package.json`에서 `"type": "module"` 추가, scripts를 아래로 교체 (dependencies/devDependencies는 설치된 그대로 둠):

```json
{
  "name": "part-task-manager",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "test": "vitest run",
    "preview": "vite preview"
  }
}
```

- [ ] **Step 3: 설정 파일 작성**

`.gitignore`:
```
node_modules
dist
```

`vite.config.ts`:
```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
  },
})
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

`index.html`:
```html
<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>파트 일정·리소스 관리</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 4: 소스 뼈대 작성**

`src/index.css`:
```css
@import "tailwindcss";
```

`src/main.tsx`:
```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

`src/App.tsx` (Task 9에서 전면 교체되는 임시 버전):
```tsx
export default function App() {
  return <h1 className="p-4 text-xl font-bold">파트 일정·리소스 관리</h1>
}
```

`src/test/setup.ts`:
```ts
import '@testing-library/jest-dom/vitest'
```

- [ ] **Step 5: 스모크 테스트 작성**

`src/App.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('앱 제목을 렌더링한다', () => {
    render(<App />)
    expect(screen.getByText('파트 일정·리소스 관리')).toBeInTheDocument()
  })
})
```

- [ ] **Step 6: 테스트·빌드 통과 확인**

Run: `npx vitest run` → Expected: 1 passed
Run: `npm run build` → Expected: 에러 없이 dist 생성

- [ ] **Step 7: 커밋**

```bash
git add -A
git commit -m "chore: Vite + React + TS + Tailwind + Vitest 스캐폴드

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: 도메인 타입 + 영업일 계산 (`types.ts`, `domain/dates.ts`)

**Files:**
- Create: `src/types.ts`, `src/domain/dates.ts`
- Test: `src/domain/dates.test.ts`

**Interfaces:**
- Produces (`src/types.ts`): `ID`, `CycleType`, `CYCLE_TYPES`, `TaskStatus`, `Part`, `Member`, `ChecklistItem`, `Task`, `TemplateChecklistItem`, `TemplateChild`, `TaskTemplate`, `CapacityLabel`, `CapacityOverride`, `PartSettings` — 스펙 §3과 동일.
- Produces (`src/domain/dates.ts`): `WorkCalendar { workingWeekdays: number[]; holidays: string[] }`, `toDate(iso): Date`, `toISO(d): string`, `isWorkingDay(iso, cal): boolean`, `datesInRange(start, end): string[]`(양끝 포함, start>end면 `[]`), `workingDaysInRange(start, end, cal): string[]`, `countWorkingDays(start, end, cal): number`, `minISO(a,b)`, `maxISO(a,b)`, `weekDatesOf(iso): string[]`(그 날짜가 속한 월~일 7일).

- [ ] **Step 1: 타입 파일 작성** (타입만이라 테스트 없음)

`src/types.ts`:
```ts
export type ID = string

export const CYCLE_TYPES = [
  'SINGLE', 'DAILY', 'WEEKLY', 'MONTHLY',
  'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'ONGOING',
] as const
export type CycleType = (typeof CYCLE_TYPES)[number]

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE'

export interface Part {
  id: ID
  name: string
  createdAt: string
}

export interface Member {
  id: ID
  partId: ID
  name: string
  role: 'LEADER' | 'MEMBER'
}

export interface ChecklistItem {
  id: ID
  text: string
  done: boolean
}

export interface Task {
  id: ID
  partId: ID
  parentTaskId?: ID // 있으면 하위 TASK (최대 2단계)
  templateId?: ID
  cycleType: CycleType // 하위 TASK는 상위 값을 상속해 저장
  title: string
  description?: string
  prerequisites?: string
  assigneeId?: ID
  startDate: string // 'yyyy-MM-dd'
  endDate: string
  status: TaskStatus
  estimatedHours: number
  actualHours?: number
  progress: number // 0~100 수동값. 체크리스트/롤업이 있으면 파생값이 우선
  checklist: ChecklistItem[]
  createdAt: string
  updatedAt: string
}

export interface TemplateChecklistItem {
  text: string
}

export interface TemplateChild {
  title: string
  description?: string
  prerequisites?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  defaultAssigneeId?: ID
}

export interface TaskTemplate {
  id: ID
  partId: ID
  cycleType: Exclude<CycleType, 'SINGLE'>
  title: string
  description?: string
  prerequisites?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  children: TemplateChild[]
  defaultAssigneeId?: ID
  lastGeneratedPeriodKey?: string
  updatedAt: string
}

export type CapacityLabel = '연차' | '반차' | '기타'

export interface CapacityOverride {
  id: ID
  partId: ID
  memberId: ID
  date: string
  availableHours: number
  label: CapacityLabel
}

export interface PartSettings {
  partId: ID
  standardDailyHours: number // 기본 8
  overloadThresholdHours: number // 기본 8 (초과 시 🔴)
  idleThresholdHours: number // 기본 5 (미만 시 🟡)
  workingWeekdays: number[] // 0=일 ~ 6=토, 기본 [1,2,3,4,5]
  holidays: string[]
  hourUnit: number // 기본 0.5
  varianceThresholdRatio: number // 기본 0.3
  dueSoonDays: number // 기본 1
  progressLagEnabled: boolean // 기본 true
  enabledCycleTypes: CycleType[]
  cycleGenerationMode: 'MANUAL'
}
```

- [ ] **Step 2: dates 실패 테스트 작성**

`src/domain/dates.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import {
  countWorkingDays, datesInRange, isWorkingDay, maxISO, minISO,
  weekDatesOf, workingDaysInRange, type WorkCalendar,
} from './dates'

const CAL: WorkCalendar = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] }

describe('dates', () => {
  it('주말과 공휴일은 영업일이 아니다', () => {
    expect(isWorkingDay('2026-12-07', CAL)).toBe(true) // 월
    expect(isWorkingDay('2026-12-13', CAL)).toBe(false) // 일
    expect(isWorkingDay('2026-12-25', { ...CAL, holidays: ['2026-12-25'] })).toBe(false) // 금, 공휴일
  })

  it('datesInRange는 양끝 포함, 역순이면 빈 배열', () => {
    expect(datesInRange('2026-12-07', '2026-12-09')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
    expect(datesInRange('2026-12-09', '2026-12-07')).toEqual([])
  })

  it('workingDaysInRange / countWorkingDays는 주말을 제외한다', () => {
    // 12-07(월)~12-13(일): 영업일 5일
    expect(workingDaysInRange('2026-12-07', '2026-12-13', CAL)).toHaveLength(5)
    expect(countWorkingDays('2026-12-07', '2026-12-13', CAL)).toBe(5)
    // 공휴일 하루 제외
    expect(countWorkingDays('2026-12-07', '2026-12-13', { ...CAL, holidays: ['2026-12-09'] })).toBe(4)
  })

  it('minISO/maxISO는 문자열 비교', () => {
    expect(minISO('2026-12-07', '2026-12-09')).toBe('2026-12-07')
    expect(maxISO('2026-12-07', '2026-12-09')).toBe('2026-12-09')
  })

  it('weekDatesOf는 월요일 시작 7일을 돌려준다', () => {
    const week = weekDatesOf('2026-12-09') // 수요일
    expect(week[0]).toBe('2026-12-07') // 월
    expect(week[4]).toBe('2026-12-11') // 금
    expect(week).toHaveLength(7)
  })
})
```

- [ ] **Step 3: 실패 확인**

Run: `npx vitest run src/domain/dates.test.ts`
Expected: FAIL — `./dates` 모듈 없음

- [ ] **Step 4: 구현**

`src/domain/dates.ts`:
```ts
import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'

export interface WorkCalendar {
  workingWeekdays: number[]
  holidays: string[]
}

export const toDate = (iso: string): Date => parseISO(iso)
export const toISO = (d: Date): string => format(d, 'yyyy-MM-dd')

export function isWorkingDay(iso: string, cal: WorkCalendar): boolean {
  return cal.workingWeekdays.includes(toDate(iso).getDay()) && !cal.holidays.includes(iso)
}

export function datesInRange(startISO: string, endISO: string): string[] {
  const days = differenceInCalendarDays(toDate(endISO), toDate(startISO))
  if (days < 0) return []
  return Array.from({ length: days + 1 }, (_, i) => toISO(addDays(toDate(startISO), i)))
}

export function workingDaysInRange(startISO: string, endISO: string, cal: WorkCalendar): string[] {
  return datesInRange(startISO, endISO).filter((d) => isWorkingDay(d, cal))
}

export function countWorkingDays(startISO: string, endISO: string, cal: WorkCalendar): number {
  return workingDaysInRange(startISO, endISO, cal).length
}

export const minISO = (a: string, b: string): string => (a <= b ? a : b)
export const maxISO = (a: string, b: string): string => (a >= b ? a : b)

export function weekDatesOf(iso: string): string[] {
  const d = toDate(iso)
  const monday = addDays(d, -((d.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => toISO(addDays(monday, i)))
}
```

- [ ] **Step 5: 통과 확인**

Run: `npx vitest run` → Expected: 전부 PASS

- [ ] **Step 6: 커밋**

```bash
git add src/types.ts src/domain/dates.ts src/domain/dates.test.ts
git commit -m "feat: 도메인 타입과 영업일 계산 유틸 추가

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: 진행률·롤업·편차 (`domain/progress.ts`)

**Files:**
- Create: `src/domain/progress.ts`
- Test: `src/domain/progress.test.ts`

**Interfaces:**
- Consumes: `Task`, `TaskStatus`, `ChecklistItem` (types.ts), `minISO`/`maxISO` (dates.ts)
- Produces:
  - `interface TaskView { task: Task; isParent: boolean; startDate: string; endDate: string; estimatedHours: number; progress: number; status: TaskStatus; children: TaskView[] }`
  - `checklistProgress(checklist: ChecklistItem[]): number | null` — 빈 배열이면 null
  - `leafProgress(task: Task): number` — 체크리스트 우선, 없으면 task.progress
  - `weightedProgress(items: { estimatedHours: number; progress: number }[]): number`
  - `derivedParentStatus(children: { status: TaskStatus }[]): TaskStatus`
  - `buildTaskViews(tasks: Task[]): TaskView[]` — 최상위만 반환, 하위는 children에 중첩
  - `flattenViews(views: TaskView[]): TaskView[]`
  - `hasEffortVariance(task: Pick<Task,'status'|'estimatedHours'|'actualHours'>, ratio: number): boolean`

- [ ] **Step 1: 실패 테스트 작성**

`src/domain/progress.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import {
  buildTaskViews, checklistProgress, derivedParentStatus, flattenViews,
  hasEffortVariance, leafProgress, weightedProgress,
} from './progress'

function mkTask(partial: Partial<Task>): Task {
  return {
    id: 't', partId: 'p', cycleType: 'SINGLE', title: '작업',
    startDate: '2026-12-07', endDate: '2026-12-11',
    status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    createdAt: '', updatedAt: '',
    ...partial,
  }
}

describe('progress', () => {
  it('체크리스트 진행률: 3개 중 1개 체크 → 33%', () => {
    expect(checklistProgress([
      { id: 'a', text: '1', done: true },
      { id: 'b', text: '2', done: false },
      { id: 'c', text: '3', done: false },
    ])).toBe(33)
    expect(checklistProgress([])).toBeNull()
  })

  it('leafProgress: 체크리스트 우선, 없으면 수동값', () => {
    expect(leafProgress(mkTask({ progress: 70 }))).toBe(70)
    expect(leafProgress(mkTask({ progress: 70, checklist: [{ id: 'a', text: '1', done: true }, { id: 'b', text: '2', done: false }] }))).toBe(50)
  })

  it('가중 진행률: 2h·100% + 6h·0% → 25% (스펙 §4.1 예시)', () => {
    expect(weightedProgress([
      { estimatedHours: 2, progress: 100 },
      { estimatedHours: 6, progress: 0 },
    ])).toBe(25)
    expect(weightedProgress([])).toBe(0)
  })

  it('상위 상태 파생: 전부 DONE→DONE, 전부 TODO→TODO, 그 외 IN_PROGRESS', () => {
    expect(derivedParentStatus([{ status: 'DONE' }, { status: 'DONE' }])).toBe('DONE')
    expect(derivedParentStatus([{ status: 'TODO' }, { status: 'TODO' }])).toBe('TODO')
    expect(derivedParentStatus([{ status: 'TODO' }, { status: 'DONE' }])).toBe('IN_PROGRESS')
  })

  it('buildTaskViews: 롤업 (기간=하위 min/max, 공수=합, 진행률=가중, 상태=파생)', () => {
    const parent = mkTask({ id: 'P', estimatedHours: 999, progress: 999 as number, startDate: '2026-12-01', endDate: '2026-12-02' })
    const a = mkTask({ id: 'A', parentTaskId: 'P', estimatedHours: 2, progress: 100, status: 'DONE', startDate: '2026-12-07', endDate: '2026-12-08' })
    const b = mkTask({ id: 'B', parentTaskId: 'P', estimatedHours: 6, progress: 0, startDate: '2026-12-09', endDate: '2026-12-10' })
    const views = buildTaskViews([parent, a, b])
    expect(views).toHaveLength(1)
    const v = views[0]
    expect(v.isParent).toBe(true)
    expect(v.startDate).toBe('2026-12-07')
    expect(v.endDate).toBe('2026-12-10')
    expect(v.estimatedHours).toBe(8)
    expect(v.progress).toBe(25)
    expect(v.status).toBe('IN_PROGRESS')
    expect(v.children).toHaveLength(2)
    expect(flattenViews(views)).toHaveLength(3)
  })

  it('하위 없는 TASK는 단일 뷰', () => {
    const views = buildTaskViews([mkTask({ id: 'S', progress: 40 })])
    expect(views[0].isParent).toBe(false)
    expect(views[0].progress).toBe(40)
  })

  it('공수 편차: DONE이고 actual > est×1.3일 때만 true', () => {
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 1, actualHours: 3 }, 0.3)).toBe(true)
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 4, actualHours: 5 }, 0.3)).toBe(false)
    expect(hasEffortVariance({ status: 'IN_PROGRESS', estimatedHours: 1, actualHours: 3 }, 0.3)).toBe(false)
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 1 }, 0.3)).toBe(false)
  })
})
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/domain/progress.test.ts` → Expected: FAIL (모듈 없음)

- [ ] **Step 3: 구현**

`src/domain/progress.ts`:
```ts
import type { ChecklistItem, Task, TaskStatus } from '../types'
import { maxISO, minISO } from './dates'

export interface TaskView {
  task: Task
  isParent: boolean
  startDate: string
  endDate: string
  estimatedHours: number
  progress: number
  status: TaskStatus
  children: TaskView[]
}

export function checklistProgress(checklist: ChecklistItem[]): number | null {
  if (checklist.length === 0) return null
  return Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100)
}

export function leafProgress(task: Task): number {
  return checklistProgress(task.checklist) ?? task.progress
}

export function weightedProgress(items: { estimatedHours: number; progress: number }[]): number {
  const total = items.reduce((s, i) => s + i.estimatedHours, 0)
  if (total === 0) return 0
  return Math.round(items.reduce((s, i) => s + i.estimatedHours * i.progress, 0) / total)
}

export function derivedParentStatus(children: { status: TaskStatus }[]): TaskStatus {
  if (children.every((c) => c.status === 'DONE')) return 'DONE'
  if (children.every((c) => c.status === 'TODO')) return 'TODO'
  return 'IN_PROGRESS'
}

function toLeafView(t: Task): TaskView {
  return {
    task: t, isParent: false,
    startDate: t.startDate, endDate: t.endDate,
    estimatedHours: t.estimatedHours,
    progress: leafProgress(t),
    status: t.status,
    children: [],
  }
}

export function buildTaskViews(tasks: Task[]): TaskView[] {
  const childrenByParent = new Map<string, Task[]>()
  for (const t of tasks) {
    if (!t.parentTaskId) continue
    const arr = childrenByParent.get(t.parentTaskId) ?? []
    arr.push(t)
    childrenByParent.set(t.parentTaskId, arr)
  }
  return tasks
    .filter((t) => !t.parentTaskId)
    .map((t) => {
      const kids = (childrenByParent.get(t.id) ?? []).map(toLeafView)
      if (kids.length === 0) return toLeafView(t)
      return {
        task: t, isParent: true,
        startDate: kids.map((k) => k.startDate).reduce(minISO),
        endDate: kids.map((k) => k.endDate).reduce(maxISO),
        estimatedHours: kids.reduce((s, k) => s + k.estimatedHours, 0),
        progress: weightedProgress(kids),
        status: derivedParentStatus(kids),
        children: kids,
      }
    })
}

export function flattenViews(views: TaskView[]): TaskView[] {
  return views.flatMap((v) => [v, ...v.children])
}

export function hasEffortVariance(
  task: Pick<Task, 'status' | 'estimatedHours' | 'actualHours'>,
  ratio: number,
): boolean {
  return (
    task.status === 'DONE' &&
    task.actualHours !== undefined &&
    task.actualHours > task.estimatedHours * (1 + ratio)
  )
}
```

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS

- [ ] **Step 5: 커밋**

```bash
git add src/domain/progress.ts src/domain/progress.test.ts
git commit -m "feat: 공수 가중 진행률·롤업·편차 계산 모듈

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: 이중 지연 판별 (`domain/risk.ts`)

**Files:**
- Create: `src/domain/risk.ts`
- Test: `src/domain/risk.test.ts`

**Interfaces:**
- Consumes: `countWorkingDays`, `minISO`, `toDate`, `WorkCalendar` (dates.ts), `TaskStatus` (types.ts)
- Produces:
  - `type RiskReason = 'DUE_SOON' | 'PROGRESS_LAG'`
  - `interface RiskInput { startDate: string; endDate: string; progress: number; status: TaskStatus }` — `TaskView`가 구조적으로 만족
  - `interface RiskSettings extends WorkCalendar { dueSoonDays: number; progressLagEnabled: boolean }` — `PartSettings`가 구조적으로 만족
  - `assessRisk(input: RiskInput, todayISO: string, settings: RiskSettings): RiskReason[]`
  - `isAtRisk(input, todayISO, settings): boolean`

- [ ] **Step 1: 실패 테스트 작성**

`src/domain/risk.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { assessRisk, isAtRisk, type RiskSettings } from './risk'

const S: RiskSettings = {
  workingWeekdays: [1, 2, 3, 4, 5], holidays: [],
  dueSoonDays: 1, progressLagEnabled: true,
}

describe('risk', () => {
  it('DONE은 어떤 조건에서도 지연이 아니다', () => {
    expect(assessRisk(
      { startDate: '2026-12-07', endDate: '2026-12-08', progress: 0, status: 'DONE' },
      '2026-12-09', S,
    )).toEqual([])
  })

  it('마감 임박: D-1 전일·당일·초과 모두 DUE_SOON', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-10', progress: 90, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-08', S)).toEqual([]) // D-2
    expect(assessRisk(t, '2026-12-09', S)).toContain('DUE_SOON') // D-1
    expect(assessRisk(t, '2026-12-10', S)).toContain('DUE_SOON') // 당일
    expect(assessRisk(t, '2026-12-11', S)).toContain('DUE_SOON') // 마감 초과
  })

  it('진척 부진: 10영업일 중 3일 경과(30%) > 진행률 20% → PROGRESS_LAG', () => {
    // 12-07(월)~12-18(금): 영업일 10일. 오늘 12-09(수): 경과 3일 = 30%
    const t = { startDate: '2026-12-07', endDate: '2026-12-18', progress: 20, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-09', S)).toEqual(['PROGRESS_LAG'])
    // 진행률 30% 이상이면 경과율(30%)을 넘지 않으므로 해당 없음
    expect(assessRisk({ ...t, progress: 30 }, '2026-12-09', S)).toEqual([])
  })

  it('시작일 전에는 진척 부진이 발동하지 않는다', () => {
    const t = { startDate: '2026-12-10', endDate: '2026-12-18', progress: 0, status: 'TODO' as const }
    expect(assessRisk(t, '2026-12-08', S)).toEqual([])
  })

  it('progressLagEnabled=false면 진척 부진을 끈다', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-18', progress: 0, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-09', { ...S, progressLagEnabled: false })).toEqual([])
  })

  it('isAtRisk는 사유가 하나라도 있으면 true', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-10', progress: 0, status: 'TODO' as const }
    expect(isAtRisk(t, '2026-12-09', S)).toBe(true)
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/domain/risk.test.ts` → FAIL (모듈 없음)

- [ ] **Step 3: 구현**

`src/domain/risk.ts`:
```ts
import { differenceInCalendarDays } from 'date-fns'
import type { TaskStatus } from '../types'
import { countWorkingDays, minISO, toDate, type WorkCalendar } from './dates'

export type RiskReason = 'DUE_SOON' | 'PROGRESS_LAG'

export interface RiskInput {
  startDate: string
  endDate: string
  progress: number
  status: TaskStatus
}

export interface RiskSettings extends WorkCalendar {
  dueSoonDays: number
  progressLagEnabled: boolean
}

export function assessRisk(input: RiskInput, todayISO: string, settings: RiskSettings): RiskReason[] {
  if (input.status === 'DONE') return []
  const reasons: RiskReason[] = []
  if (differenceInCalendarDays(toDate(input.endDate), toDate(todayISO)) <= settings.dueSoonDays) {
    reasons.push('DUE_SOON')
  }
  if (settings.progressLagEnabled && todayISO >= input.startDate) {
    const total = countWorkingDays(input.startDate, input.endDate, settings)
    if (total > 0) {
      const elapsed = countWorkingDays(input.startDate, minISO(todayISO, input.endDate), settings)
      if ((elapsed / total) * 100 > input.progress) reasons.push('PROGRESS_LAG')
    }
  }
  return reasons
}

export function isAtRisk(input: RiskInput, todayISO: string, settings: RiskSettings): boolean {
  return assessRisk(input, todayISO, settings).length > 0
}
```

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS

- [ ] **Step 5: 커밋**

```bash
git add src/domain/risk.ts src/domain/risk.test.ts
git commit -m "feat: 마감 임박 + 진척 부진 이중 지연 판별 모듈

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: 가동률 (`domain/workload.ts`)

**Files:**
- Create: `src/domain/workload.ts`
- Test: `src/domain/workload.test.ts`

**Interfaces:**
- Consumes: `TaskView`, `flattenViews` (progress.ts), `workingDaysInRange`, `isWorkingDay`, `WorkCalendar` (dates.ts), `CapacityOverride`, `PartSettings` (types.ts)
- Produces:
  - `type LoadStatus = 'OVERLOAD' | 'OK' | 'IDLE'`
  - `interface DayLoad { date: string; hours: number; availableHours: number; status: LoadStatus; capacityLabel?: string }`
  - `dailyHoursForTask(view: Pick<TaskView,'startDate'|'endDate'|'estimatedHours'>, cal: WorkCalendar): { dates: string[]; hoursPerDay: number }` — 영업일 0일이면 시작일 하루에 전량
  - `judgeLoad(hours: number, availableHours: number, s: Pick<PartSettings,'standardDailyHours'|'overloadThresholdHours'|'idleThresholdHours'>): LoadStatus` — 비율 환산 판정
  - `interface AssignedLoadInput { memberId: string; views: TaskView[]; dates: string[]; overrides: CapacityOverride[]; settings: PartSettings; todayISO: string }`
  - `memberDayLoads(input: AssignedLoadInput): DayLoad[]`
  - `weeklySummary(loads: DayLoad[], cal: WorkCalendar): { totalHours: number; status: LoadStatus }`

- [ ] **Step 1: 실패 테스트 작성**

`src/domain/workload.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import type { CapacityOverride, PartSettings, Task } from '../types'
import { buildTaskViews } from './progress'
import { dailyHoursForTask, judgeLoad, memberDayLoads, weeklySummary } from './workload'

const SETTINGS: PartSettings = {
  partId: 'p', standardDailyHours: 8, overloadThresholdHours: 8, idleThresholdHours: 5,
  workingWeekdays: [1, 2, 3, 4, 5], holidays: [], hourUnit: 0.5,
  varianceThresholdRatio: 0.3, dueSoonDays: 1, progressLagEnabled: true,
  enabledCycleTypes: ['SINGLE', 'WEEKLY'], cycleGenerationMode: 'MANUAL',
}
const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']

function mkTask(partial: Partial<Task>): Task {
  return {
    id: Math.random().toString(36).slice(2), partId: 'p', cycleType: 'SINGLE', title: '작업',
    assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-11',
    status: 'IN_PROGRESS', estimatedHours: 10, progress: 0, checklist: [],
    createdAt: '', updatedAt: '',
    ...partial,
  }
}

describe('workload', () => {
  it('균등 배분: 10h ÷ 5영업일 = 일 2h', () => {
    const { dates, hoursPerDay } = dailyHoursForTask(
      { startDate: '2026-12-07', endDate: '2026-12-11', estimatedHours: 10 }, SETTINGS)
    expect(dates).toEqual(WEEK)
    expect(hoursPerDay).toBe(2)
  })

  it('영업일 0일이면 시작일에 전량 배분', () => {
    // 12-12(토)~12-13(일)
    const { dates, hoursPerDay } = dailyHoursForTask(
      { startDate: '2026-12-12', endDate: '2026-12-13', estimatedHours: 3 }, SETTINGS)
    expect(dates).toEqual(['2026-12-12'])
    expect(hoursPerDay).toBe(3)
  })

  it('판정: 8h 기준 초과 🔴 / 5~8h 🟢 / 5h 미만 🟡', () => {
    expect(judgeLoad(9.5, 8, SETTINGS)).toBe('OVERLOAD')
    expect(judgeLoad(8, 8, SETTINGS)).toBe('OK')
    expect(judgeLoad(5, 8, SETTINGS)).toBe('OK')
    expect(judgeLoad(4.9, 8, SETTINGS)).toBe('IDLE')
  })

  it('반차(4h) 날은 비율로 판정: 5h 배정이면 과부하', () => {
    // 과부하 경계 = 4h × (8/8) = 4h → 5h는 OVERLOAD
    expect(judgeLoad(5, 4, SETTINGS)).toBe('OVERLOAD')
    // 여유 경계 = 4h × (5/8) = 2.5h → 2h는 IDLE
    expect(judgeLoad(2, 4, SETTINGS)).toBe('IDLE')
  })

  it('memberDayLoads: 담당 TASK 합산 + 반차 반영', () => {
    const views = buildTaskViews([
      mkTask({ estimatedHours: 10 }), // 일 2h
      mkTask({ estimatedHours: 20 }), // 일 4h → 합 6h
    ])
    const overrides: CapacityOverride[] = [
      { id: 'c1', partId: 'p', memberId: 'm1', date: '2026-12-09', availableHours: 4, label: '반차' },
    ]
    const loads = memberDayLoads({
      memberId: 'm1', views, dates: WEEK, overrides, settings: SETTINGS, todayISO: '2026-12-07',
    })
    expect(loads[0]).toMatchObject({ date: '2026-12-07', hours: 6, availableHours: 8, status: 'OK' })
    // 수요일: 6h 부하, 가용 4h → 과부하, 라벨 표시
    expect(loads[2]).toMatchObject({ date: '2026-12-09', hours: 6, availableHours: 4, status: 'OVERLOAD', capacityLabel: '반차' })
  })

  it('DONE TASK는 내일 이후 부하에서 제외', () => {
    const views = buildTaskViews([mkTask({ estimatedHours: 10, status: 'DONE' })])
    const loads = memberDayLoads({
      memberId: 'm1', views, dates: WEEK, overrides: [], settings: SETTINGS, todayISO: '2026-12-09',
    })
    expect(loads[2].hours).toBe(2) // 오늘(12-09)까지는 유지
    expect(loads[3].hours).toBe(0) // 내일(12-10)부터 제외
  })

  it('상위 TASK 자체는 집계하지 않고 하위(leaf)만 합산한다', () => {
    const parent = mkTask({ id: 'P', estimatedHours: 999 })
    const child = mkTask({ id: 'C', parentTaskId: 'P', estimatedHours: 10 })
    const loads = memberDayLoads({
      memberId: 'm1', views: buildTaskViews([parent, child]), dates: WEEK,
      overrides: [], settings: SETTINGS, todayISO: '2026-12-07',
    })
    expect(loads[0].hours).toBe(2) // 10h ÷ 5일, 상위 999h는 무시
  })

  it('weeklySummary: 합계와 대표 상태 (과부하 하루라도 있으면 🔴)', () => {
    const loads = [
      { date: '2026-12-07', hours: 9, availableHours: 8, status: 'OVERLOAD' as const },
      { date: '2026-12-08', hours: 2, availableHours: 8, status: 'IDLE' as const },
      { date: '2026-12-13', hours: 0, availableHours: 8, status: 'IDLE' as const }, // 일요일 → 제외
    ]
    const sum = weeklySummary(loads, SETTINGS)
    expect(sum.totalHours).toBe(11)
    expect(sum.status).toBe('OVERLOAD')
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/domain/workload.test.ts` → FAIL

- [ ] **Step 3: 구현**

`src/domain/workload.ts`:
```ts
import type { CapacityOverride, PartSettings } from '../types'
import { isWorkingDay, workingDaysInRange, type WorkCalendar } from './dates'
import { flattenViews, type TaskView } from './progress'

export type LoadStatus = 'OVERLOAD' | 'OK' | 'IDLE'

export interface DayLoad {
  date: string
  hours: number
  availableHours: number
  status: LoadStatus
  capacityLabel?: string
}

export function dailyHoursForTask(
  view: Pick<TaskView, 'startDate' | 'endDate' | 'estimatedHours'>,
  cal: WorkCalendar,
): { dates: string[]; hoursPerDay: number } {
  const dates = workingDaysInRange(view.startDate, view.endDate, cal)
  if (dates.length === 0) return { dates: [view.startDate], hoursPerDay: view.estimatedHours }
  return { dates, hoursPerDay: view.estimatedHours / dates.length }
}

export function judgeLoad(
  hours: number,
  availableHours: number,
  s: Pick<PartSettings, 'standardDailyHours' | 'overloadThresholdHours' | 'idleThresholdHours'>,
): LoadStatus {
  const overload = availableHours * (s.overloadThresholdHours / s.standardDailyHours)
  const idle = availableHours * (s.idleThresholdHours / s.standardDailyHours)
  if (hours > overload) return 'OVERLOAD'
  if (hours < idle) return 'IDLE'
  return 'OK'
}

export interface AssignedLoadInput {
  memberId: string
  views: TaskView[]
  dates: string[]
  overrides: CapacityOverride[]
  settings: PartSettings
  todayISO: string
}

export function memberDayLoads(input: AssignedLoadInput): DayLoad[] {
  const perDate = new Map<string, number>()
  const leaves = flattenViews(input.views).filter(
    (v) => !v.isParent && v.task.assigneeId === input.memberId,
  )
  for (const v of leaves) {
    const { dates, hoursPerDay } = dailyHoursForTask(v, input.settings)
    for (const d of dates) {
      if (v.status === 'DONE' && d > input.todayISO) continue
      perDate.set(d, (perDate.get(d) ?? 0) + hoursPerDay)
    }
  }
  return input.dates.map((date) => {
    const ov = input.overrides.find((o) => o.memberId === input.memberId && o.date === date)
    const availableHours = ov ? ov.availableHours : input.settings.standardDailyHours
    const hours = Math.round((perDate.get(date) ?? 0) * 10) / 10
    return {
      date, hours, availableHours,
      status: judgeLoad(hours, availableHours, input.settings),
      capacityLabel: ov?.label,
    }
  })
}

export function weeklySummary(
  loads: DayLoad[],
  cal: WorkCalendar,
): { totalHours: number; status: LoadStatus } {
  const workdays = loads.filter((l) => isWorkingDay(l.date, cal))
  const totalHours = Math.round(workdays.reduce((s, l) => s + l.hours, 0) * 10) / 10
  const status: LoadStatus = workdays.some((l) => l.status === 'OVERLOAD')
    ? 'OVERLOAD'
    : workdays.length > 0 && workdays.every((l) => l.status === 'IDLE')
      ? 'IDLE'
      : 'OK'
  return { totalHours, status }
}
```

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS

- [ ] **Step 5: 커밋**

```bash
git add src/domain/workload.ts src/domain/workload.test.ts
git commit -m "feat: 일별 공수 배분과 가동률 판정 모듈

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: 주기·템플릿 (`domain/recurrence.ts`)

**Files:**
- Create: `src/domain/recurrence.ts`
- Test: `src/domain/recurrence.test.ts`

**Interfaces:**
- Consumes: `CycleType`, `Task`, `TaskTemplate` (types.ts), `isWorkingDay`, `toDate`, `toISO`, `workingDaysInRange`, `WorkCalendar` (dates.ts)
- Produces:
  - `interface Period { start: string; end: string; periodKey: string }`
  - `nextPeriod(cycle: CycleType, fromISO: string, cal: WorkCalendar): Period | null` — SINGLE/ONGOING은 null. start/end는 해당 기간의 첫/마지막 영업일
  - `interface GeneratedTasks { parent: Task; children: Task[] }`
  - `instantiateTemplate(tpl: TaskTemplate, period: Period, idGen: () => string, nowISO: string): GeneratedTasks`
  - `refineTemplate(tpl: TaskTemplate, parent: Task, children: Task[], nowISO: string): TaskTemplate`
- periodKey 형식: DAILY=`'2026-12-14'`, WEEKLY=`'2026-W50'`(ISO 주차, date-fns 토큰 `RRRR-'W'II`), MONTHLY=`'2027-01'`, QUARTERLY=`'2027-Q1'`, SEMI_ANNUAL=`'2027-H1'`, ANNUAL=`'2027'`

- [ ] **Step 1: 실패 테스트 작성**

`src/domain/recurrence.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import type { Task, TaskTemplate } from '../types'
import type { WorkCalendar } from './dates'
import { instantiateTemplate, nextPeriod, refineTemplate } from './recurrence'

const CAL: WorkCalendar = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] }

const TPL: TaskTemplate = {
  id: 'tpl1', partId: 'p', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
  prerequisites: 'DW 접근 권한', estimatedHours: 4,
  checklist: [{ text: '추출 쿼리 실행' }, { text: '결과 검증' }],
  children: [], defaultAssigneeId: 'm1', updatedAt: '',
}

describe('nextPeriod', () => {
  it('SINGLE/ONGOING은 null', () => {
    expect(nextPeriod('SINGLE', '2026-12-04', CAL)).toBeNull()
    expect(nextPeriod('ONGOING', '2026-12-04', CAL)).toBeNull()
  })

  it('DAILY: 금요일 기준 다음 영업일은 월요일', () => {
    expect(nextPeriod('DAILY', '2026-12-11', CAL)).toEqual(
      { start: '2026-12-14', end: '2026-12-14', periodKey: '2026-12-14' })
  })

  it('WEEKLY: 2026-12-04(금, W49) 기준 → 다음 주 월~금, 키 2026-W50', () => {
    expect(nextPeriod('WEEKLY', '2026-12-04', CAL)).toEqual(
      { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' })
  })

  it('MONTHLY: 2026-12-10 기준 → 2027-01 첫 영업일 01-01(금)~마지막 영업일 01-29(금)', () => {
    expect(nextPeriod('MONTHLY', '2026-12-10', CAL)).toEqual(
      { start: '2027-01-01', end: '2027-01-29', periodKey: '2027-01' })
  })

  it('QUARTERLY / SEMI_ANNUAL / ANNUAL 키 형식', () => {
    expect(nextPeriod('QUARTERLY', '2026-12-10', CAL)?.periodKey).toBe('2027-Q1')
    expect(nextPeriod('SEMI_ANNUAL', '2026-12-10', CAL)?.periodKey).toBe('2027-H1')
    expect(nextPeriod('SEMI_ANNUAL', '2026-03-10', CAL)?.periodKey).toBe('2026-H2')
    expect(nextPeriod('ANNUAL', '2026-12-10', CAL)?.periodKey).toBe('2027')
  })
})

describe('instantiateTemplate', () => {
  let n = 0
  const idGen = () => `id${++n}`

  it('단일 템플릿 → 체크리스트 미체크 상태의 TODO TASK', () => {
    const { parent, children } = instantiateTemplate(
      TPL, { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' }, idGen, 'now')
    expect(children).toHaveLength(0)
    expect(parent).toMatchObject({
      partId: 'p', templateId: 'tpl1', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
      assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-11',
      status: 'TODO', estimatedHours: 4, progress: 0,
    })
    expect(parent.checklist.map((c) => c.done)).toEqual([false, false])
  })

  it('하위 템플릿 → 상위+하위 생성, 상위 공수는 하위 합', () => {
    const tpl: TaskTemplate = {
      ...TPL, children: [
        { title: '계획서 작성', estimatedHours: 4, checklist: [] },
        { title: '운영 배포', estimatedHours: 6, checklist: [{ text: '모니터링' }], defaultAssigneeId: 'm2' },
      ],
    }
    const { parent, children } = instantiateTemplate(
      tpl, { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' }, idGen, 'now')
    expect(children).toHaveLength(2)
    expect(parent.estimatedHours).toBe(10)
    expect(parent.checklist).toEqual([]) // 하위가 있으면 상위 체크리스트는 비움
    expect(children[0].parentTaskId).toBe(parent.id)
    expect(children[0].assigneeId).toBe('m1') // 하위 기본 담당자 없으면 템플릿 기본값
    expect(children[1].assigneeId).toBe('m2')
    expect(children[1].checklist[0]).toMatchObject({ text: '모니터링', done: false })
  })
})

describe('refineTemplate', () => {
  const mkDone = (partial: Partial<Task>): Task => ({
    id: 't', partId: 'p', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
    startDate: '2026-12-07', endDate: '2026-12-11', status: 'DONE',
    estimatedHours: 4, progress: 100, checklist: [], createdAt: '', updatedAt: '',
    ...partial,
  })

  it('단일: 실제 공수 1h→3h 반영, 체크리스트·필요사항 갱신 (스펙 §4.5)', () => {
    const done = mkDone({
      estimatedHours: 1, actualHours: 3, prerequisites: 'DW 권한 + 신규 테이블 권한',
      checklist: [{ id: 'a', text: '추출 쿼리 실행', done: true }, { id: 'b', text: '신규: 결과 공유', done: true }],
    })
    const refined = refineTemplate(TPL, done, [], 'now2')
    expect(refined.estimatedHours).toBe(3)
    expect(refined.prerequisites).toBe('DW 권한 + 신규 테이블 권한')
    expect(refined.checklist).toEqual([{ text: '추출 쿼리 실행' }, { text: '신규: 결과 공유' }])
    expect(refined.updatedAt).toBe('now2')
  })

  it('하위 있는 템플릿: 제목 매칭으로 하위 실제 공수 반영, 상위 공수는 합계', () => {
    const tpl: TaskTemplate = {
      ...TPL, children: [
        { title: '계획서 작성', estimatedHours: 4, checklist: [] },
        { title: '운영 배포', estimatedHours: 6, checklist: [] },
      ],
    }
    const parent = mkDone({ id: 'P' })
    const kids = [
      mkDone({ id: 'A', parentTaskId: 'P', title: '계획서 작성', estimatedHours: 4, actualHours: 5 }),
      mkDone({ id: 'B', parentTaskId: 'P', title: '운영 배포', estimatedHours: 6 }), // actual 없음 → 유지
    ]
    const refined = refineTemplate(tpl, parent, kids, 'now2')
    expect(refined.children[0].estimatedHours).toBe(5)
    expect(refined.children[1].estimatedHours).toBe(6)
    expect(refined.estimatedHours).toBe(11)
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/domain/recurrence.test.ts` → FAIL

- [ ] **Step 3: 구현**

`src/domain/recurrence.ts`:
```ts
import {
  addDays, addMonths, addQuarters, addYears, format, getQuarter,
  lastDayOfMonth, startOfMonth, startOfQuarter, startOfYear,
} from 'date-fns'
import type { CycleType, Task, TaskTemplate, TemplateChecklistItem } from '../types'
import { isWorkingDay, toDate, toISO, workingDaysInRange, type WorkCalendar } from './dates'

export interface Period {
  start: string
  end: string
  periodKey: string
}

function spanToPeriod(startISO: string, endISO: string, periodKey: string, cal: WorkCalendar): Period {
  const wd = workingDaysInRange(startISO, endISO, cal)
  return { start: wd[0] ?? startISO, end: wd[wd.length - 1] ?? endISO, periodKey }
}

export function nextPeriod(cycle: CycleType, fromISO: string, cal: WorkCalendar): Period | null {
  const from = toDate(fromISO)
  switch (cycle) {
    case 'SINGLE':
    case 'ONGOING':
      return null
    case 'DAILY': {
      let d = addDays(from, 1)
      while (!isWorkingDay(toISO(d), cal)) d = addDays(d, 1)
      const iso = toISO(d)
      return { start: iso, end: iso, periodKey: iso }
    }
    case 'WEEKLY': {
      const nextMonday = addDays(from, 7 - ((from.getDay() + 6) % 7))
      const nextSunday = addDays(nextMonday, 6)
      return spanToPeriod(toISO(nextMonday), toISO(nextSunday), format(nextMonday, "RRRR-'W'II"), cal)
    }
    case 'MONTHLY': {
      const start = startOfMonth(addMonths(from, 1))
      return spanToPeriod(toISO(start), toISO(lastDayOfMonth(start)), format(start, 'yyyy-MM'), cal)
    }
    case 'QUARTERLY': {
      const start = startOfQuarter(addQuarters(from, 1))
      const end = addDays(startOfQuarter(addQuarters(start, 1)), -1)
      return spanToPeriod(toISO(start), toISO(end), `${format(start, 'yyyy')}-Q${getQuarter(start)}`, cal)
    }
    case 'SEMI_ANNUAL': {
      const y = from.getFullYear()
      const firstHalf = from.getMonth() < 6
      const start = firstHalf ? new Date(y, 6, 1) : new Date(y + 1, 0, 1)
      const end = firstHalf ? new Date(y, 11, 31) : new Date(y + 1, 5, 30)
      const half = start.getMonth() === 6 ? 'H2' : 'H1'
      return spanToPeriod(toISO(start), toISO(end), `${start.getFullYear()}-${half}`, cal)
    }
    case 'ANNUAL': {
      const start = startOfYear(addYears(from, 1))
      return spanToPeriod(toISO(start), toISO(new Date(start.getFullYear(), 11, 31)), format(start, 'yyyy'), cal)
    }
  }
}

export interface GeneratedTasks {
  parent: Task
  children: Task[]
}

export function instantiateTemplate(
  tpl: TaskTemplate,
  period: Period,
  idGen: () => string,
  nowISO: string,
): GeneratedTasks {
  const mkChecklist = (items: TemplateChecklistItem[]) =>
    items.map((c) => ({ id: idGen(), text: c.text, done: false }))
  const hasKids = tpl.children.length > 0
  const parent: Task = {
    id: idGen(), partId: tpl.partId, templateId: tpl.id,
    cycleType: tpl.cycleType, title: tpl.title,
    description: tpl.description, prerequisites: tpl.prerequisites,
    assigneeId: tpl.defaultAssigneeId,
    startDate: period.start, endDate: period.end,
    status: 'TODO',
    estimatedHours: hasKids
      ? tpl.children.reduce((s, c) => s + c.estimatedHours, 0)
      : tpl.estimatedHours,
    progress: 0,
    checklist: hasKids ? [] : mkChecklist(tpl.checklist),
    createdAt: nowISO, updatedAt: nowISO,
  }
  const children: Task[] = tpl.children.map((c) => ({
    id: idGen(), partId: tpl.partId, parentTaskId: parent.id, templateId: tpl.id,
    cycleType: tpl.cycleType, title: c.title,
    description: c.description, prerequisites: c.prerequisites,
    assigneeId: c.defaultAssigneeId ?? tpl.defaultAssigneeId,
    startDate: period.start, endDate: period.end,
    status: 'TODO', estimatedHours: c.estimatedHours, progress: 0,
    checklist: mkChecklist(c.checklist),
    createdAt: nowISO, updatedAt: nowISO,
  }))
  return { parent, children }
}

export function refineTemplate(
  tpl: TaskTemplate,
  parent: Task,
  children: Task[],
  nowISO: string,
): TaskTemplate {
  const refinedChildren = tpl.children.map((c) => {
    const match = children.find((t) => t.title === c.title)
    if (!match) return c
    return {
      ...c,
      estimatedHours: match.actualHours ?? c.estimatedHours,
      prerequisites: match.prerequisites ?? c.prerequisites,
      checklist: match.checklist.map((i) => ({ text: i.text })),
    }
  })
  const hasKids = refinedChildren.length > 0
  return {
    ...tpl,
    children: refinedChildren,
    estimatedHours: hasKids
      ? refinedChildren.reduce((s, c) => s + c.estimatedHours, 0)
      : (parent.actualHours ?? tpl.estimatedHours),
    prerequisites: parent.prerequisites ?? tpl.prerequisites,
    checklist: hasKids ? tpl.checklist : parent.checklist.map((i) => ({ text: i.text })),
    updatedAt: nowISO,
  }
}
```

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS

- [ ] **Step 5: 커밋**

```bash
git add src/domain/recurrence.ts src/domain/recurrence.test.ts
git commit -m "feat: 주기 다음 기간 계산·템플릿 생성·템플릿 학습 모듈

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: 저장소 계층 (`data/repository.ts`, `data/localStorageRepository.ts`)

**Files:**
- Create: `src/data/repository.ts`, `src/data/localStorageRepository.ts`
- Test: `src/data/localStorageRepository.test.ts`

**Interfaces:**
- Consumes: types.ts 전체
- Produces (`repository.ts`):
  - `const SCHEMA_VERSION = 1`
  - `interface AppData { schemaVersion: number; parts: Part[]; members: Member[]; tasks: Task[]; templates: TaskTemplate[]; capacityOverrides: CapacityOverride[]; settings: PartSettings[]; currentPartId?: ID; currentMemberId?: ID }`
  - `defaultSettings(partId: ID): PartSettings` — 스펙 §5.5 기본값 전체
  - `emptyData(): AppData`
  - `class CorruptDataError extends Error`
  - `interface Repository { load(): AppData | null; save(data: AppData): void }` — load가 null이면 "저장된 것 없음"(시드 투입), CorruptDataError를 던지면 "손상"(덮어쓰기 금지)
- Produces (`localStorageRepository.ts`):
  - `const STORAGE_KEY = 'part-task-manager'`
  - `migrate(raw: unknown): AppData` — 버전 검사 + 콜렉션 존재 검사, 이후 버전업 시 단계별 마이그레이션을 쌓는 자리
  - `class LocalStorageRepository implements Repository` — `constructor(storage: Storage, key = STORAGE_KEY)`
  - `exportJson(data: AppData): string`, `importJson(text: string): AppData`

- [ ] **Step 1: 실패 테스트 작성**

`src/data/localStorageRepository.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { CorruptDataError, emptyData, SCHEMA_VERSION } from './repository'
import { exportJson, importJson, LocalStorageRepository } from './localStorageRepository'

function mkStorage(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() { return map.size },
  } as Storage
}

describe('LocalStorageRepository', () => {
  it('비어 있으면 null', () => {
    expect(new LocalStorageRepository(mkStorage()).load()).toBeNull()
  })

  it('save → load round-trip', () => {
    const repo = new LocalStorageRepository(mkStorage())
    const data = { ...emptyData(), parts: [{ id: 'p1', name: '데이터파트', createdAt: 'now' }] }
    repo.save(data)
    expect(repo.load()).toEqual(data)
  })

  it('JSON 파싱 실패 → CorruptDataError (빈 상태로 덮어쓰지 않도록 호출자에 알림)', () => {
    const storage = mkStorage()
    storage.setItem('part-task-manager', '{{{broken')
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('알 수 없는 상위 스키마 버전 → CorruptDataError', () => {
    const storage = mkStorage()
    storage.setItem('part-task-manager', JSON.stringify({ ...emptyData(), schemaVersion: SCHEMA_VERSION + 1 }))
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('export → import round-trip, 깨진 JSON은 CorruptDataError', () => {
    const data = { ...emptyData(), parts: [{ id: 'p1', name: 'A', createdAt: 'now' }] }
    expect(importJson(exportJson(data))).toEqual(data)
    expect(() => importJson('not json')).toThrow(CorruptDataError)
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/data` → FAIL

- [ ] **Step 3: 구현**

`src/data/repository.ts`:
```ts
import type {
  CapacityOverride, ID, Member, Part, PartSettings, Task, TaskTemplate,
} from '../types'
import { CYCLE_TYPES } from '../types'

export const SCHEMA_VERSION = 1

export interface AppData {
  schemaVersion: number
  parts: Part[]
  members: Member[]
  tasks: Task[]
  templates: TaskTemplate[]
  capacityOverrides: CapacityOverride[]
  settings: PartSettings[]
  currentPartId?: ID
  currentMemberId?: ID
}

export function defaultSettings(partId: ID): PartSettings {
  return {
    partId,
    standardDailyHours: 8,
    overloadThresholdHours: 8,
    idleThresholdHours: 5,
    workingWeekdays: [1, 2, 3, 4, 5],
    holidays: [],
    hourUnit: 0.5,
    varianceThresholdRatio: 0.3,
    dueSoonDays: 1,
    progressLagEnabled: true,
    enabledCycleTypes: [...CYCLE_TYPES],
    cycleGenerationMode: 'MANUAL',
  }
}

export function emptyData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    parts: [], members: [], tasks: [], templates: [],
    capacityOverrides: [], settings: [],
  }
}

export class CorruptDataError extends Error {}

export interface Repository {
  load(): AppData | null
  save(data: AppData): void
}
```

`src/data/localStorageRepository.ts`:
```ts
import type { AppData, Repository } from './repository'
import { CorruptDataError, emptyData, SCHEMA_VERSION } from './repository'

export const STORAGE_KEY = 'part-task-manager'

export function migrate(raw: unknown): AppData {
  if (typeof raw !== 'object' || raw === null) throw new CorruptDataError('루트가 객체가 아님')
  const data = raw as Partial<AppData>
  if (typeof data.schemaVersion !== 'number' || data.schemaVersion > SCHEMA_VERSION) {
    throw new CorruptDataError('알 수 없는 스키마 버전')
  }
  // 버전 1이 최초. 이후 버전 추가 시: if (data.schemaVersion < 2) { ...단계 변환... }
  if (!Array.isArray(data.parts) || !Array.isArray(data.tasks)) {
    throw new CorruptDataError('필수 콜렉션 누락')
  }
  return { ...emptyData(), ...data, schemaVersion: SCHEMA_VERSION } as AppData
}

export class LocalStorageRepository implements Repository {
  constructor(
    private storage: Storage,
    private key: string = STORAGE_KEY,
  ) {}

  load(): AppData | null {
    const raw = this.storage.getItem(this.key)
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new CorruptDataError('JSON 파싱 실패')
    }
    return migrate(parsed)
  }

  save(data: AppData): void {
    this.storage.setItem(this.key, JSON.stringify(data))
  }
}

export function exportJson(data: AppData): string {
  return JSON.stringify(data, null, 2)
}

export function importJson(text: string): AppData {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new CorruptDataError('JSON 파싱 실패')
  }
  return migrate(parsed)
}
```

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS

- [ ] **Step 5: 커밋**

```bash
git add src/data
git commit -m "feat: Repository 추상화와 localStorage 구현(버전·손상 처리 포함)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 8: 시드 데이터 + Zustand 스토어 (`data/seed.ts`, `store/useAppStore.ts`)

**Files:**
- Create: `src/data/seed.ts`, `src/store/useAppStore.ts`
- Test: `src/store/useAppStore.test.ts`

**Interfaces:**
- Consumes: 지금까지의 모든 모듈
- Produces (`seed.ts`): `makeSeed(todayISO: string): AppData` — 데모용 2개 파트('데이터파트' 구성원 3명 + TASK/템플릿/반차, 'CRM파트' 구성원 1명·데이터 없음: 파트 분리 확인용)
- Produces (`useAppStore.ts`):
  - `interface TaskInput { title; description?; prerequisites?; cycleType; assigneeId?; startDate; endDate; estimatedHours; progress; checklist: ChecklistItem[]; parentTaskId?: ID }`
  - `validateTaskInput(input: TaskInput, settings: PartSettings, tasks: Task[]): string | null` — 에러 메시지 또는 null
  - `type GenResult = { templateId: ID; title: string; result: 'CREATED' | 'DUPLICATE' | 'SKIPPED' }`
  - `partData(data: AppData)` — 현재 파트의 `{ part, members, tasks, templates, overrides, settings }` 선택자
  - `createAppStore(repo: Repository, todayForSeed?: string)` — 테스트용 팩토리
  - `useAppStore` — `new LocalStorageRepository(window.localStorage)` 기본 인스턴스
  - 스토어 액션(아래 구현 코드가 정의의 전부): `resetData`, `addPart`, `renamePart`, `switchPart`, `switchMember`, `addMember`, `removeMember`, `updateSettings`, `createTask`, `updateTask`, `deleteTask`, `toggleChecklistItem`, `setProgress`, `setStatus`, `completeTask`, `refineTemplateFrom`, `generateNextPeriods`, `setCapacity`, `clearCapacity`, `saveTemplate`, `deleteTemplate`, `exportData`, `importData`

- [ ] **Step 1: seed 작성** (스토어 테스트가 함께 검증)

`src/data/seed.ts`:
```ts
import type { Member, Task, TaskTemplate } from '../types'
import { weekDatesOf } from '../domain/dates'
import type { AppData } from './repository'
import { defaultSettings, SCHEMA_VERSION } from './repository'

export function makeSeed(todayISO: string): AppData {
  const id = () => crypto.randomUUID()
  const now = new Date().toISOString()
  const [mon, tue, wed, thu, fri] = weekDatesOf(todayISO)

  const dataPart = id()
  const crmPart = id()
  const leader = id()
  const park = id()
  const choi = id()
  const crmLead = id()
  const deploy = id()

  const members: Member[] = [
    { id: leader, partId: dataPart, name: '김파트장', role: 'LEADER' },
    { id: park, partId: dataPart, name: '박대리', role: 'MEMBER' },
    { id: choi, partId: dataPart, name: '최사원', role: 'MEMBER' },
    { id: crmLead, partId: crmPart, name: '이팀장', role: 'LEADER' },
  ]

  const tasks: Task[] = [
    {
      id: deploy, partId: dataPart, cycleType: 'SINGLE', title: 'CRM 시스템 배포',
      description: '신규 CRM 운영 반영', assigneeId: park,
      startDate: mon, endDate: thu, status: 'IN_PROGRESS',
      estimatedHours: 10, progress: 0, checklist: [], createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, parentTaskId: deploy, cycleType: 'SINGLE',
      title: '배포 계획서 작성', assigneeId: park,
      startDate: mon, endDate: tue, status: 'DONE',
      estimatedHours: 4, actualHours: 5, progress: 100, checklist: [],
      createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, parentTaskId: deploy, cycleType: 'SINGLE',
      title: '운영 배포 및 점검', assigneeId: park,
      startDate: wed, endDate: thu, status: 'TODO',
      estimatedHours: 6, progress: 0,
      checklist: [
        { id: id(), text: '운영 반영', done: false },
        { id: id(), text: '모니터링 1일', done: false },
      ],
      createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, cycleType: 'ONGOING', title: '긴급 보안 패치 적용',
      assigneeId: choi, startDate: tue, endDate: fri, status: 'IN_PROGRESS',
      estimatedHours: 3, progress: 50, checklist: [], createdAt: now, updatedAt: now,
    },
  ]

  const templates: TaskTemplate[] = [
    {
      id: id(), partId: dataPart, cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
      prerequisites: 'DW 접근 권한', estimatedHours: 4,
      checklist: [{ text: '추출 쿼리 실행' }, { text: '결과 검증 및 공유' }],
      children: [], defaultAssigneeId: choi, updatedAt: now,
    },
  ]

  return {
    schemaVersion: SCHEMA_VERSION,
    parts: [
      { id: dataPart, name: '데이터파트', createdAt: now },
      { id: crmPart, name: 'CRM파트', createdAt: now },
    ],
    members, tasks, templates,
    capacityOverrides: [
      { id: id(), partId: dataPart, memberId: choi, date: wed, availableHours: 4, label: '반차' },
    ],
    settings: [defaultSettings(dataPart), defaultSettings(crmPart)],
    currentPartId: dataPart,
    currentMemberId: park,
  }
}
```

- [ ] **Step 2: 스토어 실패 테스트 작성**

`src/store/useAppStore.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import type { AppData, Repository } from '../data/repository'
import { buildTaskViews } from '../domain/progress'
import { createAppStore, type TaskInput } from './useAppStore'

class MemoryRepo implements Repository {
  data: AppData | null = null
  load() { return this.data }
  save(d: AppData) { this.data = d }
}

const TODAY = '2026-12-09' // 수요일

function freshStore() {
  const repo = new MemoryRepo()
  const store = createAppStore(repo, TODAY)
  return { repo, store }
}

function mkInput(partial: Partial<TaskInput>): TaskInput {
  return {
    title: '새 작업', cycleType: 'SINGLE',
    startDate: '2026-12-07', endDate: '2026-12-11',
    estimatedHours: 2, progress: 0, checklist: [],
    ...partial,
  }
}

describe('useAppStore', () => {
  it('빈 저장소면 시드가 투입되고 저장된다', () => {
    const { repo, store } = freshStore()
    const d = store.getState().data
    expect(d.parts.map((p) => p.name)).toEqual(['데이터파트', 'CRM파트'])
    expect(repo.data).not.toBeNull()
  })

  it('createTask 검증: 역순 날짜·단위 위반·깊이 초과를 막는다', () => {
    const { store } = freshStore()
    const s = store.getState()
    expect(s.createTask(mkInput({ startDate: '2026-12-11', endDate: '2026-12-07' }))).toMatchObject({ ok: false })
    expect(s.createTask(mkInput({ estimatedHours: 0.3 }))).toMatchObject({ ok: false })
    expect(s.createTask(mkInput({ estimatedHours: 1.7 }))).toMatchObject({ ok: false })
    const parent = s.createTask(mkInput({ title: '상위' }))
    if (!parent.ok) throw new Error('상위 생성 실패')
    const child = store.getState().createTask(mkInput({ title: '하위', parentTaskId: parent.id, assigneeId: 'any' }))
    if (!child.ok) throw new Error('하위 생성 실패')
    // 하위의 하위는 거부 (최대 2단계)
    expect(store.getState().createTask(mkInput({ parentTaskId: child.id, assigneeId: 'any' })))
      .toMatchObject({ ok: false })
  })

  it('하위 생성 후 롤업이 뷰에 반영된다', () => {
    const { store } = freshStore()
    const parent = store.getState().createTask(mkInput({ title: 'P', estimatedHours: 1 }))
    if (!parent.ok) throw new Error()
    store.getState().createTask(mkInput({ title: 'A', parentTaskId: parent.id, assigneeId: 'm', estimatedHours: 2, progress: 100 }))
    store.getState().createTask(mkInput({ title: 'B', parentTaskId: parent.id, assigneeId: 'm', estimatedHours: 6, progress: 0 }))
    const view = buildTaskViews(store.getState().data.tasks).find((v) => v.task.id === parent.id)!
    expect(view.estimatedHours).toBe(8)
    expect(view.progress).toBe(25)
  })

  it('체크리스트 전부 삭제 시 마지막 자동 진행률을 수동값으로 승계 (스펙 엣지 #4)', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      checklist: [
        { id: 'a', text: '1', done: true },
        { id: 'b', text: '2', done: false },
      ],
    }))
    if (!r.ok) throw new Error()
    store.getState().updateTask(r.id, { checklist: [] })
    const t = store.getState().data.tasks.find((t) => t.id === r.id)!
    expect(t.progress).toBe(50)
  })

  it('removeMember: 담당 TASK 미배정 전환 + 연차 삭제 (스펙 엣지 #6)', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const choi = d.members.find((m) => m.name === '최사원')!
    store.getState().removeMember(choi.id)
    const after = store.getState().data
    expect(after.members.some((m) => m.id === choi.id)).toBe(false)
    expect(after.tasks.some((t) => t.assigneeId === choi.id)).toBe(false)
    expect(after.capacityOverrides.some((c) => c.memberId === choi.id)).toBe(false)
  })

  it('generateNextPeriods: 생성 → 같은 기간 재생성은 DUPLICATE (스펙 엣지 #7)', () => {
    const { store } = freshStore()
    const tpl = store.getState().data.templates[0]
    const before = store.getState().data.tasks.length
    const r1 = store.getState().generateNextPeriods([tpl.id], TODAY)
    expect(r1[0].result).toBe('CREATED')
    expect(store.getState().data.tasks.length).toBe(before + 1)
    const r2 = store.getState().generateNextPeriods([tpl.id], TODAY)
    expect(r2[0].result).toBe('DUPLICATE')
    expect(store.getState().data.tasks.length).toBe(before + 1)
    // 생성된 TASK는 다음 주(2026-W50) 월~금
    const created = store.getState().data.tasks.find((t) => t.templateId === tpl.id)!
    expect(created.startDate).toBe('2026-12-14')
    expect(created.endDate).toBe('2026-12-18')
  })

  it('completeTask: DONE + actualHours + 체크 일괄 완료, 반복이면 템플릿 갱신 제안', () => {
    const { store } = freshStore()
    store.getState().generateNextPeriods([store.getState().data.templates[0].id], TODAY)
    const gen = store.getState().data.tasks.find((t) => t.templateId)!
    const offer = store.getState().completeTask(gen.id, 7)
    expect(offer.canRefineTemplate).toBe(true)
    const done = store.getState().data.tasks.find((t) => t.id === gen.id)!
    expect(done.status).toBe('DONE')
    expect(done.actualHours).toBe(7)
    expect(done.checklist.every((c) => c.done)).toBe(true)
    // 갱신 실행 → 템플릿 공수가 실제값으로
    store.getState().refineTemplateFrom(gen.id)
    expect(store.getState().data.templates[0].estimatedHours).toBe(7)
  })

  it('SINGLE TASK 완료는 템플릿 제안 없음', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({}))
    if (!r.ok) throw new Error()
    expect(store.getState().completeTask(r.id).canRefineTemplate).toBe(false)
  })

  it('export → import round-trip', () => {
    const { store } = freshStore()
    const json = store.getState().exportData()
    const r = store.getState().importData(json)
    expect(r).toMatchObject({ ok: true })
    expect(store.getState().importData('깨진 텍스트')).toMatchObject({ ok: false })
  })

  it('switchPart: 파트 전환 시 그 파트 첫 구성원이 현재 사용자', () => {
    const { store } = freshStore()
    const crm = store.getState().data.parts.find((p) => p.name === 'CRM파트')!
    store.getState().switchPart(crm.id)
    const d = store.getState().data
    expect(d.currentPartId).toBe(crm.id)
    expect(d.members.find((m) => m.id === d.currentMemberId)?.name).toBe('이팀장')
  })
})
```

- [ ] **Step 3: 실패 확인** — Run: `npx vitest run src/store` → FAIL

- [ ] **Step 4: 스토어 구현**

`src/store/useAppStore.ts`:
```ts
import { format } from 'date-fns'
import { create } from 'zustand'
import type { AppData, Repository } from '../data/repository'
import { CorruptDataError, defaultSettings, emptyData } from '../data/repository'
import { exportJson, importJson, LocalStorageRepository } from '../data/localStorageRepository'
import { makeSeed } from '../data/seed'
import { leafProgress } from '../domain/progress'
import { instantiateTemplate, nextPeriod, refineTemplate, type Period } from '../domain/recurrence'
import type {
  CapacityLabel, ChecklistItem, CycleType, ID, Member,
  PartSettings, Task, TaskStatus, TaskTemplate,
} from '../types'

export interface TaskInput {
  title: string
  description?: string
  prerequisites?: string
  cycleType: CycleType
  assigneeId?: ID
  startDate: string
  endDate: string
  estimatedHours: number
  progress: number
  checklist: ChecklistItem[]
  parentTaskId?: ID
}

export type ActionResult = { ok: true } | { ok: false; error: string }
export type CreateResult = { ok: true; id: ID } | { ok: false; error: string }
export interface GenResult {
  templateId: ID
  title: string
  result: 'CREATED' | 'DUPLICATE' | 'SKIPPED'
}

export function validateTaskInput(input: TaskInput, settings: PartSettings, tasks: Task[]): string | null {
  if (!input.title.trim()) return '제목을 입력하세요.'
  if (input.startDate > input.endDate) return '시작일이 마감일보다 늦을 수 없습니다.'
  const unit = settings.hourUnit
  if (input.estimatedHours < unit) return `예상 공수는 최소 ${unit}h입니다.`
  if (Math.abs(Math.round(input.estimatedHours / unit) * unit - input.estimatedHours) > 1e-9) {
    return `예상 공수는 ${unit}h 단위로 입력하세요.`
  }
  if (input.progress < 0 || input.progress > 100) return '진행률은 0~100 사이여야 합니다.'
  if (input.parentTaskId) {
    const parent = tasks.find((t) => t.id === input.parentTaskId)
    if (!parent) return '상위 TASK를 찾을 수 없습니다.'
    if (parent.parentTaskId) return '하위 TASK 아래에는 추가할 수 없습니다 (최대 2단계).'
    if (!input.assigneeId) return '하위 TASK는 담당자가 필요합니다.'
  }
  return null
}

export function partData(data: AppData) {
  const partId = data.currentPartId
  return {
    part: data.parts.find((p) => p.id === partId),
    members: data.members.filter((m) => m.partId === partId),
    tasks: data.tasks.filter((t) => t.partId === partId),
    templates: data.templates.filter((t) => t.partId === partId),
    overrides: data.capacityOverrides.filter((c) => c.partId === partId),
    settings: data.settings.find((s) => s.partId === partId) ?? defaultSettings(partId ?? ''),
  }
}

export interface AppStore {
  data: AppData
  loadError: boolean
  resetData(): void
  addPart(name: string): ID
  renamePart(id: ID, name: string): void
  switchPart(id: ID): void
  switchMember(id: ID | undefined): void
  addMember(name: string, role: Member['role']): void
  removeMember(id: ID): void
  updateSettings(patch: Partial<PartSettings>): void
  createTask(input: TaskInput): CreateResult
  updateTask(id: ID, patch: Partial<TaskInput>): ActionResult
  deleteTask(id: ID): void
  toggleChecklistItem(taskId: ID, itemId: ID): void
  setProgress(taskId: ID, progress: number): void
  setStatus(taskId: ID, status: TaskStatus): void
  completeTask(taskId: ID, actualHours?: number): { canRefineTemplate: boolean }
  refineTemplateFrom(taskId: ID): void
  generateNextPeriods(templateIds: ID[], todayISO: string): GenResult[]
  setCapacity(memberId: ID, date: string, availableHours: number, label: CapacityLabel): void
  clearCapacity(memberId: ID, date: string): void
  saveTemplate(tpl: Omit<TaskTemplate, 'id' | 'partId' | 'updatedAt'> & { id?: ID }): void
  deleteTemplate(id: ID): void
  exportData(): string
  importData(text: string): ActionResult
}

export function createAppStore(repo: Repository, todayForSeed?: string) {
  const nowISO = () => new Date().toISOString()
  const newId = () => crypto.randomUUID()
  const seedToday = () => todayForSeed ?? format(new Date(), 'yyyy-MM-dd')

  let initial: AppData
  let initialLoadError = false
  try {
    const loaded = repo.load()
    initial = loaded ?? makeSeed(seedToday())
    if (!loaded) repo.save(initial)
  } catch (e) {
    if (!(e instanceof CorruptDataError)) throw e
    initial = emptyData()
    initialLoadError = true
  }

  return create<AppStore>()((set, get) => {
    const commit = (next: AppData) => {
      if (!get().loadError) repo.save(next)
      set({ data: next })
    }
    const settingsOf = (partId: ID): PartSettings =>
      get().data.settings.find((s) => s.partId === partId) ?? defaultSettings(partId)
    const mapTask = (id: ID, fn: (t: Task) => Task) => {
      const d = get().data
      commit({
        ...d,
        tasks: d.tasks.map((t) => (t.id === id ? { ...fn(t), updatedAt: nowISO() } : t)),
      })
    }

    return {
      data: initial,
      loadError: initialLoadError,

      resetData() {
        set({ loadError: false })
        commit(makeSeed(seedToday()))
      },

      addPart(name) {
        const id = newId()
        const d = get().data
        commit({
          ...d,
          parts: [...d.parts, { id, name, createdAt: nowISO() }],
          settings: [...d.settings, defaultSettings(id)],
          currentPartId: id,
          currentMemberId: undefined,
        })
        return id
      },

      renamePart(id, name) {
        const d = get().data
        commit({ ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, name } : p)) })
      },

      switchPart(id) {
        const d = get().data
        const first = d.members.find((m) => m.partId === id)
        commit({ ...d, currentPartId: id, currentMemberId: first?.id })
      },

      switchMember(id) {
        commit({ ...get().data, currentMemberId: id })
      },

      addMember(name, role) {
        const d = get().data
        if (!d.currentPartId) return
        commit({
          ...d,
          members: [...d.members, { id: newId(), partId: d.currentPartId, name, role }],
        })
      },

      removeMember(id) {
        const d = get().data
        commit({
          ...d,
          members: d.members.filter((m) => m.id !== id),
          tasks: d.tasks.map((t) =>
            t.assigneeId === id ? { ...t, assigneeId: undefined, updatedAt: nowISO() } : t),
          capacityOverrides: d.capacityOverrides.filter((c) => c.memberId !== id),
          currentMemberId: d.currentMemberId === id ? undefined : d.currentMemberId,
        })
      },

      updateSettings(patch) {
        const d = get().data
        if (!d.currentPartId) return
        const cur = settingsOf(d.currentPartId)
        commit({
          ...d,
          settings: [
            ...d.settings.filter((s) => s.partId !== d.currentPartId),
            { ...cur, ...patch, partId: d.currentPartId },
          ],
        })
      },

      createTask(input) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const err = validateTaskInput(input, settingsOf(d.currentPartId), d.tasks)
        if (err) return { ok: false, error: err }
        const id = newId()
        const task: Task = {
          id, partId: d.currentPartId, ...input,
          status: 'TODO', createdAt: nowISO(), updatedAt: nowISO(),
        }
        commit({ ...d, tasks: [...d.tasks, task] })
        return { ok: true, id }
      },

      updateTask(id, patch) {
        const d = get().data
        const prev = d.tasks.find((t) => t.id === id)
        if (!prev) return { ok: false, error: 'TASK를 찾을 수 없습니다.' }
        const merged: TaskInput = {
          title: patch.title ?? prev.title,
          description: patch.description ?? prev.description,
          prerequisites: patch.prerequisites ?? prev.prerequisites,
          cycleType: patch.cycleType ?? prev.cycleType,
          assigneeId: 'assigneeId' in patch ? patch.assigneeId : prev.assigneeId,
          startDate: patch.startDate ?? prev.startDate,
          endDate: patch.endDate ?? prev.endDate,
          estimatedHours: patch.estimatedHours ?? prev.estimatedHours,
          progress: patch.progress ?? prev.progress,
          checklist: patch.checklist ?? prev.checklist,
          parentTaskId: prev.parentTaskId, // 계층 이동은 1차 미지원
        }
        const err = validateTaskInput(merged, settingsOf(prev.partId), d.tasks)
        if (err) return { ok: false, error: err }
        // 체크리스트 전부 삭제 → 마지막 자동 진행률을 수동값으로 승계 (스펙 엣지 #4)
        const progress =
          prev.checklist.length > 0 && merged.checklist.length === 0
            ? leafProgress(prev)
            : merged.progress
        mapTask(id, (t) => ({ ...t, ...merged, progress }))
        return { ok: true }
      },

      deleteTask(id) {
        const d = get().data
        commit({ ...d, tasks: d.tasks.filter((t) => t.id !== id && t.parentTaskId !== id) })
      },

      toggleChecklistItem(taskId, itemId) {
        mapTask(taskId, (t) => ({
          ...t,
          checklist: t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)),
        }))
      },

      setProgress(taskId, progress) {
        const t = get().data.tasks.find((x) => x.id === taskId)
        if (!t || t.checklist.length > 0) return // 체크리스트 TASK는 수동 입력 잠김
        mapTask(taskId, (x) => ({ ...x, progress: Math.min(100, Math.max(0, progress)) }))
      },

      setStatus(taskId, status) {
        // DONE 전환은 completeTask를 쓸 것. 되돌리기는 actualHours 보존 (스펙 엣지 #5)
        mapTask(taskId, (t) => ({ ...t, status }))
      },

      completeTask(taskId, actualHours) {
        const before = get().data.tasks.find((x) => x.id === taskId)
        if (!before) return { canRefineTemplate: false }
        mapTask(taskId, (t) => ({
          ...t,
          status: 'DONE',
          progress: 100,
          actualHours: actualHours ?? t.actualHours,
          checklist: t.checklist.map((c) => ({ ...c, done: true })),
        }))
        const d = get().data
        const topId = before.parentTaskId ?? before.id
        const top = d.tasks.find((x) => x.id === topId)
        if (!top) return { canRefineTemplate: false }
        const siblings = d.tasks.filter((x) => x.parentTaskId === topId)
        const allDone = siblings.length === 0
          ? d.tasks.find((x) => x.id === topId)?.status === 'DONE'
          : siblings.every((s) => s.status === 'DONE')
        const canRefineTemplate = Boolean(
          top.templateId &&
          top.cycleType !== 'SINGLE' &&
          allDone &&
          d.templates.some((tp) => tp.id === top.templateId),
        )
        return { canRefineTemplate }
      },

      refineTemplateFrom(taskId) {
        const d = get().data
        const t = d.tasks.find((x) => x.id === taskId)
        if (!t) return
        const topId = t.parentTaskId ?? t.id
        const top = d.tasks.find((x) => x.id === topId)
        const tpl = d.templates.find((tp) => tp.id === top?.templateId)
        if (!top || !tpl) return
        const children = d.tasks.filter((x) => x.parentTaskId === topId)
        commit({
          ...d,
          templates: d.templates.map((tp) =>
            tp.id === tpl.id ? refineTemplate(tpl, top, children, nowISO()) : tp),
        })
      },

      generateNextPeriods(templateIds, todayISO) {
        let next = get().data
        const results: GenResult[] = []
        for (const tplId of templateIds) {
          const tpl = next.templates.find((t) => t.id === tplId)
          if (!tpl) {
            results.push({ templateId: tplId, title: '(삭제됨)', result: 'SKIPPED' })
            continue
          }
          const cal = next.settings.find((s) => s.partId === tpl.partId) ?? defaultSettings(tpl.partId)
          const period: Period | null =
            tpl.cycleType === 'ONGOING'
              ? { start: todayISO, end: todayISO, periodKey: `ONGOING-${todayISO}` }
              : nextPeriod(tpl.cycleType, todayISO, cal)
          if (!period) {
            results.push({ templateId: tplId, title: tpl.title, result: 'SKIPPED' })
            continue
          }
          if (tpl.lastGeneratedPeriodKey === period.periodKey) {
            results.push({ templateId: tplId, title: tpl.title, result: 'DUPLICATE' })
            continue
          }
          const gen = instantiateTemplate(tpl, period, newId, nowISO())
          next = {
            ...next,
            tasks: [...next.tasks, gen.parent, ...gen.children],
            templates: next.templates.map((t) =>
              t.id === tplId ? { ...t, lastGeneratedPeriodKey: period.periodKey } : t),
          }
          results.push({ templateId: tplId, title: tpl.title, result: 'CREATED' })
        }
        commit(next)
        return results
      },

      setCapacity(memberId, date, availableHours, label) {
        const d = get().data
        if (!d.currentPartId) return
        const rest = d.capacityOverrides.filter((c) => !(c.memberId === memberId && c.date === date))
        commit({
          ...d,
          capacityOverrides: [
            ...rest,
            { id: newId(), partId: d.currentPartId, memberId, date, availableHours, label },
          ],
        })
      },

      clearCapacity(memberId, date) {
        const d = get().data
        commit({
          ...d,
          capacityOverrides: d.capacityOverrides.filter(
            (c) => !(c.memberId === memberId && c.date === date)),
        })
      },

      saveTemplate(tpl) {
        const d = get().data
        if (!d.currentPartId) return
        const existing = tpl.id ? d.templates.find((t) => t.id === tpl.id) : undefined
        const full: TaskTemplate = {
          ...(existing ?? { id: newId(), partId: d.currentPartId }),
          ...tpl,
          id: existing?.id ?? tpl.id ?? newId(),
          partId: existing?.partId ?? d.currentPartId,
          updatedAt: nowISO(),
        }
        commit({
          ...d,
          templates: existing
            ? d.templates.map((t) => (t.id === full.id ? full : t))
            : [...d.templates, full],
        })
      },

      deleteTemplate(id) {
        const d = get().data
        commit({ ...d, templates: d.templates.filter((t) => t.id !== id) })
      },

      exportData() {
        return exportJson(get().data)
      },

      importData(text) {
        try {
          const data = importJson(text)
          set({ loadError: false })
          commit(data)
          return { ok: true }
        } catch {
          return { ok: false, error: 'JSON 형식이 올바르지 않습니다.' }
        }
      },
    }
  })
}

export const useAppStore = createAppStore(new LocalStorageRepository(window.localStorage))
```

- [ ] **Step 5: 통과 확인** — Run: `npx vitest run` → 전부 PASS. `npm run build` → PASS

- [ ] **Step 6: 커밋**

```bash
git add src/data/seed.ts src/store
git commit -m "feat: Zustand 앱 스토어 + 검증 + 시드 데이터

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 9: 앱 셸 + 공용 UI (`App.tsx`, `ui/format.ts`, `ui/useWeek.ts`, `ui/ganttUtils.ts`, `ui/components/*`)

**Files:**
- Create: `src/ui/format.ts`, `src/ui/useWeek.ts`, `src/ui/ganttUtils.ts`
- Create: `src/ui/components/Badge.tsx`, `src/ui/components/ProgressBar.tsx`, `src/ui/components/Modal.tsx`, `src/ui/components/WeekBar.tsx`, `src/ui/components/TaskBar.tsx`
- Modify: `src/App.tsx` (전면 교체 — 단, "파트 일정·리소스 관리" 제목 텍스트는 유지해 Task 1 스모크 테스트가 계속 통과해야 함)
- Test: `src/ui/ganttUtils.test.ts`

**Interfaces:**
- Consumes: `useAppStore`, `partData` (store), `assessRisk`·`RiskReason` (risk.ts), `TaskView` (progress.ts), `weekDatesOf` (dates.ts)
- Produces:
  - `format.ts`: `fmtH(h: number): string`(`'9.5h'`), `CYCLE_LABEL: Record<CycleType, string>`, `STATUS_LABEL: Record<TaskStatus, string>`, `todayISO(): string`
  - `useWeek.ts`: `useWeek(): { week: string[](월~일 7일); workWeek: string[](월~금 5일); prev(): void; next(): void; today(): void }`
  - `ganttUtils.ts`: `barSpan(view: {startDate; endDate}, days: string[]): { col: number; span: number } | null` — 1-기반 grid column, 기간이 주와 겹치지 않으면 null
  - `components/Badge.tsx`: `Badge({ children, tone })` tone: `'gray'|'red'|'green'|'yellow'|'blue'`
  - `components/ProgressBar.tsx`: `ProgressBar({ value })`
  - `components/Modal.tsx`: `Modal({ title, onClose, children })`
  - `components/WeekBar.tsx`: `WeekBar({ week, onPrev, onToday, onNext })`
  - `components/TaskBar.tsx`: `TaskBar({ view, days, todayISO, settings, onClick })` — 주간 그리드 위 TASK 막대. 색: DONE 회색 / 지연 빨강 / 그 외 파랑. 라벨: `[주기] 제목 (Xh · Y%)`
  - `App.tsx` 기본 내보내기: 헤더(제목·네비 4개·파트/사용자 셀렉터), loadError 배너, 화면 라우팅(useState). Task 10~15 화면이 아직 없으므로 이 Task에서는 각 화면 자리에 `<p>준비 중</p>` 플레이스홀더 컴포넌트를 App.tsx 안에 임시로 두고, 이후 Task가 하나씩 교체한다.

- [ ] **Step 1: ganttUtils 실패 테스트 작성**

`src/ui/ganttUtils.test.ts`:
```ts
import { describe, expect, it } from 'vitest'
import { barSpan } from './ganttUtils'

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']

describe('barSpan', () => {
  it('주 전체에 걸치면 col 1, span 5', () => {
    expect(barSpan({ startDate: '2026-12-07', endDate: '2026-12-11' }, WEEK)).toEqual({ col: 1, span: 5 })
  })
  it('수~목이면 col 3, span 2', () => {
    expect(barSpan({ startDate: '2026-12-09', endDate: '2026-12-10' }, WEEK)).toEqual({ col: 3, span: 2 })
  })
  it('주 바깥(이전 주~다음 주)으로 넘치면 잘라서 표시', () => {
    expect(barSpan({ startDate: '2026-11-30', endDate: '2026-12-18' }, WEEK)).toEqual({ col: 1, span: 5 })
  })
  it('주와 겹치지 않으면 null', () => {
    expect(barSpan({ startDate: '2026-12-14', endDate: '2026-12-18' }, WEEK)).toBeNull()
    expect(barSpan({ startDate: '2026-11-30', endDate: '2026-12-04' }, WEEK)).toBeNull()
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/ui` → FAIL

- [ ] **Step 3: 유틸·컴포넌트 구현**

`src/ui/format.ts`:
```ts
import { format } from 'date-fns'
import type { CycleType, TaskStatus } from '../types'

export const fmtH = (h: number): string => `${(Math.round(h * 10) / 10).toFixed(1)}h`

export const CYCLE_LABEL: Record<CycleType, string> = {
  SINGLE: '📌단일', DAILY: '🔄일별', WEEKLY: '🔄주별', MONTHLY: '🔄월별',
  QUARTERLY: '🔄분기', SEMI_ANNUAL: '🔄반기', ANNUAL: '🔄년별', ONGOING: '🔁상시',
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: '예정', IN_PROGRESS: '진행 중', DONE: '완료',
}

export const todayISO = (): string => format(new Date(), 'yyyy-MM-dd')
```

`src/ui/useWeek.ts`:
```ts
import { useState } from 'react'
import { addDays, format } from 'date-fns'
import { toDate, weekDatesOf } from '../domain/dates'

export function useWeek() {
  const [anchor, setAnchor] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const week = weekDatesOf(anchor)
  const move = (days: number) => setAnchor(format(addDays(toDate(anchor), days), 'yyyy-MM-dd'))
  return {
    week,
    workWeek: week.slice(0, 5),
    prev: () => move(-7),
    next: () => move(7),
    today: () => setAnchor(format(new Date(), 'yyyy-MM-dd')),
  }
}
```

`src/ui/ganttUtils.ts`:
```ts
export function barSpan(
  view: { startDate: string; endDate: string },
  days: string[],
): { col: number; span: number } | null {
  if (days.length === 0) return null
  const first = days[0]
  const last = days[days.length - 1]
  if (view.endDate < first || view.startDate > last) return null
  const startIdx = days.findIndex((d) => d >= view.startDate)
  let endIdx = 0
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i] <= view.endDate) { endIdx = i; break }
  }
  return { col: startIdx + 1, span: endIdx - startIdx + 1 }
}
```

`src/ui/components/Badge.tsx`:
```tsx
import type { ReactNode } from 'react'

const TONES = {
  gray: 'bg-gray-100 text-gray-700',
  red: 'bg-red-100 text-red-700',
  green: 'bg-green-100 text-green-700',
  yellow: 'bg-yellow-100 text-yellow-800',
  blue: 'bg-blue-100 text-blue-700',
} as const

export function Badge({ children, tone = 'gray' }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  )
}
```

`src/ui/components/ProgressBar.tsx`:
```tsx
export function ProgressBar({ value }: { value: number }) {
  const v = Math.min(100, Math.max(0, value))
  return (
    <div className="h-2 w-full rounded bg-gray-200">
      <div className="h-2 rounded bg-blue-500" style={{ width: `${v}%` }} />
    </div>
  )
}
```

`src/ui/components/Modal.tsx`:
```tsx
import type { ReactNode } from 'react'

export function Modal({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="text-gray-400 hover:text-gray-600" onClick={onClose} aria-label="닫기">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}
```

`src/ui/components/WeekBar.tsx`:
```tsx
export function WeekBar({ week, onPrev, onToday, onNext }: {
  week: string[]
  onPrev: () => void
  onToday: () => void
  onNext: () => void
}) {
  return (
    <div className="mb-2 flex items-center gap-2 text-sm">
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onPrev}>◀</button>
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onToday}>이번 주</button>
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onNext}>▶</button>
      <span className="font-medium">{week[0]} ~ {week[4]}</span>
    </div>
  )
}
```

`src/ui/components/TaskBar.tsx`:
```tsx
import type { PartSettings } from '../../types'
import { isAtRisk } from '../../domain/risk'
import type { TaskView } from '../../domain/progress'
import { barSpan } from '../ganttUtils'
import { CYCLE_LABEL, fmtH } from '../format'

export function TaskBar({ view, days, todayISO, settings, onClick }: {
  view: TaskView
  days: string[]
  todayISO: string
  settings: PartSettings
  onClick?: () => void
}) {
  const span = barSpan(view, days)
  if (!span) return null
  const color =
    view.status === 'DONE' ? 'bg-gray-400'
    : isAtRisk(view, todayISO, settings) ? 'bg-red-500'
    : view.status === 'IN_PROGRESS' ? 'bg-blue-500'
    : 'bg-sky-400'
  return (
    <div className="grid gap-px py-0.5" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
      <button
        type="button"
        onClick={onClick}
        style={{ gridColumn: `${span.col} / span ${span.span}` }}
        className={`truncate rounded px-2 py-1 text-left text-xs text-white ${color}`}
        title={view.task.title}
      >
        {CYCLE_LABEL[view.task.cycleType]} {view.task.title} ({fmtH(view.estimatedHours)} · {view.progress}%)
      </button>
    </div>
  )
}
```

- [ ] **Step 4: App.tsx 교체**

`src/App.tsx`:
```tsx
import { useState } from 'react'
import { partData, useAppStore } from './store/useAppStore'

const NAV = [
  ['my', '내 일정'],
  ['part', '파트 전체'],
  ['templates', '템플릿'],
  ['settings', '설정'],
] as const
type Screen = (typeof NAV)[number][0]

// Task 11~15에서 각각 실제 화면으로 교체되는 임시 자리
function Placeholder({ name }: { name: string }) {
  return <p className="text-sm text-gray-500">{name} 화면 준비 중</p>
}

export default function App() {
  const store = useAppStore()
  const { data, loadError } = store
  const [screen, setScreen] = useState<Screen>('my')
  const { members } = partData(data)

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-2">
        <h1 className="text-lg font-bold">파트 일정·리소스 관리</h1>
        <nav className="flex gap-1">
          {NAV.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setScreen(key)}
              className={`rounded px-3 py-1 text-sm ${
                screen === key ? 'bg-blue-600 text-white' : 'hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <select
            value={data.currentPartId ?? ''}
            onChange={(e) => store.switchPart(e.target.value)}
            className="rounded border px-2 py-1"
            aria-label="파트 선택"
          >
            {data.parts.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select
            value={data.currentMemberId ?? ''}
            onChange={(e) => store.switchMember(e.target.value || undefined)}
            className="rounded border px-2 py-1"
            aria-label="현재 사용자 선택"
          >
            <option value="">사용자 선택</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}{m.role === 'LEADER' ? ' (파트장)' : ''}
              </option>
            ))}
          </select>
        </div>
      </header>
      {loadError && (
        <div className="border-b border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">
          저장된 데이터를 읽지 못했습니다. 변경 사항은 저장되지 않습니다 — 설정 화면에서 백업 JSON을
          가져오거나 데모 데이터로 초기화하세요.
        </div>
      )}
      <main className="p-4">
        {screen === 'my' && <Placeholder name="내 일정" />}
        {screen === 'part' && <Placeholder name="파트 전체" />}
        {screen === 'templates' && <Placeholder name="템플릿" />}
        {screen === 'settings' && <Placeholder name="설정" />}
      </main>
    </div>
  )
}
```

- [ ] **Step 5: 통과 확인**

Run: `npx vitest run` → 전부 PASS (App 스모크 테스트 포함)
Run: `npm run build` → PASS

- [ ] **Step 6: 수동 확인** — `npm run dev` 실행 후 브라우저에서: 헤더·네비·파트/사용자 셀렉터 렌더링, 파트 전환 시 사용자 목록 변경 확인. 확인 후 서버 종료.

- [ ] **Step 7: 커밋**

```bash
git add src/App.tsx src/ui
git commit -m "feat: 앱 셸(네비·파트/사용자 전환)과 공용 UI 컴포넌트

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 10: TASK 등록·편집 모달 + 완료 다이얼로그 (`ui/TaskModal.tsx`)

**Files:**
- Create: `src/ui/TaskModal.tsx`
- Test: 없음 (화면 통합 검증은 Task 11 컴포넌트 테스트와 Task 16 수동 시나리오가 담당). `npm run build`로 타입 검증.

**Interfaces:**
- Consumes: `useAppStore`, `partData`, `TaskInput` (store), `buildTaskViews` (progress.ts), `Modal`, `Badge` (components), `CYCLE_LABEL`, `fmtH`, `STATUS_LABEL` (format.ts), `CYCLE_TYPES` (types.ts)
- Produces:
  - `type TaskModalState = { mode: 'create'; parentTaskId?: ID } | { mode: 'edit'; taskId: ID }`
  - `TaskModal({ state, onClose, onSwitch }: { state: TaskModalState; onClose(): void; onSwitch(next: TaskModalState): void })` — 등록/편집 폼. 하위가 있는 상위 TASK를 편집하면 일정·공수·진행률 필드는 읽기 전용(롤업 안내 표시). 최상위 TASK 편집 시 하위 TASK 목록 + [하위 편집] + [+ 하위 TASK] 버튼(onSwitch로 모달 전환). 삭제 버튼 포함(확인 후 deleteTask — 상위 삭제 시 하위도 함께 삭제됨을 안내).
  - `CompleteDialog({ taskId, onClose }: { taskId: ID; onClose(): void })` — 실제 공수 입력(기본값 예상 공수) → `completeTask` → `canRefineTemplate`이면 "이번 회차 결과로 템플릿을 갱신할까요?" 단계 표시([갱신하기] → `refineTemplateFrom`, [건너뛰기]).
- 사용 패턴(Task 11~13 화면들의 공통): 화면이 `const [modal, setModal] = useState<TaskModalState | null>(null)`과 `const [completing, setCompleting] = useState<ID | null>(null)`을 들고, `{modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}` / `{completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}`를 렌더링한다.

- [ ] **Step 1: 구현**

`src/ui/TaskModal.tsx`:
```tsx
import { useMemo, useState } from 'react'
import type { ChecklistItem, CycleType, ID } from '../types'
import { CYCLE_TYPES } from '../types'
import { buildTaskViews } from '../domain/progress'
import { partData, useAppStore, type TaskInput } from '../store/useAppStore'
import { Badge } from './components/Badge'
import { Modal } from './components/Modal'
import { CYCLE_LABEL, fmtH, todayISO } from './format'

export type TaskModalState =
  | { mode: 'create'; parentTaskId?: ID }
  | { mode: 'edit'; taskId: ID }

const CYCLE_NAME: Record<CycleType, string> = {
  SINGLE: '단일', DAILY: '일별', WEEKLY: '주별', MONTHLY: '월별',
  QUARTERLY: '분기별', SEMI_ANNUAL: '반기별', ANNUAL: '년별', ONGOING: '상시',
}

export function TaskModal({ state, onClose, onSwitch }: {
  state: TaskModalState
  onClose: () => void
  onSwitch: (next: TaskModalState) => void
}) {
  const store = useAppStore()
  const { tasks, members, settings } = partData(store.data)
  const editing = state.mode === 'edit' ? tasks.find((t) => t.id === state.taskId) : undefined
  const parentTaskId = state.mode === 'create' ? state.parentTaskId : editing?.parentTaskId
  const children = editing ? tasks.filter((t) => t.parentTaskId === editing.id) : []
  const isParent = children.length > 0
  const view = useMemo(
    () => (editing ? buildTaskViews(tasks).find((v) => v.task.id === editing.id) : undefined),
    [editing, tasks],
  )

  const [title, setTitle] = useState(editing?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [prerequisites, setPrerequisites] = useState(editing?.prerequisites ?? '')
  const [cycleType, setCycleType] = useState<CycleType>(editing?.cycleType ?? 'SINGLE')
  const [assigneeId, setAssigneeId] = useState(editing?.assigneeId ?? '')
  const [startDate, setStartDate] = useState(editing?.startDate ?? todayISO())
  const [endDate, setEndDate] = useState(editing?.endDate ?? todayISO())
  const [estimatedHours, setEstimatedHours] = useState(editing?.estimatedHours ?? 1)
  const [progress, setProgress] = useState(editing?.progress ?? 0)
  const [checklist, setChecklist] = useState<ChecklistItem[]>(editing?.checklist ?? [])
  const [newItem, setNewItem] = useState('')
  const [error, setError] = useState<string | null>(null)

  const enabledCycles = CYCLE_TYPES.filter((c) => settings.enabledCycleTypes.includes(c))

  const save = () => {
    const input: Partial<TaskInput> = {
      title, description: description || undefined, prerequisites: prerequisites || undefined,
      cycleType, assigneeId: assigneeId || undefined,
      startDate, endDate, estimatedHours, progress, checklist,
    }
    const result = editing
      ? store.updateTask(editing.id, input)
      : store.createTask({ ...(input as TaskInput), parentTaskId })
    if (!result.ok) {
      setError(result.error)
      return
    }
    onClose()
  }

  const remove = () => {
    if (!editing) return
    const msg = isParent
      ? '이 TASK와 하위 TASK가 모두 삭제됩니다. 계속할까요?'
      : '이 TASK를 삭제할까요?'
    if (window.confirm(msg)) {
      store.deleteTask(editing.id)
      onClose()
    }
  }

  return (
    <Modal
      title={editing ? 'TASK 편집' : parentTaskId ? '하위 TASK 등록' : '새 TASK 등록'}
      onClose={onClose}
    >
      <div className="flex flex-col gap-3 text-sm">
        <label className="flex flex-col gap-1">
          제목
          <input className="rounded border px-2 py-1" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          상세 내용
          <textarea className="rounded border px-2 py-1" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          필요 사항 (착수·완료 전 필요한 권한·데이터·선행 작업)
          <textarea className="rounded border px-2 py-1" rows={2} value={prerequisites} onChange={(e) => setPrerequisites(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {!parentTaskId && (
            <label className="flex flex-col gap-1">
              업무 주기
              <select className="rounded border px-2 py-1" value={cycleType} onChange={(e) => setCycleType(e.target.value as CycleType)}>
                {enabledCycles.map((c) => (
                  <option key={c} value={c}>{CYCLE_NAME[c]}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            담당자{parentTaskId ? ' (필수)' : isParent ? ' (대표 책임자)' : ''}
            <select className="rounded border px-2 py-1" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">미배정</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>
        </div>
        {isParent && view ? (
          <div className="rounded bg-gray-50 p-2 text-gray-600">
            하위 TASK에서 자동 계산(롤업): {view.startDate} ~ {view.endDate} · 총 {fmtH(view.estimatedHours)} · 진행률 {view.progress}%
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                시작일
                <input type="date" className="rounded border px-2 py-1" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1">
                마감일
                <input type="date" className="rounded border px-2 py-1" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                예상 공수 (h, {settings.hourUnit} 단위)
                <input
                  type="number" step={settings.hourUnit} min={settings.hourUnit}
                  className="rounded border px-2 py-1" value={estimatedHours}
                  onChange={(e) => setEstimatedHours(Number(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-1">
                진행률 (%){checklist.length > 0 && ' — 체크리스트로 자동 계산'}
                <input
                  type="number" min={0} max={100} disabled={checklist.length > 0}
                  className="rounded border px-2 py-1 disabled:bg-gray-100" value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="flex flex-col gap-1">
              <span>완료 조건 체크리스트</span>
              {checklist.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <input
                    type="checkbox" checked={c.done}
                    onChange={() => setChecklist(checklist.map((x) => x.id === c.id ? { ...x, done: !x.done } : x))}
                  />
                  <span className="flex-1">{c.text}</span>
                  <button className="text-gray-400 hover:text-red-500" onClick={() => setChecklist(checklist.filter((x) => x.id !== c.id))}>삭제</button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded border px-2 py-1" placeholder="체크 항목 추가"
                  value={newItem} onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newItem.trim()) {
                      setChecklist([...checklist, { id: crypto.randomUUID(), text: newItem.trim(), done: false }])
                      setNewItem('')
                    }
                  }}
                />
                <button
                  className="rounded border px-2 py-1 hover:bg-gray-100"
                  onClick={() => {
                    if (!newItem.trim()) return
                    setChecklist([...checklist, { id: crypto.randomUUID(), text: newItem.trim(), done: false }])
                    setNewItem('')
                  }}
                >추가</button>
              </div>
            </div>
          </>
        )}
        {editing && !editing.parentTaskId && (
          <div className="flex flex-col gap-1 rounded border p-2">
            <div className="flex items-center justify-between">
              <span className="font-medium">하위 TASK ({children.length})</span>
              <button
                className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                onClick={() => onSwitch({ mode: 'create', parentTaskId: editing.id })}
              >+ 하위 TASK</button>
            </div>
            {children.map((c) => (
              <div key={c.id} className="flex items-center gap-2">
                <Badge>{fmtH(c.estimatedHours)}</Badge>
                <span className="flex-1 truncate">{c.title}</span>
                <button
                  className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                  onClick={() => onSwitch({ mode: 'edit', taskId: c.id })}
                >편집</button>
              </div>
            ))}
          </div>
        )}
        {error && <p className="text-red-600">{error}</p>}
        <div className="flex justify-between">
          {editing ? (
            <button className="rounded border border-red-300 px-3 py-1 text-red-600 hover:bg-red-50" onClick={remove}>삭제</button>
          ) : <span />}
          <div className="flex gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>취소</button>
            <button className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700" onClick={save}>저장</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function CompleteDialog({ taskId, onClose }: { taskId: ID; onClose: () => void }) {
  const store = useAppStore()
  const task = store.data.tasks.find((t) => t.id === taskId)
  const [actualHours, setActualHours] = useState(task?.estimatedHours ?? 1)
  const [refineStep, setRefineStep] = useState(false)
  if (!task) return null

  const complete = () => {
    const { canRefineTemplate } = store.completeTask(taskId, actualHours)
    if (canRefineTemplate) setRefineStep(true)
    else onClose()
  }

  return (
    <Modal title={refineStep ? '템플릿 갱신' : '완료 처리'} onClose={onClose}>
      {refineStep ? (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            {CYCLE_LABEL[task.cycleType]} 반복 업무입니다. 이번 회차의 실제 공수·체크리스트·필요사항으로
            템플릿을 갱신할까요? 다음 주기 생성에 반영됩니다.
          </p>
          <div className="flex justify-end gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>건너뛰기</button>
            <button
              className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
              onClick={() => { store.refineTemplateFrom(taskId); onClose() }}
            >갱신하기</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p className="font-medium">{task.title}</p>
          <label className="flex flex-col gap-1">
            실제 투입 공수 (h) — 예상 {fmtH(task.estimatedHours)}
            <input
              type="number" step={0.5} min={0} className="rounded border px-2 py-1"
              value={actualHours} onChange={(e) => setActualHours(Number(e.target.value))}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>취소</button>
            <button className="rounded bg-green-600 px-3 py-1 text-white hover:bg-green-700" onClick={complete}>완료 처리</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
```

- [ ] **Step 2: 타입·기존 테스트 확인** — Run: `npm run build` → PASS, `npx vitest run` → 전부 PASS

- [ ] **Step 3: 커밋**

```bash
git add src/ui/TaskModal.tsx
git commit -m "feat: TASK 등록·편집 모달과 완료(실제 공수·템플릿 갱신) 다이얼로그

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 11: 내 일정 화면 (`ui/screens/MyDashboard.tsx`)

**Files:**
- Create: `src/ui/screens/MyDashboard.tsx`
- Modify: `src/App.tsx` — `{screen === 'my' && <Placeholder name="내 일정" />}`를 `<MyDashboard />`로 교체하고 import 추가
- Test: `src/ui/screens/MyDashboard.test.tsx` (컴포넌트 테스트 — 스펙 §7의 "핵심 플로우 컴포넌트 테스트")

**Interfaces:**
- Consumes: `useAppStore`, `partData` (store — `useAppStore.setState`로 테스트 상태 주입), `buildTaskViews`, `flattenViews`, `TaskView` (progress.ts), `isAtRisk` (risk.ts), `useWeek`, `WeekBar`, `TaskBar`, `TaskModal`, `CompleteDialog`, `fmtH`, `todayISO`
- Produces: `MyDashboard()` — 요약 카드 3개(예정/진행 중/지연 임박, `N건 / X.Xh`), 주간 타임라인(내 leaf TASK 바), 바 클릭 → 인라인 패널(체크리스트 토글·진행률 입력·상태 변경·[편집]·[완료]). 사용자 미선택 시 안내 문구.

- [ ] **Step 1: 실패 컴포넌트 테스트 작성**

`src/ui/screens/MyDashboard.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { MyDashboard } from './MyDashboard'

describe('MyDashboard', () => {
  beforeEach(() => {
    // 시드를 결정적 상태로 주입 (박대리가 현재 사용자)
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })

  it('요약 카드에 내 TASK 건수와 공수를 보여준다', () => {
    render(<MyDashboard />)
    // 박대리: 배포 계획서(DONE), 운영 배포(TODO 6h) → 예정 1건
    expect(screen.getByText('예정')).toBeInTheDocument()
    expect(screen.getByText('진행 중')).toBeInTheDocument()
    expect(screen.getByText('지연 임박')).toBeInTheDocument()
    // 실행 시점에 따라 지연임박 카드에도 1건이 뜰 수 있으므로 getAllByText 사용
    expect(screen.getAllByText(/1건/).length).toBeGreaterThan(0)
  })

  it('사용자 미선택이면 안내 문구', () => {
    const d = useAppStore.getState().data
    useAppStore.setState({ data: { ...d, currentMemberId: undefined } })
    render(<MyDashboard />)
    expect(screen.getByText(/사용자를 선택/)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/ui/screens` → FAIL

- [ ] **Step 3: 구현**

`src/ui/screens/MyDashboard.tsx`:
```tsx
import { useState } from 'react'
import type { ID } from '../../types'
import { buildTaskViews, flattenViews, type TaskView } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { ProgressBar } from '../components/ProgressBar'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, STATUS_LABEL, todayISO } from '../format'
import { useWeek } from '../useWeek'

function SummaryCard({ label, items, tone }: { label: string; items: TaskView[]; tone: string }) {
  const hours = items.reduce((s, v) => s + v.estimatedHours, 0)
  return (
    <div className="rounded-lg border bg-white p-3">
      <div className={`text-xs ${tone}`}>{label}</div>
      <div className="text-xl font-bold">
        {items.length}건 <span className="text-sm font-normal text-gray-500">/ {fmtH(hours)}</span>
      </div>
    </div>
  )
}

export function MyDashboard() {
  const store = useAppStore()
  const { tasks, settings } = partData(store.data)
  const me = store.data.currentMemberId
  const wk = useWeek()
  const today = todayISO()
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)
  const [expanded, setExpanded] = useState<ID | null>(null)

  if (!me) return <p className="text-sm text-gray-500">상단에서 사용자를 선택하세요.</p>

  const views = buildTaskViews(tasks)
  const mine = flattenViews(views).filter((v) => !v.isParent && v.task.assigneeId === me)
  const buckets = {
    todo: mine.filter((v) => v.status === 'TODO'),
    doing: mine.filter((v) => v.status === 'IN_PROGRESS'),
    atRisk: mine.filter((v) => isAtRisk(v, today, settings)),
  }
  const inWeek = mine.filter((v) => v.startDate <= wk.workWeek[4] && v.endDate >= wk.workWeek[0])

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <SummaryCard label="예정" items={buckets.todo} tone="text-sky-600" />
        <SummaryCard label="진행 중" items={buckets.doing} tone="text-blue-600" />
        <SummaryCard label="지연 임박" items={buckets.atRisk} tone="text-red-600" />
      </div>
      <div className="rounded-lg border bg-white p-3">
        <div className="flex items-center justify-between">
          <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
          <button
            className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700"
            onClick={() => setModal({ mode: 'create' })}
          >+ 새 TASK 등록</button>
        </div>
        <div className="grid border-b pb-1 text-center text-xs text-gray-500"
          style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
          {['월', '화', '수', '목', '금'].map((d, i) => (
            <div key={d}>{d} ({wk.workWeek[i].slice(5)})</div>
          ))}
        </div>
        {inWeek.length === 0 && <p className="py-4 text-center text-sm text-gray-400">이번 주 배정된 TASK가 없습니다.</p>}
        {inWeek.map((v) => (
          <div key={v.task.id}>
            <TaskBar
              view={v} days={wk.workWeek} todayISO={today} settings={settings}
              onClick={() => setExpanded(expanded === v.task.id ? null : v.task.id)}
            />
            {expanded === v.task.id && (
              <div className="mb-2 flex flex-col gap-2 rounded border bg-gray-50 p-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">{v.startDate} ~ {v.endDate} · {STATUS_LABEL[v.status]}</span>
                  <div className="w-32"><ProgressBar value={v.progress} /></div>
                  <span className="text-xs">{v.progress}%</span>
                  <div className="ml-auto flex gap-2">
                    <button className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                      onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>편집</button>
                    {v.status !== 'DONE' && (
                      <button className="rounded bg-green-600 px-2 py-0.5 text-xs text-white hover:bg-green-700"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                    {v.status === 'DONE' && (
                      <button className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                        onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>완료 취소</button>
                    )}
                  </div>
                </div>
                {v.task.checklist.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    {v.task.checklist.map((c) => (
                      <label key={c.id} className="flex items-center gap-2">
                        <input type="checkbox" checked={c.done}
                          onChange={() => store.toggleChecklistItem(v.task.id, c.id)} />
                        <span className={c.done ? 'text-gray-400 line-through' : ''}>{c.text}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  v.status !== 'DONE' && (
                    <label className="flex items-center gap-2 text-xs">
                      진행률 직접 입력
                      <input type="number" min={0} max={100} className="w-20 rounded border px-2 py-0.5"
                        value={v.progress}
                        onChange={(e) => store.setProgress(v.task.id, Number(e.target.value))} />
                      %
                      {v.status === 'TODO' && (
                        <button className="rounded border px-2 py-0.5 hover:bg-gray-100"
                          onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>시작</button>
                      )}
                    </label>
                  )
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
```

`src/App.tsx` 수정: 상단에 `import { MyDashboard } from './ui/screens/MyDashboard'` 추가, `{screen === 'my' && <Placeholder name="내 일정" />}` → `{screen === 'my' && <MyDashboard />}`.

- [ ] **Step 4: 통과 확인** — Run: `npx vitest run` → 전부 PASS. `npm run build` → PASS

- [ ] **Step 5: 수동 확인** — `npm run dev`: 박대리로 요약 카드·주간 바·인라인 패널(체크 토글 시 진행률 변화, 완료→실제 공수 입력) 확인 후 종료.

- [ ] **Step 6: 커밋**

```bash
git add src/ui/screens/MyDashboard.tsx src/ui/screens/MyDashboard.test.tsx src/App.tsx
git commit -m "feat: 내 일정 화면 (요약 카드·주간 타임라인·빠른 업데이트)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 12: 파트원별 주간현황 — 탭 A (`ui/screens/PartMembersTab.tsx`)

**Files:**
- Create: `src/ui/screens/PartMembersTab.tsx`
- Test: 없음 (도메인 로직은 Task 5에서 검증 완료, 화면은 Task 16 수동 시나리오). `npm run build`로 타입 검증.

**Interfaces:**
- Consumes: `memberDayLoads`, `weeklySummary`, `DayLoad`, `LoadStatus` (workload.ts), `buildTaskViews`, `flattenViews`, `hasEffortVariance` (progress.ts), `isAtRisk` (risk.ts), `barSpan` (ganttUtils.ts), `useWeek`, `WeekBar`, `TaskBar`, `TaskModal`, `CompleteDialog`, `Badge`, `Modal`, store, format
- Produces: `PartMembersTab()` — 행=파트원(이름·역할·주간 합계·대표 상태), 열=월~금 일별 부하 셀(`X.Xh` + 🔴🟢🟡 배경색 + 연차/반차 라벨), 행 아래 TASK 바들. 셀 클릭 → 가용시간 다이얼로그(연차 0h/반차 4h/기타 직접 입력/해제). 필터 버튼: 전체/🔥과부하만/🟡여유만/🚨지연임박만. 미배정 TASK 경고 블록 (스펙 엣지 #6).

- [ ] **Step 1: 구현**

`src/ui/screens/PartMembersTab.tsx`:
```tsx
import { useState } from 'react'
import type { ID, Member } from '../../types'
import { buildTaskViews, flattenViews, hasEffortVariance } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { memberDayLoads, weeklySummary, type DayLoad, type LoadStatus } from '../../domain/workload'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, todayISO } from '../format'
import { useWeek } from '../useWeek'

const LOAD_BG: Record<LoadStatus, string> = {
  OVERLOAD: 'bg-red-100 text-red-700',
  OK: 'bg-green-100 text-green-700',
  IDLE: 'bg-yellow-50 text-yellow-800',
}
const LOAD_ICON: Record<LoadStatus, string> = { OVERLOAD: '🔴', OK: '🟢', IDLE: '🟡' }
const LOAD_NAME: Record<LoadStatus, string> = { OVERLOAD: '과부하', OK: '적정', IDLE: '여유' }

type Filter = 'ALL' | 'OVERLOAD' | 'IDLE' | 'RISK'

function CapacityDialog({ member, date, onClose }: { member: Member; date: string; onClose: () => void }) {
  const store = useAppStore()
  const { settings, overrides } = partData(store.data)
  const current = overrides.find((o) => o.memberId === member.id && o.date === date)
  const [custom, setCustom] = useState(current?.availableHours ?? settings.standardDailyHours)
  const apply = (hours: number, label: '연차' | '반차' | '기타') => {
    store.setCapacity(member.id, date, hours, label)
    onClose()
  }
  return (
    <Modal title={`${member.name} · ${date} 가용 시간`} onClose={onClose}>
      <div className="flex flex-col gap-2 text-sm">
        {current && <p className="text-xs text-gray-500">현재: {current.label} ({fmtH(current.availableHours)})</p>}
        <div className="flex gap-2">
          <button className="flex-1 rounded border px-2 py-1 hover:bg-gray-100" onClick={() => apply(0, '연차')}>연차 (0h)</button>
          <button className="flex-1 rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => apply(settings.standardDailyHours / 2, '반차')}>반차 ({fmtH(settings.standardDailyHours / 2)})</button>
        </div>
        <div className="flex items-center gap-2">
          <input type="number" step={0.5} min={0} className="w-24 rounded border px-2 py-1"
            value={custom} onChange={(e) => setCustom(Number(e.target.value))} />
          <button className="rounded border px-2 py-1 hover:bg-gray-100" onClick={() => apply(custom, '기타')}>직접 지정</button>
          {current && (
            <button className="ml-auto rounded border border-red-300 px-2 py-1 text-red-600 hover:bg-red-50"
              onClick={() => { store.clearCapacity(member.id, date); onClose() }}>해제</button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function PartMembersTab() {
  const store = useAppStore()
  const { members, tasks, settings, overrides } = partData(store.data)
  const wk = useWeek()
  const today = todayISO()
  const [filter, setFilter] = useState<Filter>('ALL')
  const [capCell, setCapCell] = useState<{ member: Member; date: string } | null>(null)
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)

  const views = buildTaskViews(tasks)
  const leaves = flattenViews(views).filter((v) => !v.isParent)
  const unassigned = leaves.filter((v) => !v.task.assigneeId)

  const rows = members.map((m) => {
    const loads = memberDayLoads({
      memberId: m.id, views, dates: wk.workWeek, overrides, settings, todayISO: today,
    })
    const week = weeklySummary(loads, settings)
    const mine = leaves.filter((v) => v.task.assigneeId === m.id &&
      v.startDate <= wk.workWeek[4] && v.endDate >= wk.workWeek[0])
    const hasRisk = mine.some((v) => isAtRisk(v, today, settings))
    return { m, loads, week, mine, hasRisk }
  }).filter((r) =>
    filter === 'ALL' ? true
    : filter === 'OVERLOAD' ? r.week.status === 'OVERLOAD'
    : filter === 'IDLE' ? r.week.status === 'IDLE'
    : r.hasRisk)

  const filterBtn = (f: Filter, label: string) => (
    <button
      className={`rounded px-2 py-0.5 text-xs ${filter === f ? 'bg-blue-600 text-white' : 'border hover:bg-gray-100'}`}
      onClick={() => setFilter(f)}
    >{label}</button>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
        <div className="ml-auto flex gap-1">
          {filterBtn('ALL', '전체 인원')}
          {filterBtn('OVERLOAD', '🔥 과부하만')}
          {filterBtn('IDLE', '🟡 여유만')}
          {filterBtn('RISK', '🚨 지연임박만')}
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-white">
        <div className="grid min-w-[800px]" style={{ gridTemplateColumns: '180px repeat(5, minmax(0, 1fr))' }}>
          <div className="border-b bg-gray-50 px-2 py-1 text-xs font-medium text-gray-500">파트원 (주간 가동률)</div>
          {['월', '화', '수', '목', '금'].map((d, i) => (
            <div key={d} className="border-b bg-gray-50 px-2 py-1 text-center text-xs text-gray-500">
              {d} ({wk.workWeek[i].slice(5)})
            </div>
          ))}
          {rows.map(({ m, loads, week, mine }) => (
            <div key={m.id} className="contents">
              <div className="border-b px-2 py-2">
                <div className="text-sm font-medium">👤 {m.name}{m.role === 'LEADER' ? ' (파트장)' : ''}</div>
                <div className="text-xs text-gray-500">
                  {LOAD_ICON[week.status]} {LOAD_NAME[week.status]} (주 {fmtH(week.totalHours)})
                </div>
              </div>
              {loads.map((l: DayLoad) => (
                <button
                  key={l.date}
                  className={`border-b border-l px-1 py-2 text-center text-xs ${LOAD_BG[l.status]} hover:opacity-80`}
                  onClick={() => setCapCell({ member: m, date: l.date })}
                  title="클릭해서 연차·반차·가용시간 등록"
                >
                  {fmtH(l.hours)} {LOAD_ICON[l.status]}
                  {l.capacityLabel && <div className="font-medium">{l.capacityLabel}</div>}
                </button>
              ))}
              <div className="col-span-6 border-b px-2 py-1">
                {mine.map((v) => (
                  <div key={v.task.id} className="flex items-center gap-1">
                    <div className="flex-1">
                      <TaskBar view={v} days={wk.workWeek} todayISO={today} settings={settings}
                        onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
                    </div>
                    {hasEffortVariance(v.task, settings.varianceThresholdRatio) && <Badge tone="yellow">⚠️ 공수편차</Badge>}
                    {v.status !== 'DONE' && (
                      <button className="rounded border px-1.5 py-0.5 text-xs hover:bg-gray-100"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {unassigned.length > 0 && (
        <div className="rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm">
          <p className="mb-1 font-medium text-yellow-800">⚠️ 미배정 TASK {unassigned.length}건 — 담당자를 지정하세요</p>
          {unassigned.map((v) => (
            <button key={v.task.id} className="mr-2 text-xs text-blue-700 underline"
              onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>{v.task.title}</button>
          ))}
        </div>
      )}
      {capCell && <CapacityDialog member={capCell.member} date={capCell.date} onClose={() => setCapCell(null)} />}
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
```

- [ ] **Step 2: 통과 확인** — Run: `npm run build` → PASS, `npx vitest run` → 전부 PASS

- [ ] **Step 3: 커밋** (화면 연결은 Task 13의 PartOverview에서)

```bash
git add src/ui/screens/PartMembersTab.tsx
git commit -m "feat: 파트원별 주간현황 탭 (가동률 셀·연차/반차 등록·필터)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 13: TASK별 진행현황 — 탭 B + 탭 컨테이너 (`ui/screens/PartTasksTab.tsx`, `ui/screens/PartOverview.tsx`)

**Files:**
- Create: `src/ui/screens/PartTasksTab.tsx`, `src/ui/screens/PartOverview.tsx`
- Modify: `src/App.tsx` — `{screen === 'part' && <Placeholder name="파트 전체" />}`를 `<PartOverview />`로 교체하고 import 추가
- Test: 없음 (`npm run build` 타입 검증 + Task 16 수동 시나리오)

**Interfaces:**
- Consumes: Task 12와 동일 모듈군 + `STATUS_LABEL`, `CYCLE_LABEL`
- Produces:
  - `PartTasksTab()` — 최상위 TaskView 행(▼ 접기/펼치기, 주기 배지, `제목 (총 Xh · 가중진행률 X%)`, 🚨/⚠️ 배지, 주간 바) + 하위 행(들여쓰기, 담당자명·공수·[편집]·[완료]). 필터: 상태 select(전체/예정/진행 중/완료), 주기 select(전체/8종), 담당자 select(전체/구성원), 🚨 지연임박만 체크박스. `[+ 새 TASK 등록]` 버튼.
  - `PartOverview()` — 탭 2개(`👥 파트원별 주간현황` / `📋 TASK별 진행현황`) 전환 컨테이너.

- [ ] **Step 1: 구현**

`src/ui/screens/PartOverview.tsx`:
```tsx
import { useState } from 'react'
import { PartMembersTab } from './PartMembersTab'
import { PartTasksTab } from './PartTasksTab'

export function PartOverview() {
  const [tab, setTab] = useState<'members' | 'tasks'>('members')
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1">
        <button
          className={`rounded-t px-3 py-1.5 text-sm ${tab === 'members' ? 'border border-b-0 bg-white font-medium' : 'text-gray-500 hover:text-gray-800'}`}
          onClick={() => setTab('members')}
        >👥 파트원별 주간현황</button>
        <button
          className={`rounded-t px-3 py-1.5 text-sm ${tab === 'tasks' ? 'border border-b-0 bg-white font-medium' : 'text-gray-500 hover:text-gray-800'}`}
          onClick={() => setTab('tasks')}
        >📋 TASK별 진행현황</button>
      </div>
      {tab === 'members' ? <PartMembersTab /> : <PartTasksTab />}
    </div>
  )
}
```

`src/ui/screens/PartTasksTab.tsx`:
```tsx
import { useState } from 'react'
import type { CycleType, ID, TaskStatus } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { buildTaskViews, hasEffortVariance, type TaskView } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { CYCLE_LABEL, fmtH, STATUS_LABEL, todayISO } from '../format'
import { useWeek } from '../useWeek'

export function PartTasksTab() {
  const store = useAppStore()
  const { tasks, members, settings } = partData(store.data)
  const wk = useWeek()
  const today = todayISO()
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL')
  const [cycleFilter, setCycleFilter] = useState<'ALL' | CycleType>('ALL')
  const [assigneeFilter, setAssigneeFilter] = useState<'ALL' | string>('ALL')
  const [riskOnly, setRiskOnly] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<ID>>(new Set())
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)

  const matchesAssignee = (v: TaskView) =>
    assigneeFilter === 'ALL' ||
    v.task.assigneeId === assigneeFilter ||
    v.children.some((c) => c.task.assigneeId === assigneeFilter)

  const views = buildTaskViews(tasks).filter((v) =>
    (statusFilter === 'ALL' || v.status === statusFilter) &&
    (cycleFilter === 'ALL' || v.task.cycleType === cycleFilter) &&
    matchesAssignee(v) &&
    (!riskOnly || isAtRisk(v, today, settings) || v.children.some((c) => isAtRisk(c, today, settings))))

  const toggle = (id: ID) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
  }
  const memberName = (id?: string) => members.find((m) => m.id === id)?.name ?? '미배정'
  const varianceOf = (v: TaskView) =>
    hasEffortVariance(v.task, settings.varianceThresholdRatio) ||
    v.children.some((c) => hasEffortVariance(c.task, settings.varianceThresholdRatio))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
        <select className="rounded border px-2 py-1" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TaskStatus)}>
          <option value="ALL">전체 상태</option>
          {(['TODO', 'IN_PROGRESS', 'DONE'] as const).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <select className="rounded border px-2 py-1" value={cycleFilter}
          onChange={(e) => setCycleFilter(e.target.value as 'ALL' | CycleType)}>
          <option value="ALL">주기 전체</option>
          {CYCLE_TYPES.map((c) => (
            <option key={c} value={c}>{CYCLE_LABEL[c]}</option>
          ))}
        </select>
        <select className="rounded border px-2 py-1" value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}>
          <option value="ALL">담당자 전체</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={riskOnly} onChange={(e) => setRiskOnly(e.target.checked)} />
          🚨 지연임박만
        </label>
        <button className="ml-auto rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
          onClick={() => setModal({ mode: 'create' })}>+ 새 TASK 등록</button>
      </div>
      <div className="flex flex-col gap-1 rounded-lg border bg-white p-3">
        {views.length === 0 && <p className="py-4 text-center text-sm text-gray-400">조건에 맞는 TASK가 없습니다.</p>}
        {views.map((v) => (
          <div key={v.task.id} className="border-b pb-1 last:border-b-0">
            <div className="flex items-center gap-2 text-sm">
              {v.isParent ? (
                <button className="w-5 text-gray-500" onClick={() => toggle(v.task.id)}>
                  {collapsed.has(v.task.id) ? '▶' : '▼'}
                </button>
              ) : (
                <span className="w-5 text-center text-gray-400">•</span>
              )}
              <Badge tone="blue">{CYCLE_LABEL[v.task.cycleType]}</Badge>
              <button className="truncate font-medium hover:underline"
                onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>
                {v.task.title}
              </button>
              <span className="text-xs text-gray-500">
                (총 {fmtH(v.estimatedHours)} · {v.isParent ? '가중진행률' : '진행률'} {v.progress}%)
                {!v.isParent && ` · ${memberName(v.task.assigneeId)}`}
              </span>
              {isAtRisk(v, today, settings) && <Badge tone="red">🚨 지연 임박</Badge>}
              {varianceOf(v) && <Badge tone="yellow">⚠️ 공수 편차</Badge>}
              {!v.isParent && v.status !== 'DONE' && (
                <button className="ml-auto rounded border px-1.5 py-0.5 text-xs hover:bg-gray-100"
                  onClick={() => setCompleting(v.task.id)}>완료</button>
              )}
            </div>
            <TaskBar view={v} days={wk.workWeek} todayISO={today} settings={settings}
              onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
            {v.isParent && !collapsed.has(v.task.id) && v.children.map((c, i) => (
              <div key={c.task.id} className="ml-6">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-gray-400">{i === v.children.length - 1 ? '└─' : '├─'}</span>
                  <button className="truncate hover:underline"
                    onClick={() => setModal({ mode: 'edit', taskId: c.task.id })}>
                    {i + 1}. {c.task.title}
                  </button>
                  <span className="text-xs text-gray-500">
                    (👤{memberName(c.task.assigneeId)} · {fmtH(c.estimatedHours)} · {c.progress}%)
                  </span>
                  {isAtRisk(c, today, settings) && <Badge tone="red">🚨</Badge>}
                  {hasEffortVariance(c.task, settings.varianceThresholdRatio) && (
                    <Badge tone="yellow">⚠️ 예상{fmtH(c.task.estimatedHours)}→실제{fmtH(c.task.actualHours ?? 0)}</Badge>
                  )}
                  {c.status !== 'DONE' && (
                    <button className="ml-auto rounded border px-1.5 py-0.5 text-xs hover:bg-gray-100"
                      onClick={() => setCompleting(c.task.id)}>완료</button>
                  )}
                </div>
                <TaskBar view={c} days={wk.workWeek} todayISO={today} settings={settings}
                  onClick={() => setModal({ mode: 'edit', taskId: c.task.id })} />
              </div>
            ))}
          </div>
        ))}
      </div>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
```

`src/App.tsx` 수정: `import { PartOverview } from './ui/screens/PartOverview'` 추가, `{screen === 'part' && <Placeholder name="파트 전체" />}` → `{screen === 'part' && <PartOverview />}`.

- [ ] **Step 2: 통과 확인** — Run: `npm run build` → PASS, `npx vitest run` → 전부 PASS

- [ ] **Step 3: 수동 확인** — `npm run dev`: 탭 전환, 트리 접기/펼치기, 시드의 '배포 계획서 작성'(예상 4h/실제 5h)이 ⚠️ 없이(30% 임계 미만), 지연 TASK가 🚨로 보이는지 확인 후 종료.

- [ ] **Step 4: 커밋**

```bash
git add src/ui/screens/PartTasksTab.tsx src/ui/screens/PartOverview.tsx src/App.tsx
git commit -m "feat: TASK별 진행현황 탭(트리·배지·필터)과 파트 전체 탭 컨테이너

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 14: 템플릿 화면 (`ui/screens/TemplatesScreen.tsx`)

**Files:**
- Create: `src/ui/screens/TemplatesScreen.tsx`
- Modify: `src/App.tsx` — templates Placeholder 교체
- Test: 없음 (`npm run build` + Task 16 수동 시나리오)

**Interfaces:**
- Consumes: `generateNextPeriods`, `saveTemplate`, `deleteTemplate`, `GenResult` (store), `TaskTemplate`, `TemplateChild`, `CYCLE_TYPES`, `Badge`, `Modal`, format
- Produces: `TemplatesScreen()` — 템플릿 카드 목록(주기 배지·제목·공수·하위 수·마지막 생성 기간), 카드별 `[다음 주기 생성]`·`[편집]`·`[삭제]`, 상단 `[전체 다음 주기 생성]`·`[+ 새 템플릿]`, 생성 결과 배너(생성됨 N / 이미 생성됨 N). `TemplateEditor` 모달 — 제목·주기(SINGLE 제외)·기본 담당자·예상 공수·필요사항·체크리스트(줄바꿈 textarea)·하위 템플릿 목록(제목/공수/체크리스트 편집·추가·삭제).

- [ ] **Step 1: 구현**

`src/ui/screens/TemplatesScreen.tsx`:
```tsx
import { useState } from 'react'
import type { CycleType, TaskTemplate, TemplateChild } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore, type GenResult } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { CYCLE_LABEL, fmtH, todayISO } from '../format'

type RepeatCycle = Exclude<CycleType, 'SINGLE'>
const toLines = (items: { text: string }[]) => items.map((c) => c.text).join('\n')
const fromLines = (text: string) => text.split('\n').map((s) => s.trim()).filter(Boolean).map((text) => ({ text }))

function TemplateEditor({ tpl, onClose }: { tpl: TaskTemplate | null; onClose: () => void }) {
  const store = useAppStore()
  const { members, settings } = partData(store.data)
  const [title, setTitle] = useState(tpl?.title ?? '')
  const [cycleType, setCycleType] = useState<RepeatCycle>(tpl?.cycleType ?? 'WEEKLY')
  const [defaultAssigneeId, setDefaultAssigneeId] = useState(tpl?.defaultAssigneeId ?? '')
  const [estimatedHours, setEstimatedHours] = useState(tpl?.estimatedHours ?? 1)
  const [prerequisites, setPrerequisites] = useState(tpl?.prerequisites ?? '')
  const [checklistText, setChecklistText] = useState(toLines(tpl?.checklist ?? []))
  const [children, setChildren] = useState<TemplateChild[]>(tpl?.children ?? [])
  const [error, setError] = useState<string | null>(null)

  const cycles = CYCLE_TYPES.filter((c): c is RepeatCycle =>
    c !== 'SINGLE' && settings.enabledCycleTypes.includes(c))

  const setChild = (i: number, patch: Partial<TemplateChild>) =>
    setChildren(children.map((c, j) => (j === i ? { ...c, ...patch } : c)))

  const save = () => {
    if (!title.trim()) { setError('제목을 입력하세요.'); return }
    store.saveTemplate({
      id: tpl?.id,
      cycleType, title,
      prerequisites: prerequisites || undefined,
      estimatedHours,
      checklist: fromLines(checklistText),
      children,
      defaultAssigneeId: defaultAssigneeId || undefined,
      lastGeneratedPeriodKey: tpl?.lastGeneratedPeriodKey,
    })
    onClose()
  }

  return (
    <Modal title={tpl ? '템플릿 편집' : '새 템플릿'} onClose={onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <label className="flex flex-col gap-1">
          제목
          <input className="rounded border px-2 py-1" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            주기
            <select className="rounded border px-2 py-1" value={cycleType}
              onChange={(e) => setCycleType(e.target.value as RepeatCycle)}>
              {cycles.map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            기본 담당자
            <select className="rounded border px-2 py-1" value={defaultAssigneeId}
              onChange={(e) => setDefaultAssigneeId(e.target.value)}>
              <option value="">미지정</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </div>
        {children.length === 0 && (
          <label className="flex flex-col gap-1">
            예상 공수 (h)
            <input type="number" step={settings.hourUnit} min={settings.hourUnit}
              className="rounded border px-2 py-1" value={estimatedHours}
              onChange={(e) => setEstimatedHours(Number(e.target.value))} />
          </label>
        )}
        <label className="flex flex-col gap-1">
          필요 사항
          <textarea className="rounded border px-2 py-1" rows={2} value={prerequisites}
            onChange={(e) => setPrerequisites(e.target.value)} />
        </label>
        {children.length === 0 && (
          <label className="flex flex-col gap-1">
            완료 조건 체크리스트 (한 줄에 하나)
            <textarea className="rounded border px-2 py-1" rows={3} value={checklistText}
              onChange={(e) => setChecklistText(e.target.value)} />
          </label>
        )}
        <div className="flex flex-col gap-2 rounded border p-2">
          <div className="flex items-center justify-between">
            <span className="font-medium">하위 템플릿 ({children.length})</span>
            <button className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
              onClick={() => setChildren([...children, { title: '', estimatedHours: 1, checklist: [] }])}>
              + 하위 추가
            </button>
          </div>
          {children.map((c, i) => (
            <div key={i} className="flex flex-col gap-1 rounded bg-gray-50 p-2">
              <div className="flex gap-2">
                <input className="flex-1 rounded border px-2 py-1" placeholder="하위 제목"
                  value={c.title} onChange={(e) => setChild(i, { title: e.target.value })} />
                <input type="number" step={settings.hourUnit} min={settings.hourUnit}
                  className="w-20 rounded border px-2 py-1" value={c.estimatedHours}
                  onChange={(e) => setChild(i, { estimatedHours: Number(e.target.value) })} />
                <button className="text-gray-400 hover:text-red-500"
                  onClick={() => setChildren(children.filter((_, j) => j !== i))}>삭제</button>
              </div>
              <textarea className="rounded border px-2 py-1 text-xs" rows={2}
                placeholder="하위 체크리스트 (한 줄에 하나)"
                value={toLines(c.checklist)}
                onChange={(e) => setChild(i, { checklist: fromLines(e.target.value) })} />
            </div>
          ))}
          {children.length > 0 && (
            <p className="text-xs text-gray-500">
              하위가 있으면 상위 공수는 하위 합계({fmtH(children.reduce((s, c) => s + c.estimatedHours, 0))})로 자동 계산됩니다.
            </p>
          )}
        </div>
        {error && <p className="text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>취소</button>
          <button className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700" onClick={save}>저장</button>
        </div>
      </div>
    </Modal>
  )
}

export function TemplatesScreen() {
  const store = useAppStore()
  const { templates } = partData(store.data)
  const [editor, setEditor] = useState<{ tpl: TaskTemplate | null } | null>(null)
  const [results, setResults] = useState<GenResult[] | null>(null)

  const generate = (ids: string[]) => setResults(store.generateNextPeriods(ids, todayISO()))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold">반복 업무 템플릿</h2>
        <div className="ml-auto flex gap-2">
          <button className="rounded border px-3 py-1 text-sm hover:bg-gray-100"
            onClick={() => generate(templates.map((t) => t.id))}
            disabled={templates.length === 0}>전체 다음 주기 생성</button>
          <button className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700"
            onClick={() => setEditor({ tpl: null })}>+ 새 템플릿</button>
        </div>
      </div>
      {results && (
        <div className="rounded border border-blue-200 bg-blue-50 p-2 text-sm">
          {results.map((r, i) => (
            <div key={i}>
              {r.title}: {r.result === 'CREATED' ? '✅ 생성됨' : r.result === 'DUPLICATE' ? '⏭️ 이미 생성됨 (같은 기간)' : '건너뜀'}
            </div>
          ))}
          <button className="mt-1 text-xs text-blue-700 underline" onClick={() => setResults(null)}>닫기</button>
        </div>
      )}
      {templates.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-400">
          템플릿이 없습니다. 반복 업무(주별·월별 등)를 템플릿으로 만들어 두면 매 주기 자동 복제됩니다.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <div key={t.id} className="flex flex-col gap-2 rounded-lg border bg-white p-3 text-sm">
            <div className="flex items-center gap-2">
              <Badge tone="blue">{CYCLE_LABEL[t.cycleType]}</Badge>
              <span className="font-medium">{t.title}</span>
              <span className="ml-auto text-xs text-gray-500">{fmtH(t.estimatedHours)}</span>
            </div>
            <div className="text-xs text-gray-500">
              하위 {t.children.length}개 · 체크리스트 {t.checklist.length}개
              {t.lastGeneratedPeriodKey && ` · 마지막 생성: ${t.lastGeneratedPeriodKey}`}
            </div>
            <div className="flex gap-2">
              <button className="rounded bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-700"
                onClick={() => generate([t.id])}>다음 주기 생성</button>
              <button className="rounded border px-2 py-1 text-xs hover:bg-gray-100"
                onClick={() => setEditor({ tpl: t })}>편집</button>
              <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                onClick={() => { if (window.confirm('템플릿을 삭제할까요? (이미 생성된 TASK는 유지됩니다)')) store.deleteTemplate(t.id) }}>삭제</button>
            </div>
          </div>
        ))}
      </div>
      {editor && <TemplateEditor tpl={editor.tpl} onClose={() => setEditor(null)} />}
    </div>
  )
}
```

`src/App.tsx` 수정: `import { TemplatesScreen } from './ui/screens/TemplatesScreen'` 추가, templates Placeholder → `<TemplatesScreen />`.

- [ ] **Step 2: 통과 확인** — Run: `npm run build` → PASS, `npx vitest run` → 전부 PASS

- [ ] **Step 3: 커밋**

```bash
git add src/ui/screens/TemplatesScreen.tsx src/App.tsx
git commit -m "feat: 템플릿 화면 (목록·다음 주기 생성·편집기)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 15: 설정 화면 (`ui/screens/SettingsScreen.tsx`)

**Files:**
- Create: `src/ui/screens/SettingsScreen.tsx`
- Modify: `src/App.tsx` — settings Placeholder 교체
- Test: 없음 (`npm run build` + Task 16 수동 시나리오)

**Interfaces:**
- Consumes: store 전체(`updateSettings`, `addPart`, `renamePart`, `addMember`, `removeMember`, `exportData`, `importData`, `resetData`), `CYCLE_TYPES`, `CYCLE_LABEL`
- Produces: `SettingsScreen()` — 스펙 §5.5 표와 1:1 대응하는 섹션들. 숫자 입력은 blur/변경 시 즉시 `updateSettings` 반영.

- [ ] **Step 1: 구현**

`src/ui/screens/SettingsScreen.tsx`:
```tsx
import { useState, type ReactNode } from 'react'
import type { CycleType } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore } from '../../store/useAppStore'
import { CYCLE_LABEL } from '../format'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-white p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function NumberField({ label, value, step, min, onCommit }: {
  label: string; value: number; step: number; min: number; onCommit: (v: number) => void
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      {label}
      <input
        type="number" step={step} min={min} defaultValue={value} key={value}
        className="w-24 rounded border px-2 py-1 text-right"
        onBlur={(e) => {
          const v = Number(e.target.value)
          if (!Number.isNaN(v) && v !== value) onCommit(v)
        }}
      />
    </label>
  )
}

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토']

export function SettingsScreen() {
  const store = useAppStore()
  const { part, members, settings } = partData(store.data)
  const [newPartName, setNewPartName] = useState('')
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberRole, setNewMemberRole] = useState<'LEADER' | 'MEMBER'>('MEMBER')
  const [newHoliday, setNewHoliday] = useState('')
  const [importText, setImportText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  if (!part) return <p className="text-sm text-gray-500">파트가 없습니다. 아래에서 새 파트를 만드세요.</p>

  const toggleWeekday = (d: number) => {
    const next = settings.workingWeekdays.includes(d)
      ? settings.workingWeekdays.filter((x) => x !== d)
      : [...settings.workingWeekdays, d].sort()
    store.updateSettings({ workingWeekdays: next })
  }
  const toggleCycle = (c: CycleType) => {
    const next = settings.enabledCycleTypes.includes(c)
      ? settings.enabledCycleTypes.filter((x) => x !== c)
      : [...settings.enabledCycleTypes, c]
    store.updateSettings({ enabledCycleTypes: next })
  }

  return (
    <div className="grid max-w-4xl grid-cols-1 gap-3 md:grid-cols-2">
      <Section title="파트 / 구성원">
        <label className="flex items-center justify-between gap-2 text-sm">
          파트 이름
          <input className="w-40 rounded border px-2 py-1" defaultValue={part.name} key={part.id}
            onBlur={(e) => e.target.value.trim() && store.renamePart(part.id, e.target.value.trim())} />
        </label>
        <div className="flex gap-2 text-sm">
          <input className="flex-1 rounded border px-2 py-1" placeholder="새 파트 이름"
            value={newPartName} onChange={(e) => setNewPartName(e.target.value)} />
          <button className="rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => { if (newPartName.trim()) { store.addPart(newPartName.trim()); setNewPartName('') } }}>
            파트 추가
          </button>
        </div>
        <hr />
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-2 text-sm">
            <span className="flex-1">👤 {m.name}</span>
            <span className="text-xs text-gray-500">{m.role === 'LEADER' ? '파트장' : '파트원'}</span>
            <button className="text-xs text-red-600 hover:underline"
              onClick={() => {
                if (window.confirm(`${m.name}을(를) 제거할까요? 담당 TASK는 미배정으로 바뀝니다.`)) {
                  store.removeMember(m.id)
                }
              }}>제거</button>
          </div>
        ))}
        <div className="flex gap-2 text-sm">
          <input className="flex-1 rounded border px-2 py-1" placeholder="이름"
            value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} />
          <select className="rounded border px-2 py-1" value={newMemberRole}
            onChange={(e) => setNewMemberRole(e.target.value as 'LEADER' | 'MEMBER')}>
            <option value="MEMBER">파트원</option>
            <option value="LEADER">파트장</option>
          </select>
          <button className="rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => { if (newMemberName.trim()) { store.addMember(newMemberName.trim(), newMemberRole); setNewMemberName('') } }}>
            추가
          </button>
        </div>
      </Section>

      <Section title="근무 기준">
        <NumberField label="하루 표준 근무시간 (h)" value={settings.standardDailyHours} step={0.5} min={1}
          onCommit={(v) => store.updateSettings({ standardDailyHours: v })} />
        <NumberField label="과부하 경계 (h 초과 시 🔴)" value={settings.overloadThresholdHours} step={0.5} min={1}
          onCommit={(v) => store.updateSettings({ overloadThresholdHours: v })} />
        <NumberField label="여유 경계 (h 미만 시 🟡)" value={settings.idleThresholdHours} step={0.5} min={0}
          onCommit={(v) => store.updateSettings({ idleThresholdHours: v })} />
        <div className="flex items-center justify-between text-sm">
          영업일
          <div className="flex gap-1">
            {WEEKDAY_NAMES.map((name, d) => (
              <label key={d} className={`cursor-pointer rounded border px-1.5 py-0.5 text-xs ${settings.workingWeekdays.includes(d) ? 'bg-blue-600 text-white' : ''}`}>
                <input type="checkbox" className="hidden" checked={settings.workingWeekdays.includes(d)}
                  onChange={() => toggleWeekday(d)} />
                {name}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          공휴일
          {settings.holidays.map((h) => (
            <div key={h} className="flex items-center gap-2 text-xs">
              <span>{h}</span>
              <button className="text-red-600 hover:underline"
                onClick={() => store.updateSettings({ holidays: settings.holidays.filter((x) => x !== h) })}>삭제</button>
            </div>
          ))}
          <div className="flex gap-2">
            <input type="date" className="rounded border px-2 py-1 text-xs"
              value={newHoliday} onChange={(e) => setNewHoliday(e.target.value)} />
            <button className="rounded border px-2 py-1 text-xs hover:bg-gray-100"
              onClick={() => {
                if (newHoliday && !settings.holidays.includes(newHoliday)) {
                  store.updateSettings({ holidays: [...settings.holidays, newHoliday].sort() })
                  setNewHoliday('')
                }
              }}>공휴일 추가</button>
          </div>
        </div>
      </Section>

      <Section title="공수 규칙">
        <label className="flex items-center justify-between gap-2 text-sm">
          공수 입력 단위 (h)
          <select className="rounded border px-2 py-1" value={settings.hourUnit}
            onChange={(e) => store.updateSettings({ hourUnit: Number(e.target.value) })}>
            <option value={0.5}>0.5</option>
            <option value={1}>1.0</option>
          </select>
        </label>
        <NumberField label="공수 편차 경보 임계치 (%)" value={Math.round(settings.varianceThresholdRatio * 100)}
          step={5} min={0}
          onCommit={(v) => store.updateSettings({ varianceThresholdRatio: v / 100 })} />
      </Section>

      <Section title="지연 판별">
        <NumberField label="마감 임박 기준 (D-일)" value={settings.dueSoonDays} step={1} min={0}
          onCommit={(v) => store.updateSettings({ dueSoonDays: v })} />
        <label className="flex items-center justify-between text-sm">
          진척 부진 판별 (경과 기간 비율 &gt; 진행률)
          <input type="checkbox" checked={settings.progressLagEnabled}
            onChange={(e) => store.updateSettings({ progressLagEnabled: e.target.checked })} />
        </label>
      </Section>

      <Section title="주기 / 템플릿">
        <div className="flex flex-wrap gap-1">
          {CYCLE_TYPES.map((c) => (
            <label key={c} className={`cursor-pointer rounded border px-1.5 py-0.5 text-xs ${settings.enabledCycleTypes.includes(c) ? 'bg-blue-600 text-white' : ''}`}>
              <input type="checkbox" className="hidden" checked={settings.enabledCycleTypes.includes(c)}
                onChange={() => toggleCycle(c)} />
              {CYCLE_LABEL[c]}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500">다음 주기 생성 방식: 수동 (템플릿 화면의 [다음 주기 생성] 버튼) — 자동 생성은 2차 범위</p>
      </Section>

      <Section title="데이터 백업">
        <button className="rounded border px-2 py-1 text-sm hover:bg-gray-100"
          onClick={() => {
            navigator.clipboard.writeText(store.exportData())
              .then(() => setNotice('내보내기 JSON을 클립보드에 복사했습니다.'))
              .catch(() => setNotice('클립보드 복사에 실패했습니다. 아래 입력란을 활용하세요.'))
          }}>JSON 내보내기 (클립보드 복사)</button>
        <textarea className="rounded border px-2 py-1 text-xs" rows={3}
          placeholder="백업 JSON을 붙여넣고 [가져오기]"
          value={importText} onChange={(e) => setImportText(e.target.value)} />
        <div className="flex gap-2">
          <button className="rounded border px-2 py-1 text-sm hover:bg-gray-100"
            onClick={() => {
              const r = store.importData(importText)
              setNotice(r.ok ? '가져오기 완료.' : r.error)
              if (r.ok) setImportText('')
            }}>가져오기</button>
          <button className="rounded border border-red-300 px-2 py-1 text-sm text-red-600 hover:bg-red-50"
            onClick={() => {
              if (window.confirm('모든 데이터를 지우고 데모 데이터로 초기화할까요?')) {
                store.resetData()
                setNotice('데모 데이터로 초기화했습니다.')
              }
            }}>데모 데이터로 초기화</button>
        </div>
        {notice && <p className="text-xs text-blue-700">{notice}</p>}
      </Section>
    </div>
  )
}
```

`src/App.tsx` 수정: `import { SettingsScreen } from './ui/screens/SettingsScreen'` 추가, settings Placeholder → `<SettingsScreen />`. 이 시점에 `Placeholder` 컴포넌트는 더 이상 쓰이지 않으므로 App.tsx에서 삭제.

- [ ] **Step 2: 통과 확인** — Run: `npm run build` → PASS, `npx vitest run` → 전부 PASS

- [ ] **Step 3: 커밋**

```bash
git add src/ui/screens/SettingsScreen.tsx src/App.tsx
git commit -m "feat: 설정 화면 (근무 기준·공수/지연 규칙·주기·구성원·백업)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 16: 통합 검증 + README

**Files:**
- Create: `README.md`
- Modify: 수동 시나리오에서 발견된 버그 수정 (해당 파일)

**Interfaces:**
- Consumes: 완성된 앱 전체
- Produces: 스펙 §7 수동 검증 시나리오 8종 통과 확인, README

- [ ] **Step 1: 전체 테스트·빌드**

Run: `npx vitest run` → 전부 PASS
Run: `npm run build` → PASS

- [ ] **Step 2: 수동 검증 시나리오 수행** — `npm run dev` 띄우고 스펙 §7의 8가지 시나리오를 순서대로 수행한다. 각 항목의 기대 결과가 다르면 버그로 간주하고 수정 후 해당 테스트를 보강한다:

1. 설정에서 파트 2개 확인(시드) → 헤더에서 전환 → TASK/구성원/템플릿이 완전히 분리되는지
2. 탭 B에서 상위+하위 2개 TASK 생성 → 상위 행의 기간/총공수/가중진행률/상태 롤업 확인
3. 체크리스트 3개 TASK 생성 → 내 일정에서 1개 체크 → 진행률 33% 자동 반영
4. 마감 내일인 TASK → 🚨 / 4일 일정 3일차에 진행률 50% TASK → 🚨 (설정에서 진척 부진 끄면 사라짐)
5. 한 명에게 일 9h 이상 배정 → 탭 A 🔴 / 반차 등록한 날 5h 배정 → 🔴 (비율 판정)
6. 템플릿 [다음 주기 생성] → 다음 주 TASK 생성 → 같은 템플릿 재생성 → "이미 생성됨"
7. 생성된 반복 TASK 완료 (실제 공수 입력) → 템플릿 갱신 제안 → 갱신 → 템플릿 공수 변경 확인 → 재생성 시 반영
8. 설정에서 JSON 내보내기 → 초기화 → 가져오기 → 데이터 복원 확인

- [ ] **Step 3: README 작성**

`README.md`:
```markdown
# 파트 일정·리소스 관리 (part-task-manager)

공수(Hour) 기반 파트 업무 관리 프로토타입. 상세 설계: `docs/superpowers/specs/2026-12-04-part-task-manager-design.md`

## 실행

```bash
npm install
npm run dev    # 개발 서버
npm test       # 단위 테스트
npm run build  # 타입 검사 + 프로덕션 빌드
```

## 핵심 기능

- **공수 가중 진행률**: 하위 TASK 공수 가중 평균으로 상위 진행률 자동 계산
- **이중 지연 경보**: 마감 D-1 + 기간 경과율 대비 진척 부진 자동 감지 🚨
- **가동률 관리**: 파트원별 일 8h 기준 과부하🔴/적정🟢/여유🟡, 연차·반차 반영
- **반복 템플릿**: 주기별 TASK 자동 복제, 완료 결과(실제 공수·체크리스트)로 템플릿 학습
- **멀티파트**: 파트별 데이터·설정 분리, 상단에서 파트/사용자 전환 (프로토타입용)

## 저장

브라우저 localStorage에 저장됩니다. 설정 화면에서 JSON 내보내기/가져오기로 백업하세요.
서버 전환 시 `src/data/repository.ts`의 `Repository` 인터페이스 구현만 교체하면 됩니다.
```

- [ ] **Step 4: 최종 커밋**

```bash
git add -A
git commit -m "docs: README 및 통합 검증 마무리

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

## 계획 자체 검토 결과 (작성 시 수행)

- **스펙 커버리지**: §2 아키텍처→Task 1·7·8, §3 데이터 모델→Task 2, §4.1→Task 3, §4.2→Task 4, §4.3→Task 5, §4.4→Task 3(hasEffortVariance)+Task 10(완료 입력), §4.5→Task 6·8·14, §5.1→Task 11, §5.2→Task 12, §5.3→Task 13, §5.4→Task 14, §5.5→Task 15, §5.6→Task 10, §6 엣지(1·2·3: 도메인 Task 4·5 / 4·5·6·7: 스토어 Task 8 / 8: Task 8·9 / 9: validateTaskInput / 10: 롤업 자동 / 11: validateTaskInput), §7→각 Task의 TDD + Task 16 수동 시나리오.
- **의도된 단순화** (스펙 범위 내 해석): 상위 TASK의 `status`/`progress`/`estimatedHours` 저장 필드는 하위가 있으면 뷰 계산이 항상 우선하므로 무시된다(파생값 비저장 원칙). ONGOING 템플릿의 `[다음 주기 생성]`은 오늘 날짜(당일~당일)로 생성하며 같은 날 중복 생성은 DUPLICATE 처리 — 생성 후 날짜는 TASK 편집으로 조정.
- **타입 일관성**: `TaskView`·`TaskInput`·`GenResult`·`TaskModalState` 등 교차 참조 이름을 각 Task의 Interfaces 블록과 구현 코드에서 동일하게 사용했는지 확인함.
