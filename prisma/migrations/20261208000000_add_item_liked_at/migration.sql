-- いいね (docs/136-いいね計画.md)。null = なし、非 null = 付けた日時。
--
-- 手で書いた。prisma migrate dev に作らせると PGroonga の索引を DROP する差分が
-- 混ざることがある (20260715080225_add_circuit_svgs がそうだった)。
-- 既存の行は NULL (いいねなし) のまま。索引は張らない (schema.prisma の注)

-- AlterTable
ALTER TABLE "items" ADD COLUMN "liked_at" TIMESTAMP(3);
