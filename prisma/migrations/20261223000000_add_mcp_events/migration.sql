-- MCP の出来事の控え (docs/142-MCPの記録と遮断.md §2)。表を 1 つ足す。
--
-- 手で確かめた。`prisma migrate diff --from-schema <前> --to-schema <後> --script` で
-- 出した差分そのもので、CREATE だけを含む (既存の表・索引には触らない)。
-- prisma migrate dev に作らせると PGroonga の索引を DROP する差分が混ざることが
-- あるので、DROP が無いことを確かめてから置いた。適用後は psql の \di で
-- PGroonga の索引が残っていることを確かめる
--
-- アプリの役 (qr_app) の権限は、doDbRole.sh の ALTER DEFAULT PRIVILEGES で付く

-- CreateTable
CREATE TABLE "mcp_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "user_name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ok" BOOLEAN,
    "is_write" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT NOT NULL DEFAULT '',
    "client_name" TEXT,
    "grant_id" TEXT,
    "tool" TEXT,
    "item_id" TEXT,
    "detail" TEXT,
    "count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcp_events_last_at_idx" ON "mcp_events"("last_at");
