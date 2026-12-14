-- 使い終わったリフレッシュトークンの印 (docs/138-MCP対応計画.md §3-4)。
-- 消さずに used_at を入れて残し、もう一度出されたら盗用と見て束ごと失効させる
-- (lib/oauth/refreshPolicy.ts)。
--
-- 20261214000000_add_oauth_tables を書き換えずに分けた。あちらを適用済みの DB が
-- あると、書き換えはチェックサムの不一致で migrate を止める。
--
-- 手で確かめた。`prisma migrate diff --from-schema <前> --to-schema <後> --script` で
-- 出した差分そのもので、列を 1 つ足すだけ (既存の表・索引には触らない。DROP は無い)

-- AlterTable
ALTER TABLE "oauth_tokens" ADD COLUMN     "used_at" TIMESTAMP(3);
