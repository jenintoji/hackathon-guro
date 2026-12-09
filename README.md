# Hackathon Starter

Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · Prisma 7 (SQLite)

## 시작하기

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
