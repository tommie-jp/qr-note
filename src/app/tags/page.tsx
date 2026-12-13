import type { Metadata } from "next";
import Link from "next/link";
import { PageTransition } from "@/components/chrome/PageTransition";
import { TagListScreen } from "@/components/tags/TagListScreen";
import { ACTION_LINK_CLASS } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

// サイト名は付けない。root layout の title.template が付ける
export const metadata: Metadata = {
  title: "タグ一覧",
};

// タグ一覧 (docs/06-タグ計画.md §8)。全タグを件数つきで並べ、名前で絞り込む。
// 一覧は端末が GET /api/tags から引く。ここは門番と枠だけ (ゴミ箱と同じ形)。
//
// proxy.ts も未ログインの画面 GET を止めるが、それは楽観的な検査であって
// 唯一の砦にはしない (docs/18 §4)。ここでも requireUser() で確かめる。
export default async function TagsPage() {
  await requireUser();
  return (
    <PageTransition>
      <div className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h1 className="text-xl font-bold">タグ一覧</h1>
          <Link href="/" transitionTypes={["nav-back"]} className={ACTION_LINK_CLASS}>
            検索へ
          </Link>
        </div>
        <p className="text-gray-600">
          タグを押すと、そのタグの付いたノートを検索します。
        </p>
        <TagListScreen />
      </div>
    </PageTransition>
  );
}
