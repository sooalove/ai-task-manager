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
