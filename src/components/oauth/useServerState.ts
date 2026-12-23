"use client";

import { useState } from "react";

// 画面で書き換えもするが、サーバが描き直して値を変えたらそちらに合わせる状態。
// 別の部品の操作 (緊急停止で受付が閉じる) を、開いたままの画面に反映する。
// useState に props を渡すだけだと、描き直しても初めの値のまま残る
export function useServerState<T>(value: T): [T, (next: T | ((current: T) => T)) => void] {
  const [state, setState] = useState({ from: value, current: value });
  // 描画中に自分の状態を直すのは React が認める形
  if (state.from !== value) {
    setState({ from: value, current: value });
  }
  const set = (next: T | ((current: T) => T)) =>
    setState((previous) => ({
      ...previous,
      current: typeof next === "function" ? (next as (current: T) => T)(previous.current) : next,
    }));
  return [state.from === value ? state.current : value, set];
}
