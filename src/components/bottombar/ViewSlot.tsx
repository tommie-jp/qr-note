"use client";

import type { ReactNode } from "react";
import { BarSlot, type BarSlotToggle } from "@/components/bottombar/BarSlot";
import {
  GridViewIcon,
  ImageViewIcon,
  ListViewIcon,
} from "@/components/icons";
import { cycleOf } from "@/lib/prefs/cycle";
import {
  ROW_FIELDS,
  ROW_FIELDS_COOKIE,
  serializeLayoutFields,
  toggleRowField,
  type ListDisplay,
  type RowField,
} from "@/lib/prefs/listDisplay";
import { VIEW_MODES, VIEW_MODE_COOKIE, type ViewMode } from "@/lib/prefs/viewMode";

// 表示は リスト → グリッド → 画像 の 3 値を 1 スロットで循環するトグル
// (docs/32 §3・docs/134 §3)。セグメントにはしない。ラベルには**現在の値**を
// 出す — ViewModeToggle がセグメントを選んだ理由 (いま何が選ばれているか
// 常に見える) は、現在値をラベルに出すことで保たれる (docs/31 §3-4)
const VIEW_LABEL: Record<ViewMode, string> = {
  list: "リスト",
  grid: "グリッド",
  image: "画像",
};

const VIEW_ICON: Record<ViewMode, ReactNode> = {
  list: <ListViewIcon />,
  grid: <GridViewIcon />,
  image: <ImageViewIcon />,
};

// 長押しメニューの下段 (行に出す項目)。並びは ROW_FIELDS
const FIELD_LABEL: Record<RowField, string> = {
  img: "画像",
  date: "日付",
  tags: "タグ",
  body: "本文",
};

// 循環の順とメニューの上下は同じ並び (VIEW_MODES) から作る。短いタップで
// 辿る順とメニューの並びが食い違うと、押す前に何が起きるか読めなくなる
const NEXT_VIEW_OF = cycleOf(VIEW_MODES);

const VIEW_COLOR = "text-emerald-600";

interface ViewSlotProps {
  // いま見せている表示 (送った先を重ねた後の値)
  display: ListDisplay;
  // レイアウトの釦のフォームの送り先 (prop で受ける理由は BarSlot)
  action: (formData: FormData) => void | Promise<void>;
  // 項目のチェックを押した (押した瞬間に描き替えて保存する。switchViewMode)
  onDisplayChange: (next: ListDisplay) => void;
  // 押せなくする項目 (ゴミ箱の日付。行の下に削除日時を出しているので)
  disabledFields?: readonly RowField[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  // 置き場所 (BarSlot と同じ)。既定は画面下端のバー
  variant?: "bar" | "inline";
}

// 項目のチェックの並び。画像表示は行を持たないので全部押せなくする
export function fieldToggles(
  display: ListDisplay,
  onDisplayChange: (next: ListDisplay) => void,
  disabledFields: readonly RowField[],
): BarSlotToggle[] {
  const { view, fields } = display;
  if (view === "image") {
    return ROW_FIELDS.map((field) => ({
      key: field,
      label: FIELD_LABEL[field],
      checked: false,
      disabled: true,
      disabledReason: "画像表示では使えません",
      onToggle: () => {},
    }));
  }
  return ROW_FIELDS.map((field) => ({
    key: field,
    label: FIELD_LABEL[field],
    checked: fields[view][field] && !disabledFields.includes(field),
    disabled: disabledFields.includes(field),
    disabledReason: "この画面では使えません",
    onToggle: () => onDisplayChange({ view, fields: toggleRowField(fields, view, field) }),
  }));
}

// 下部バーの「表示」スロット。**検索一覧とゴミ箱で同じ物を出す**
// (docs/67-ゴミ箱表示形式計画.md §4) ので、選択肢も色も配線もここに置く。
// 表示の cookie (view・fields) は path='/' の 1 組きりで、画面をまたいで
// 共有される — 「どう見たいか」は端末ごとの好みで、一覧の種類ごとに分ける物ではない。
//
// 上段はレイアウト (フォーム送信。JS が無くても切り替わる)、下段は行に出す
// 項目 (押しても閉じない)。レイアウトを送るときに項目が消えないよう、
// いまの項目を hidden で持ち回す (actions.ts の setViewModeAction が組で保存する)
export function ViewSlot({
  display,
  action,
  onDisplayChange,
  disabledFields = [],
  open,
  onOpen,
  onClose,
  variant,
}: ViewSlotProps) {
  const view = display.view;
  return (
    <BarSlot
      action={action}
      cookieName={VIEW_MODE_COOKIE}
      current={view}
      nextOf={NEXT_VIEW_OF}
      labelOf={VIEW_LABEL}
      iconOf={VIEW_ICON}
      color={VIEW_COLOR}
      describe={(mode) =>
        `表示: ${VIEW_LABEL[mode]} (押すと${VIEW_LABEL[NEXT_VIEW_OF[mode]]}に切替、長押しで一覧)`
      }
      menuLabel="表示"
      hidden={
        <input type="hidden" name={ROW_FIELDS_COOKIE} value={serializeLayoutFields(display.fields)} />
      }
      items={VIEW_MODES.map((mode) => ({
        key: mode,
        value: mode,
        label: VIEW_LABEL[mode],
        icon: VIEW_ICON[mode],
        checked: mode === view,
      }))}
      toggles={fieldToggles(display, onDisplayChange, disabledFields)}
      togglesLabel="出す項目"
      open={open}
      onOpen={onOpen}
      onClose={onClose}
      variant={variant}
    />
  );
}
