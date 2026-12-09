"use client";

// ビューアが使い回す動画要素 (docs/117 §8-4・§8-11)。
//
// iOS Safari は、利用者の操作の中で play() (または load()) された要素の
// 再生の制限を外し、以後はその要素なら時計から再生しても許す。動画ごとに
// 要素を作ると、スライドショーが時計で送った先は毎回「操作なしの再生」に
// なって拒まれる。そこで要素を決めておき、利用者が押した瞬間 (画像・動画を
// 押して開いた・「スライドショー」・▶・Space) に許可を取っておく。
// ViewerVideo はこの要素を器へ差し込み、src・poster・muted だけを替えて使う。
//
// スライドショーで動画が続くとき、送ってから次の動画を読み始めると、
// 接続・先頭の解析・最初のバッファの分だけ poster の静止画が見える。そこで
// 要素を **表と裏の 2 つ**にし、表を流している間に裏へ次の動画を読ませておく
// (prepareStandby)。送った先の動画が裏のものなら表と裏を入れ替える
// (claimVideo)。許可は 2 つとも同じ操作の中で取る (unlockSharedVideo)。
// 裏は DOM に差さない (画面にも E2E の locator にも出さない)。
//
// 要素は最初に要るときに作る (サーバ描画では document が無い)
let shared: HTMLVideoElement | null = null;
let standby: HTMLVideoElement | null = null;

// タッチ端末 (iPhone・iPad) では OS のプレーヤーの操作を出さない。
// iOS Safari は再生が始まるたびに操作 (▶・15 秒戻し/送り) を数秒出し、その間
// 画面全体に暗い幕を掛ける。自動再生のたびに動画が暗く見えていた
// (2026-12-08 報告)。操作を出さない端末では、動画のタップで再生 / 一時停止を
// 切り替える (ViewerVideo)。PC はホバーしたときだけ出て暗くもならないので残す
function wantsNativeControls(): boolean {
  return !window.matchMedia?.("(pointer: coarse)").matches;
}

function createVideo(): HTMLVideoElement {
  const video = document.createElement("video");
  // 変わらない設定はここで 1 度だけ。playsinline は iOS で全画面の
  // プレーヤーへ飛ばないために必須 (VideoPlayer と同じ)
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  video.controls = wantsNativeControls();
  video.preload = "auto";
  video.setAttribute("aria-label", "ノートの動画");
  // 器いっぱいに contain で収める (ViewerImage と同じ置き方)
  video.className = "absolute inset-0 h-full w-full bg-black object-contain";
  return video;
}

// 表の要素 (いま出している・次に出す動画)
export function sharedVideo(): HTMLVideoElement {
  shared ??= createVideo();
  return shared;
}

function standbyVideo(): HTMLVideoElement {
  standby ??= createVideo();
  return standby;
}

// 動画を出すときに使う要素を受け取る。裏が src を読み込み済みなら表と裏を
// 入れ替えて、その要素を表として返す。前の表示の後片付け (src を外す) が
// 済んでから呼ぶこと — 入れ替えた古い表は、そのまま次の裏になる
export function claimVideo(src: string): HTMLVideoElement {
  const back = standbyVideo();
  if (back.getAttribute("src") === src) {
    const front = sharedVideo();
    // 音量はプレーヤーの好みとして持ち越す (要素が替わっても戻さない)
    back.volume = front.volume;
    standby = front;
    shared = back;
  }
  return sharedVideo();
}

// 裏に次の動画を読ませておく。表には触らない。消音にしておく (読むだけで
// 鳴らさない。出すときに ViewerVideo が音の設定を入れ直す)。
// 裏がいま出す動画 (showing) をまだ表に渡していなければ上書きしない
// (ViewerVideo の claimVideo より先に呼ばれても、読んだ分を捨てない)
export function prepareStandby(src: string, showing: string | null): void {
  const back = standbyVideo();
  const current = back.getAttribute("src");
  if (current === src || (current !== null && current === showing)) {
    return;
  }
  back.muted = true;
  back.src = src;
}

// 裏の読み込みを止める (スライドショーを止めた・閉じた・次が動画でない)
export function clearStandby(): void {
  if (standby === null || !standby.getAttribute("src")) {
    return;
  }
  standby.removeAttribute("src");
  standby.load();
}

// 開く・始める操作の中で許可を取る。**利用者の操作の処理の中から同期で
// 呼ぶこと** (await の後では効かない)。
//
// load() で許可を取る — 中身が入っていても鳴らさずに済む (play() だと、
// 止めてあった前の動画が一瞬鳴る)。中身が無いときは play() も呼ぶ
// (失敗するが、制限はその前に外れる)
export function unlockSharedVideo(): void {
  unlockVideo(sharedVideo());
  unlockStandby();
}

// 裏が次の動画を読んでいるときは触らない (load() で読み込みが頭から
// やり直しになる)。読ませるのはスライドショー中だけで、そこへ入る操作
// (開く・始める・▶) で空のうちに許可を取ってあるので、これで足りる
function unlockStandby(): void {
  if (!standbyVideo().getAttribute("src")) {
    unlockVideo(standbyVideo());
  }
}

function unlockVideo(video: HTMLVideoElement): void {
  const hasSource = Boolean(video.getAttribute("src"));
  video.load();
  if (!hasSource) {
    void video.play().catch(() => {
      // 中身が無い。許可を取るのが目的なので捨ててよい
    });
  }
}

// ▶・Space でスライドショーを始める・再開する操作の中で、いま出ている動画を
// その場で再生する。自動再生を拒まれて「タップで再生」で待っている動画も、
// この操作で流れ始める (許可もここで取れる)。動画を出していなければ
// unlockSharedVideo と同じく許可だけを取る。裏の許可もこの操作で取る
export function playSharedVideoNow(): void {
  const video = sharedVideo();
  if (!video.getAttribute("src")) {
    unlockSharedVideo();
    return;
  }
  unlockStandby();
  if (video.paused && !video.ended) {
    void video.play().catch(() => {
      // 拒まれたら ViewerVideo の「タップで再生」のまま待つ
    });
  }
}
