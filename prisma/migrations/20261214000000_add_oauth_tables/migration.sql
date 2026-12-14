-- MCP の OAuth (docs/138-MCP対応計画.md §3)。クライアントとトークンの表を足す。
--
-- 手で確かめた。`prisma migrate diff --from-schema <前> --to-schema <後> --script` で
-- 出した差分そのもので、CREATE だけを含む (既存の表・索引には触らない)。
-- prisma migrate dev に作らせると PGroonga の索引を DROP する差分が混ざることが
-- ある (20260715080225_add_circuit_svgs がそうだった) ので、DROP が無いことを
-- 確かめてから置いた。適用後は psql の \di で PGroonga の索引が残っていること
-- を確かめる (docs/138 §6)

-- CreateTable
CREATE TABLE "oauth_clients" (
    "client_id" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "redirect_uris" TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_clients_pkey" PRIMARY KEY ("client_id")
);

-- CreateTable
CREATE TABLE "oauth_tokens" (
    "token_hash" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "grant_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "oauth_tokens_pkey" PRIMARY KEY ("token_hash")
);

-- CreateIndex
CREATE INDEX "oauth_tokens_expires_at_idx" ON "oauth_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "oauth_tokens_grant_id_idx" ON "oauth_tokens"("grant_id");

