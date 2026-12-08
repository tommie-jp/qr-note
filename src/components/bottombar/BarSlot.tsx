"use client";

import { type ReactNode, useCallback, useId, useRef } from "react";
import { CycleSlot } from "@/components/bottombar/CycleSlot";
import { SlotIcon } from "@/components/bottombar/SlotIcon";
import { SlotMenu } from "@/components/bottombar/SlotMenu";
import {
  BOTTOM_BAR_SLOT_CLASS,
  INLINE_SLOT_CLASS,
  SLOT_LABEL_CLASS,
  SLOT_MENU_ITEM_CLASS,
} from "@/components/ui";
import { useLongPress } from "@/components/item/row-actions/useLongPress";

// cookie を書くサーバーアクション。db.ts を巻き込まないよう prop で受ける
// (ItemList / BottomActionBar と同じ理由)
type SlotAction = (formData: FormData) => void | Promise<void>;

export interface BarSlotMenuItem<T extends string> {
  // 行の識別子 (種別)。**送る値とは別に持つ** — 並び順は選んである行だけ
  // 「方向を裏返した同じ種別」を送るので、行の同一性は value では決まらない
  key: string;
  // 押したときに送る値
  value: T;
  label: string;
  icon: ReactNode;
  checked: boolean;
  // ラベルだけでは何が起きるか判らない行の読み上げ
  ariaLabel?: string;
}

// メニューの下段に並べる入れ切りの項目 (表示の「出す項目」。docs/134 §3)。
// **送信しない普通の釦で、押してもメニューを閉じない** — 項目は続けて
// いくつも切り替えるのが普通で、1 つ押すたびに閉じると開き直す手間が増える
export interface BarSlotToggle {
  key: string;
  label: string;
  checked: boolean;
  // 押せないとき (画像表示の項目・ゴミ箱の日付)。理由は title で見せる
  disabled?: boolean;
  disabledReason?: string;
  onToggle: () => void;
}

interface BarSlotProps<T extends string> {
  action: SlotAction;
  // cookie 名。submit ボタンの name であり、CycleSlot が送信中の値を引く鍵でもある
  cookieName: string;
  current: T;
  nextOf: Record<T, T>;
  labelOf: Record<T, string>;
  iconOf: Record<T, ReactNode>;
  color: string;
  describe: (value: T) => string;
  // 何を選ぶメニューか (読み上げ用)
  menuLabel: string;
  items: readonly BarSlotMenuItem<T>[];
  // 下段の入れ切りの項目と、その節の名前 (読み上げ用)。無ければ出さない
  toggles?: readonly BarSlotToggle[];
  togglesLabel?: string;
  // フォームで持ち回す hidden (検索語など)。要らない画面では省く
  hidden?: ReactNode;
  // 開閉は**親が持つ**。バーの中で二枚同時に開かないようにするには、
  // どのスロットが開いているかを 1 つの state で持つしかない
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  // 置き場所。bar = 画面下端の等幅スロット、inline = 検索結果の見出し行に
  // 並ぶコンパクトな形 (docs/86 §4-11)。ボタンの見た目とメニューの開く向きが
  // 変わるだけで、循環・長押し・送信の配線はまったく同じ
  variant?: "bar" | "inline";
  // 同じ form に並べる別の釦 (並び順の向き。SortSlot)。**form を分けない** —
  // 同じ値を分け合う釦どうしは、片方の送信中にもう片方も送った先を先に
  // 見せたい (CycleSlot の useShownValue)。帯ではスロット 1 つぶんの幅を足す
  extra?: ReactNode;
}

// 長押しメニューの行頭に置く「いまこれ」の印 (docs/62-下部バー長押し計画.md §3)。
//
// 現在値でも枠や背景を塗らない。3 行のうち 1 行が塗られていると、それが
// 「選ばれている」ではなく「押せる主ボタン」に見える。選んでいない行にも
// 同じ幅を空けるのは、印の有無でラベルの左端がずれないようにするため
function MenuCheck({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden className="w-4 shrink-0 text-center text-blue-600">
      {checked ? "✓" : ""}
    </span>
  );
}

// 下部バーの 1 スロット (フォーム + 循環ボタン + 長押しメニュー)。
//
// 表示モードと並び順はどちらも「cookie に覚える値を 1 つのボタンで循環させ、
// 長押しでは循環を飛ばして直接選ぶ」という同じ形をしている。**その配線を
// ここ 1 か所に置く** — 送信を潰さずにメニューを閉じる順序 (closeAfterSubmit)
// も、開いているスロットの再タップを循環から外す振り分け (dismissOrCycle) も、
// 一度踏んだ落とし穴の上に建っているので、画面ごとに書き写すと必ずずれる
// (実際ゴミ箱にも同じバーを出すことになった。docs/67-ゴミ箱表示形式計画.md §4)。
//
// フォーム送信のままにしてあるのは JS 無効でも切り替わるから (CycleSlot 参照)。
export function BarSlot<T extends string>({
  action,
  cookieName,
  current,
  nextOf,
  labelOf,
  iconOf,
  color,
  describe,
  menuLabel,
  items,
  toggles,
  togglesLabel,
  hidden,
  open,
  onOpen,
  onClose,
  variant = "bar",
  extra,
}: BarSlotProps<T>) {
  const press = useLongPress(onOpen);
  // メニューを開いたボタン。SlotMenu が「外側の押下」からこの的を除くのに使う
  const buttonRef = useRef<HTMLButtonElement>(null);
  // 見出し行のメニューは body へ portal されて form の外に出るので、
  // 項目の submit ボタンを form 属性で結び直す
  const formId = useId();

  // メニューの行を選んだときの閉じ方。**その場で閉じてはいけない。**
  //
  // 行はフォームの submit ボタンで、送信はクリックの既定動作として
  // 後から走る。onClick で state を倒すと React はその場で再描画して
  // ボタンを DOM から外し、外れたボタンは form owner を失う。仕様上
  // form を持たない submit ボタンは何もしないので、**メニューで選んでも
  // 表示モードが変わらない**という形で出た (押した手応えだけがある)。
  // 0ms の setTimeout は「いまのタスクが終わってから」の意味で、
  // 送信が起動した後に閉じる。microtask では早すぎる — リスナーが
  // 返った時点で 1 度流れるので、既定動作より前に来てしまう
  const closeAfterSubmit = useCallback(() => {
    setTimeout(onClose, 0);
  }, [onClose]);

  // スロットを押したときの振り分け。**見る順番が要点**で、
  //
  //   1. 長押しを終えた指離し … 何もしない (メニューは開いたまま)
  //   2. 開いている間のタップ … 閉じるだけ。循環はさせない
  //   3. それ以外            … 今までどおり次の値へ循環 (送信を素通し)
  //
  // 1 を先に見ないと、メニューを出した指を離しただけでそれが 2 と見なされ、
  // 開いた瞬間に閉じる (長押しが効かないように見える)。
  // 2 が要るのは、開いたスロットをもう一度押すのが「メニューを引っ込めたい」
  // であって「次のモードにしたい」ではないから — 送信まで通すと、消すつもりの
  // タップで表示モードが 1 つ進む。閉じる的をボタン自身に持たせられるのは、
  // SlotMenu 側がこのボタンへの押下を「外側」から除いているため
  const dismissOrCycle = (event: React.MouseEvent) => {
    if (press.handlers.onClick(event)) {
      return;
    }
    if (open) {
      event.preventDefault();
      onClose();
    }
  };

  // flex-1 は帯のときだけ — 帯は等幅に割るための指定で、見出し行では
  // 逆に働く。あちらは器が中身なりの幅なので、flex-basis:0 を持ったまま
  // 親が詰まるとスロットが 0 幅へ潰れてボタンが器から溢れる。
  // extra のある帯は 2 スロットぶん (flex-[2]) を取り、中で等分する
  const formClass =
    variant === "bar" ? (extra ? "flex-[2]" : "flex-1") : "shrink-0";

  return (
    <form id={formId} action={action} className={`flex ${formClass}`}>
      {hidden}
      {/* relative … メニュー (absolute) の基準。extra を含めない器に置くので、
          帯のメニューは循環の釦の真上に開く (2 つの釦の真ん中に寄らない) */}
      <div className={`relative flex ${variant === "bar" ? "flex-1" : ""}`}>
      <CycleSlot
        cookieName={cookieName}
        current={current}
        nextOf={nextOf}
        labelOf={labelOf}
        iconOf={iconOf}
        color={color}
        describe={describe}
        slotClass={
          variant === "bar" ? BOTTOM_BAR_SLOT_CLASS : INLINE_SLOT_CLASS
        }
        // 見出し行だけラベルを削る (docs/86 §4-14)。下部バーは等幅の
        // スロットが 2〜5 個並ぶだけで、幅は器が保証するので削る必要がない
        labelClass={variant === "bar" ? undefined : SLOT_LABEL_CLASS}
        expanded={open}
        buttonRef={buttonRef}
        press={press}
        onClick={dismissOrCycle}
      />
      {/* メニューは**ボタンより後ろ**に置く。absolute なので見た目の
          位置は変わらないが、DOM の並びがそのままタブ順になるため、
          前に置くと開いた項目へ Shift+Tab でしか入れない */}
      {open && (
        <SlotMenu
          label={menuLabel}
          anchorRef={buttonRef}
          onClose={onClose}
          // 見出し行のスロットは画面の上側にあるので下向きに開く
          // (上へ開くと検索窓を覆う)
          side={variant === "bar" ? "top" : "bottom"}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="submit"
              form={formId}
              name={cookieName}
              value={item.value}
              role="menuitemradio"
              aria-checked={item.checked}
              aria-label={item.ariaLabel}
              onClick={closeAfterSubmit}
              className={SLOT_MENU_ITEM_CLASS}
            >
              <MenuCheck checked={item.checked} />
              <SlotIcon color={color}>{item.icon}</SlotIcon>
              {item.label}
            </button>
          ))}
          {toggles && toggles.length > 0 && (
            <MenuToggles label={togglesLabel} toggles={toggles} />
          )}
        </SlotMenu>
      )}
      </div>
      {/* メニューより後ろ … タブ順は 循環の釦 → (開いていれば) メニュー → extra */}
      {extra}
    </form>
  );
}

// メニューの下段 (入れ切りの項目)。区切り線で上段の選択肢と分ける
function MenuToggles({
  label,
  toggles,
}: {
  label?: string;
  toggles: readonly BarSlotToggle[];
}) {
  return (
    <div role="group" aria-label={label} className="border-t border-gray-200">
      {label && (
        <p aria-hidden className="px-3 pt-1.5 text-xs text-gray-500">
          {label}
        </p>
      )}
      {toggles.map((toggle) => (
        <button
          key={toggle.key}
          type="button"
          role="menuitemcheckbox"
          aria-checked={toggle.checked}
          disabled={toggle.disabled}
          title={toggle.disabled ? toggle.disabledReason : undefined}
          onClick={toggle.onToggle}
          className={`${SLOT_MENU_ITEM_CLASS} disabled:opacity-40 disabled:hover:bg-transparent`}
        >
          <MenuCheck checked={toggle.checked} />
          {toggle.label}
        </button>
      ))}
    </div>
  );
}
