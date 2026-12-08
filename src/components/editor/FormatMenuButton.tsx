"use client";

import { useRef, useState } from "react";
import { SlotMenu } from "@/components/bottombar/SlotMenu";
import { SLOT_MENU_ITEM_CLASS } from "@/components/ui";
import { FormatIcon } from "@/components/icons";
import {
  MARKER_COLORS,
  TEXT_COLORS,
  type TextStyle,
} from "@/lib/markdown/textColor";
import { textStyleAction, type FormatAction } from "./markdownFormat";

// 下部バーの「書式」ボタン (docs/70-編集ライブプレビュー計画.md §6)。
// 押すとメニューが開き、選んだ書式を本文の選択範囲に掛ける。
//
// **ボタン 1 つ + メニュー**にしたのは、帯が既に 10 個で満杯だから。
// 書式を 6 つ並べると、いま並んでいる挿入系のボタンがスクロールの奥へ
// 押しやられる。長押しではなくタップで開くのは、このボタン自身には
// 「押したときの既定の動作」が無いため (下部バーのスロットは短いタップで
// 値が循環するので、そちらは長押しに割り当ててある。docs/62 §2)。
//
// メニューの中身と閉じ方は下部バーの流儀をそのまま使う (SlotMenu)。
// 選んだあと即座に閉じてよい — BarSlot が閉じるのを遅らせているのは、
// 行がフォームの submit ボタンで送信が後から走るためで、ここは
// その場で CodeMirror に反映される普通のボタン。
//
// **overflow を持つ入れ物の中に置かないこと。** メニューは absolute で
// ボタンの上端より上へ開く。CSS の規定で overflow-x だけを auto にすると
// overflow-y も visible ではなくなるため、横スクロールの帯 (EditToolbar の
// ツール列) の中に置くとメニューが切り取られ、押しても何も出ないように
// 見える。これで一度実機で出ているので、置き場所を動かすときは注意。

interface FormatMenuItem {
  action: FormatAction;
  label: string;
  // 記法そのものを見せる。「太字」より `**` のほうが、掛かるものが判る
  sample: string;
}

// **2 段に分ける。** 上は選択範囲や行に掛ける付け外し、下は雛形の差し込み。
// 押したときの振る舞いが違う (下は押すたびに増える) ので、混ぜると
// 「もう一度押せば戻る」と思って二重に入れてしまう
const TOGGLE_ITEMS: readonly FormatMenuItem[] = [
  { action: "heading", label: "見出し", sample: "#" },
  { action: "bold", label: "太字", sample: "**" },
  { action: "bullet", label: "箇条書き", sample: "-" },
  { action: "task", label: "チェックボックス", sample: "- [ ]" },
  { action: "quote", label: "引用", sample: ">" },
  { action: "code", label: "コード", sample: "`" },
  { action: "math", label: "数式", sample: "$" },
  // 外部の画像・動画の URL を本文で表示する記法に包む・外す (docs/133 §4-3)
  { action: "embed", label: "URL を表示", sample: "![](url)" },
];

// 差し込むもの。**ライブプレビューが図として描けるもの**を並べる
// (docs/70 §7) — 表・別行の数式・図・回路図・問題。記法を覚えていなくても
// 骨組みが入るので、スマホでも書き始められる
const INSERT_ITEMS: readonly FormatMenuItem[] = [
  { action: "table", label: "表", sample: "| |" },
  { action: "mathBlock", label: "別行の数式", sample: "$$" },
  { action: "mermaid", label: "図", sample: "mermaid" },
  { action: "circuit", label: "回路図", sample: "circuitikz" },
  { action: "circuitYaml", label: "回路図 (YAML)", sample: "circuit" },
  { action: "breadboard", label: "ブレッドボード図", sample: "breadboard" },
  { action: "perfboard", label: "基板図", sample: "perfboard" },
  { action: "copper", label: "銅張り基板の寸法図", sample: "copper" },
  { action: "vna", label: "VNA の画面", sample: "vna" },
  { action: "scope", label: "オシロスコープの画面", sample: "scope" },
  { action: "spectrum", label: "スペクトラムの画面", sample: "spectrum" },
  { action: "graph", label: "グラフ", sample: "graph" },
  { action: "logic", label: "ロジックアナライザの画面", sample: "logic" },
  { action: "quiz", label: "問題", sample: "quiz" },
];

// メニューの 1 行。記法の見本とラベルを並べる
function MenuRow({
  item,
  onSelect,
}: {
  item: FormatMenuItem;
  onSelect: (action: FormatAction) => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => onSelect(item.action)}
      className={SLOT_MENU_ITEM_CLASS}
    >
      {/* 記法は等幅で桁を揃える。文字数が違う (`#` と `circuitikz`) ので、
          幅を決めておかないとラベルの左端が行ごとにずれる */}
      <span
        aria-hidden
        className="w-20 shrink-0 truncate font-mono text-xs text-gray-400"
      >
        {item.sample}
      </span>
      {item.label}
    </button>
  );
}

// 色を選ぶ 2 枚目 (docs/132-文字色計画.md §4)。「文字の色 ▶」「蛍光ペン ▶」を
// 押すと、メニューの中身がこれに入れ替わる。
//
// **入れ替えるだけで、メニューをもう 1 枚重ねない。** SlotMenu は 1 枚の
// 箱で、外側の押下で閉じる。横に 2 枚目を出すと、スマホの幅には収まらず、
// 2 枚目への押下を「外側」と見分ける仕掛けも要る。
type PalettePage = "color" | "marker";

const PALETTES: Record<
  PalettePage,
  { label: string; sample: string; styles: readonly TextStyle[]; clear: string }
> = {
  color: {
    label: "文字の色",
    sample: "{red:}",
    styles: TEXT_COLORS,
    clear: "色を外す",
  },
  marker: {
    label: "蛍光ペン",
    sample: "{bg-:}",
    styles: MARKER_COLORS,
    clear: "蛍光ペンを外す",
  },
};

const PALETTE_PAGES = Object.keys(PALETTES) as PalettePage[];

// 蛍光ペンの名前は「蛍光黄」。升の中では頭の「蛍光」を省く (全部に付くので)
const MARKER_JA_PREFIX = /^蛍光/;

// 升 1 つ。**見本の「あ」に本文と同じ class を掛ける** — 色の値をここに
// 写さずに済み、選ぶ前に実際の見え方が判る (蛍光ペンは地の色、文字の色は
// 字の色)。押せる大きさは他の行と同じ 44px
const PALETTE_CELL_CLASS =
  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded px-1 text-[0.625rem] leading-none text-gray-600 transition-colors hover:bg-gray-100 active:bg-gray-200";

function PaletteCell({
  style,
  onSelect,
}: {
  style: TextStyle;
  onSelect: (action: FormatAction) => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      // 読み上げは日本語の名前。英語の名前 (本文に入る綴り) は title で見せる
      aria-label={style.ja}
      title={style.key}
      onClick={() => onSelect(textStyleAction(style.key))}
      className={PALETTE_CELL_CLASS}
    >
      <span aria-hidden className={`text-base font-bold ${style.className}`}>
        あ
      </span>
      <span aria-hidden>{style.ja.replace(MARKER_JA_PREFIX, "")}</span>
    </button>
  );
}

export function TextStylePalette({
  page,
  onSelect,
  onBack,
}: {
  page: PalettePage;
  onSelect: (action: FormatAction) => void;
  onBack: () => void;
}) {
  const palette = PALETTES[page];
  return (
    <>
      <button
        type="button"
        role="menuitem"
        onClick={onBack}
        className={SLOT_MENU_ITEM_CLASS}
      >
        <span aria-hidden className="text-gray-400">
          ◀
        </span>
        {palette.label}
      </button>
      <hr aria-hidden className="my-1 border-gray-200" />
      {/* 4 列。24 色で 6 段、蛍光ペンは 2 段。色相の順に並ぶ (textColor.ts) */}
      <div className="grid grid-cols-4 gap-0.5 px-1">
        {palette.styles.map((style) => (
          <PaletteCell key={style.key} style={style} onSelect={onSelect} />
        ))}
      </div>
      <hr aria-hidden className="my-1 border-gray-200" />
      <button
        type="button"
        role="menuitem"
        onClick={() => onSelect(textStyleAction(null))}
        className={SLOT_MENU_ITEM_CLASS}
      >
        <span aria-hidden className="text-gray-400">
          ✕
        </span>
        {palette.clear}
      </button>
    </>
  );
}

interface FormatMenuButtonProps {
  onFormat: (action: FormatAction) => void;
  className: string;
}

export function FormatMenuButton({ onFormat, className }: FormatMenuButtonProps) {
  const [open, setOpen] = useState(false);
  // 色を選ぶ 2 枚目を出しているか。閉じたら必ず 1 枚目に戻す
  // (次に開いたとき、前に見ていた色の升目から始まると迷う)
  const [page, setPage] = useState<PalettePage | null>(null);
  // SlotMenu が「外側の押下」からこのボタンを除くのに使う
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    setPage(null);
  };

  const select = (action: FormatAction) => {
    close();
    onFormat(action);
  };

  return (
    // relative … メニュー (absolute) の基準。帯の項目は shrink-0 なので、
    // ここも縮ませない (縮むとメニューの中心がボタンからずれる)
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={className}
      >
        <span className="flex text-indigo-600">
          <FormatIcon />
        </span>
        書式
      </button>
      {/* メニューは**ボタンより後ろ**に置く。absolute なので見た目の位置は
          変わらないが、DOM の並びがそのままタブ順になるため、前に置くと
          開いた項目へ Shift+Tab でしか入れない (BarSlot と同じ) */}
      {open && (
        <SlotMenu
          label="書式"
          anchorRef={buttonRef}
          onClose={close}
          // ボタンの左端を軸に右へ開く。中心を軸にすると、帯の左寄りに
          // あるこのボタンでは画面の左外へはみ出して見本の記法が切れる
          align="start"
        >
          {page !== null ? (
            <TextStylePalette
              page={page}
              onSelect={select}
              onBack={() => setPage(null)}
            />
          ) : (
            <RootItems onSelect={select} onOpenPalette={setPage} />
          )}
        </SlotMenu>
      )}
    </div>
  );
}

// 1 枚目の中身。付け外し → 色 (2 枚目へ進む) → 差し込み、の 3 段
function RootItems({
  onSelect,
  onOpenPalette,
}: {
  onSelect: (action: FormatAction) => void;
  onOpenPalette: (page: PalettePage) => void;
}) {
  return (
    <>
      {TOGGLE_ITEMS.map((item) => (
        <MenuRow key={item.action} item={item} onSelect={onSelect} />
      ))}
      {/* 色と蛍光ペンは 2 枚目で選ぶ。押してもメニューは閉じない */}
      {PALETTE_PAGES.map((palettePage) => (
        <button
          key={palettePage}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          onClick={() => onOpenPalette(palettePage)}
          className={SLOT_MENU_ITEM_CLASS}
        >
          <span
            aria-hidden
            className="w-20 shrink-0 truncate font-mono text-xs text-gray-400"
          >
            {PALETTES[palettePage].sample}
          </span>
          {PALETTES[palettePage].label}
          <span aria-hidden className="ml-auto pl-2 text-gray-400">
            ▶
          </span>
        </button>
      ))}
      {/* 付け外しと差し込みの境目。見出しの文字は置かない — 3 段目の
          行が増えるだけで、記法の見本を見れば違いは判る */}
      <hr aria-hidden className="my-1 border-gray-200" />
      {INSERT_ITEMS.map((item) => (
        <MenuRow key={item.action} item={item} onSelect={onSelect} />
      ))}
    </>
  );
}
