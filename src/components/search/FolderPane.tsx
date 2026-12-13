import Link from "next/link";
import type { ReactNode } from "react";
import { TrashIcon } from "@/components/icons";
import { PaneResizer } from "@/components/panes/PaneResizer";
import type { FolderTotals, TagCount } from "@/lib/items/read";
import { UNTAGGED_TOKEN } from "@/lib/search/types";
import { normalizeTag, tagSearchHref } from "@/lib/markdown/tags/tags";
import type { Sort } from "@/lib/validation";

interface FolderPaneProps {
  tags: TagCount[];
  // folderTags() で絞って見せなかったタグの数。黙って減らすと「タグが消えた」
  // ように見えるので、0 でなければ 1 行で断る (docs/118 §3)
  hiddenTags?: number;
  // 件数と登録パターンは DB を引く後追いの情報 ((search)/SearchFolders.tsx)。
  // **未指定でも骨組みは描く** — Suspense の fallback にタグだけの
  // ペインを出し、ペインの現れが遅れて一覧が横へ跳ねないようにするため
  // (globals.css の body:has がペインの有無で一覧の幅を変える)
  totals?: FolderTotals;
  trashCount?: number;
  // ☆ で登録した検索パターン (docs/59-検索候補計画.md §7)。スマート
  // フォルダーとしてそのまま並べる — ピン留めの仕組みを新設しない
  // (docs/86 §6)。登録・解除は従来どおり検索窓のドロップダウンで行う
  saved?: string[];
  // 現在の検索状態。どのフォルダーを開いているかはこの 2 つから導く
  // (URL が正・docs/11 §3。選択のための state は持たない)
  query: string;
  sort: Sort;
}

// タグ一覧の画面 (app/tags/page.tsx)
const TAG_LIST_PATH = "/tags";

// フォルダーの行き先。検索窓に同じ語を打ったのと同じ `q` 1 つだけの URL に
// する (tagSearchHref と同じ形)。buildSearchUrl を使わないのは意図的 —
// sort を載せず cookie に任せるのと、タグ押下の記録 (tagSearchQuery) が
// 「q 1 つだけの URL」を前提にしているため
function searchHref(query: string): string {
  return `/?q=${encodeURIComponent(query)}`;
}

function FolderRow({
  href,
  label,
  count,
  active,
}: {
  href: string;
  label: ReactNode;
  count?: number;
  active: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        // 先読みしない (docs/118 §5)。フォルダー行は約 34 本あり、表示モードを
        // 切り替えるたびに Router Cache が捨てられて先読みし直される (本番の PC
        // 3 ペインで切替 1 回に 39 本)。どの行も検索へのリンクで、押したときに
        // 取っても待ちは短い
        prefetch={false}
        aria-current={active ? "page" : undefined}
        // 行の高さは本文の 1 行ぶん (py-0.5 + text-sm の行送り ≒ 24px)。
        // 44px のタップ目標は取らない — このペインは xl 以上、つまり
        // ポインタで狙う画面にしか出ないので、指の的より一覧性を優先する。
        // 件数の左右は空けない (gap-0・pr-0。docs/86 §4-22) — 細いペインでも名前を 1 字でも多く見せる
        className={`flex items-center justify-between gap-0 rounded py-0.5 pr-0 pl-2 text-sm ${
          active
            ? "bg-blue-100 font-medium text-blue-800"
            : "text-gray-700 hover:bg-gray-100"
        }`}
      >
        <span className="flex min-w-0 items-center gap-1 truncate">{label}</span>
        {count !== undefined && (
          <span className="shrink-0 text-xs text-gray-400">{count}</span>
        )}
      </Link>
    </li>
  );
}

// 検索 3 ペインの左、仮想フォルダー (docs/86 §5)。
//
// フォルダーのテーブルは無い。**どの行もただの検索・並び順へのリンク**で、
// 押した結果は検索窓に同じ語を打ったのと完全に同じ (フォルダーは常に検索の
// エイリアス)。だからノートとの所属がずれる同期問題が構造的に起きない。
//
// **出すかどうかは構成が決める** (docs/86 §4-9)。3 ペインを選んだ端末では
// 幅に関係なく出る (サーバが showsFolderPane で描くかどうかを決めており、
// ここには「出す」と決まった場合しか来ない)。
// 幅 (--folder-pane-w) はプレビューペインの左端・カード一覧の広幅補正と
// 共有するので globals.css の変数で動かす。
export function FolderPane({
  tags,
  hiddenTags = 0,
  totals,
  trashCount = 0,
  saved = [],
  query,
  sort,
}: FolderPaneProps) {
  // タグ検索の判定は正規化して比べる (#ABC と #abc は同じタグ)
  const normalizedQuery = normalizeTag(query);
  // 「最近」= 空検索のアクセス順 (逆順も含む)。既定の並びは「すべて」
  const isRecent =
    query === "" && (sort === "accessed" || sort === "accessedAsc");

  return (
    <>
    {/* 右端の境界をドラッグして幅を変える (docs/86 §4-2)。ペインの外に
        置くのは、ペインが overflow-y-auto で中を送るため — 中に入れると
        帯が本文と一緒に上へ流れてしまう */}
    <PaneResizer kind="folder" />
    {/* 縦はヘッダー (--header-h) と下部バー (--bottom-bar-h) の間。どちらの
        帯とも場所を取り合わない。
        地色は**透かさない** — ペインは fixed で場所を取らないので、下には
        一覧が通っている。半透明にすると一覧の行がペイン越しに透けて読める
        (実機で判明)。器として不透明に塗り、一覧との境は枠線 1 本で示す。
        z-0 … 位置指定なので本文の上には出るが、下部バー (z-10) と
        ヘッダー (z-20) には譲る。テキストサイズを上げて帯が伸びた日に、
        ペインがボタンの上へかぶらないため */}
    <aside
      data-folder-pane
      aria-label="検索フォルダー"
      className="fixed top-[var(--header-h)] bottom-[var(--bottom-bar-h)] left-0 z-0 w-[var(--folder-pane-w)] overflow-y-auto bg-white pt-2 pr-[var(--pane-side-pad,1rem)] pb-4 pl-[max(var(--pane-side-pad,1rem),env(safe-area-inset-left))]"
    >
      <ul>
        <FolderRow
          href="/"
          label="すべて"
          count={totals?.total}
          active={query === "" && !isRecent}
        />
        <FolderRow href="/?sort=accessed" label="最近" active={isRecent} />
        <FolderRow
          href={searchHref(UNTAGGED_TOKEN)}
          label="未分類"
          count={totals?.untagged}
          active={normalizedQuery === UNTAGGED_TOKEN}
        />
        {/* ゴミ箱が空のときは出さない (ヘッダー脇のリンクと同じ判断) */}
        {trashCount > 0 && (
          <FolderRow
            href="/trash"
            label={
              <>
                <TrashIcon small />
                ゴミ箱
              </>
            }
            count={trashCount}
            active={false}
          />
        )}
      </ul>

      {/* ★ の付いた語は検索窓のドロップダウンと同じ物 (最近使った順)。
          タグ検索と重なる登録 (#npn だけ等) では両方の行に印が付くが、
          どちらも同じ検索を指しているので嘘にはならない */}
      {saved.length > 0 && (
        <>
          <h2 className="mt-3 px-2 text-xs font-medium text-gray-400">
            登録パターン
          </h2>
          <ul className="mt-0.5">
            {saved.map((q) => (
              <FolderRow
                key={q}
                href={searchHref(q)}
                label={`★ ${q}`}
                // タグ行と同じ正規化で比べる。生の一致だと、同じ検索に
                // 大小・全角違いで辿り着いたときだけ印が付かない
                active={normalizedQuery === normalizeTag(q)}
              />
            ))}
          </ul>
        </>
      )}

      {/* 見出しの右にタグ一覧 (/tags) への入口。ここに並ぶのは件数で絞った
          タグだけなので、全部を探す場所へ行けるようにする (docs/06 §8) */}
      <h2 className="mt-3 flex items-baseline justify-between px-2 text-xs font-medium text-gray-400">
        タグ
        <Link href={TAG_LIST_PATH} prefetch={false} className="text-blue-600 hover:underline">
          一覧
        </Link>
      </h2>
      <ul className="mt-0.5">
        {tags.map((t) => (
          <FolderRow
            key={t.tag}
            href={tagSearchHref(t.tag)}
            label={`#${t.tag}`}
            count={t.count}
            active={normalizedQuery === normalizeTag(`#${t.tag}`)}
          />
        ))}
      </ul>
      {hiddenTags > 0 && (
        <p className="mt-1 px-2 text-xs text-gray-400">
          ほか {hiddenTags} 件は
          <Link href={TAG_LIST_PATH} prefetch={false} className="text-blue-600 hover:underline">
            タグ一覧
          </Link>
          から
        </p>
      )}
    </aside>
    </>
  );
}

// 本体 (DB を引く SearchFolders) が届くまでの殻 (docs/118 §3-3)。
// 目的は「ペインの有無で一覧の幅が跳ねない」ことだけ (globals.css の
// body:has([data-folder-pane]))。以前は fallback にもタグ全件を描いていて、
// 同じ一覧が本体と合わせて 2 回描かれていた。幅と枠だけを同じにして中身は空
export function FolderPaneShell() {
  return (
    <>
      <PaneResizer kind="folder" />
      <aside
        data-folder-pane
        aria-label="検索フォルダー"
        className="fixed top-[var(--header-h)] bottom-[var(--bottom-bar-h)] left-0 z-0 w-[var(--folder-pane-w)] overflow-y-auto bg-white pt-2 pr-[var(--pane-side-pad,1rem)] pb-4 pl-[max(var(--pane-side-pad,1rem),env(safe-area-inset-left))]"
      />
    </>
  );
}
