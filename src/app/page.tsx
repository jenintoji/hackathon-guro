import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Hackathon Starter</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Next.js · TypeScript · Tailwind CSS · Prisma (SQLite)
        </p>
      </header>

      <Suspense fallback={<p className="text-zinc-500">Loading...</p>}>
        <UserList />
      </Suspense>
    </main>
  );
}

// 요청 시점에 DB를 조회하는 동적 컴포넌트
async function UserList() {
  await connection();
  const users = await prisma.user.findMany({
    include: { posts: true },
    orderBy: { createdAt: "desc" },
  });

  return (
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold">Users ({users.length})</h2>
        {users.length === 0 ? (
          <p className="text-zinc-500">
            데이터가 없습니다. <code className="font-mono">npm run db:seed</code> 를 실행해 보세요.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {users.map((user) => (
              <li
                key={user.id}
                className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
              >
                <p className="font-medium">
                  {user.name ?? "(no name)"}{" "}
                  <span className="text-sm text-zinc-500">{user.email}</span>
                </p>
                <ul className="mt-2 list-disc pl-5 text-sm text-zinc-600 dark:text-zinc-400">
                  {user.posts.map((post) => (
                    <li key={post.id}>
                      {post.title} {post.published ? "" : "(draft)"}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
  );
}
