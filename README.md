# AI 스마트교차로 3D 시뮬레이터

가상 교차로·교통 수요·신호체계를 구성하고 ITS(보행신호 자동연장, 스마트교차로, AI 횡단보도) 적용 전후를 동일 난수 시드로 비교하는 웹 3D 시뮬레이터. 요구사항은 [spec.md](spec.md) 참고.

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · React Three Fiber · Prisma 7 (DB 미연동)

## 구조

```
src/sim/                 # 시뮬레이션 엔진 (UI 독립, 순수 TS)
  types.ts               # 상태·설정 타입, 엔진/KPI 버전
  config.ts              # 기본(데모) 시나리오, 입력 검증, 차종 특성
  geometry.ts            # 설정 → 차로·경로·횡단보도·도류화 구간 생성
  engine.ts              # 0.1초 고정 간격 엔진: IDM 차량추종, 4현시 신호, 보행자, ITS 3종, 위험 이벤트, KPI
  rng.ts                 # 시드 난수 (수요별 독립 스트림 → ITS 설정과 무관하게 동일 수요)
  engine.test.ts         # 재현성·신호 안전·연장 조건·개선율 테스트
src/components/sim/      # UI
  controller.ts          # 실행/일시정지/배속(결과 불변), UI 0.5초 갱신
  Scene3D.tsx            # 3D 렌더링 (엔진 상태만 표시)
  SettingsPanel / ITSPanel / Dashboard / ComparePanel
  storage.ts             # 프로젝트·시나리오·비교결과 저장 (현재 localStorage)
scripts/kpi-check.ts     # 기본 시나리오 ITS별 KPI 헤드리스 비교 (npx tsx scripts/kpi-check.ts)
```

참고 자료(data/, 전광판 시나리오 이미지·소개 PPT)는 용량 문제로 git에서 제외되어 있습니다.

## 시뮬레이터 개발

```bash
npm run dev    # http://localhost:3000
npm test       # 엔진 단위 테스트 (vitest)
```

## DB (Prisma, 현재 미사용)

```bash
npm install            # postinstall에서 prisma generate 자동 실행
cp .env.example .env   # DATABASE_URL 설정
npm run db:migrate     # DB 생성 + 마이그레이션 적용
npm run db:seed        # 샘플 데이터
npm run dev            # http://localhost:3000
```

## 스크립트

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 |
| `npm run build` / `npm start` | 프로덕션 빌드 / 실행 |
| `npm run lint` | ESLint |
| `npm run db:generate` | Prisma Client 생성 (`src/generated/prisma`) |
| `npm run db:migrate` | 스키마 변경 → 마이그레이션 생성/적용 |
| `npm run db:push` | 마이그레이션 없이 스키마를 DB에 바로 반영 (프로토타이핑용) |
| `npm run db:seed` | `prisma/seed.ts` 실행 |
| `npm run db:studio` | Prisma Studio (DB GUI) |
| `npm run db:reset` | DB 초기화 후 마이그레이션 + seed 재실행 |

## 구조

```
prisma/
  schema.prisma      # 데이터 모델
  seed.ts            # 시드 데이터
  migrations/
prisma.config.ts     # Prisma 설정 (DATABASE_URL, seed 명령)
src/
  app/               # App Router 페이지
  lib/prisma.ts      # PrismaClient 싱글톤 (better-sqlite3 adapter)
  generated/prisma/  # 생성된 Prisma Client (gitignore)
```

## 참고

- Prisma 7은 `migrate dev` 후 클라이언트를 자동 생성하지 않습니다. 스키마 변경 후 `npm run db:generate`를 실행하세요.
- Next.js 16은 `cacheComponents`가 켜져 있어, DB 조회 컴포넌트는 `await connection()` 후 `<Suspense>`로 감싸야 합니다 (`export const dynamic = "force-dynamic"` 사용 불가).
- 현재 앱 코드는 DB를 사용하지 않습니다. 로컬 SQLite(`dev.db`)는 Vercel 등 서버리스 배포 환경에서 동작하지 않으므로, 배포 시 DB를 쓰려면 호스팅 DB(Postgres 등)를 연결하고 `DATABASE_URL` 환경변수를 설정하세요.
- PostgreSQL로 바꾸려면 `schema.prisma`의 provider를 `postgresql`로, adapter를 `@prisma/adapter-pg`로 교체하세요.
