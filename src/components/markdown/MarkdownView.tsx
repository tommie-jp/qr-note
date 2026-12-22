import { useMemo, type ReactNode } from "react";
import type { Element } from "hast";
import type { PluggableList } from "unified";
import type { Components } from "hast-util-to-jsx-runtime";
import { markdownTree, renderMarkdownTree, type MarkdownRecipe } from "./markdownTree";
import rehypeSlug from "rehype-slug";
import { remarkAnswerSpoiler } from "./plugins/remarkAnswerSpoiler";
import { remarkTagLinks } from "./plugins/remarkTagLinks";
import { CodeBlock } from "./CodeBlock";
import { rehypeAnswerTts } from "./plugins/rehypeAnswerTts";
import { rehypeTaskLines, TASK_LINE_PROPERTY } from "./plugins/rehypeTaskLines";
import { TaskCheckbox, type ToggleTaskHandler } from "./TaskCheckbox";
import { attachmentIndexOf } from "@/lib/markdown/dataAttachments";
import { BoardDiagram } from "./BoardDiagram";
import { MermaidDiagram } from "./MermaidDiagram";
import { CircuitDiagram } from "./CircuitDiagram";
import { QuizFence } from "../quiz/QuizFence";
import {
  BASE_REHYPE_PLUGINS,
  NOTE_REMARK_PLUGINS,
  blockquoteWithAlert,
  spanWithAnswer,
  linkWithTarget,
  type MarkdownComponentProps,
  readFence,
  REMARK_REHYPE_OPTIONS,
  urlTransform,
} from "./markdownPipeline";
import { ZoomableImage } from "./ZoomableImage";
import { ExternalAudio, ExternalLink, ExternalVideo } from "./ExternalMedia";
import { ExternalAuto, XPostEmbed } from "./ExternalEmbeds";
import { PdfLink } from "../pdf/PdfLink";
import { AudioPlayer } from "../audio/AudioPlayer";
import { VideoPlayer } from "../video/VideoPlayer";
import { TextLink } from "../text/TextLink";
import { SecretBlock } from "../secret/SecretBlock";
import { BOX_CLASS } from "../ui";
import { parseAltWidth } from "@/lib/images/altWidth";
import { classifyImgSrc, type ImgSrcKind } from "@/lib/images/imgSrcKind";
import { hasImageExtension, isExternalSrc, isInsecureSrc } from "@/lib/images/externalSrc";
import { xPostRef } from "@/lib/external/xPostUrl";
import { DEFAULT_SECRET_LABEL } from "@/lib/secret/secrets";
import {
  HEALTH_LANG,
  MATRIX_LANG,
  MERMAID_LANG,
  QUIZ_LANG,
  circuitKey,
  isBoardLang,
  isCircuitLang,
} from "@/lib/markdown/fenceLanguages";
import type { PendingCircuitMap } from "@/lib/circuit/types";
import type { HealthMap } from "@/lib/health/healthData";
import type { MatrixMap } from "@/lib/matrix/matrixData";
import { HealthChart } from "@/components/health/HealthChart";
import type { RecordHealthHandler } from "@/components/health/HealthRecordForm";
import { MatrixTable } from "@/components/matrix/MatrixTable";
import "katex/dist/katex.min.css";

interface MarkdownViewProps {
  markdown: string;
  // ```circuitikz の描画結果 (planCircuits / renderCircuits の戻り値)。
  // TeX の描画は非同期なのにこのコンポーネントは同期に描くため、
  // ページ側で始めた描画をここへ渡す。渡さなければ回路図フェンスは
  // ただのコードブロックとして表示される。
  //
  // **描き上がっていない約束も受け取る** (docs/85-回路図表示待ち計画.md §3)。
  // 待つのは CircuitDiagram の中の Suspense で、本文の他の部分は先に出る
  circuits?: PendingCircuitMap;
  // ```matrix の集計結果 (buildMatrices の戻り値)。circuits と同じ作法で、
  // 非同期の集計はページ側で済ませてから渡す。
  //
  // **渡さなければ表は出ない** (コードブロックのまま) のが安全側の既定。
  // 表の中身はそのノートの外 — 非公開ノートの番号・タイトル・学習状況 —
  // から作られるので、未ログインの公開ビューでは決して渡さない
  // (docs/77-進捗マトリックス計画.md §6)。渡し忘れても漏れないよう、
  // buildMatrices 自身も requireUser() で守っている
  matrices?: MatrixMap;
  // ```health の集計結果 (buildHealthCharts の戻り値)。matrices と同じ作法。
  //
  // **渡さなければグラフは出ない** (コードブロックのまま) のが安全側の既定。
  // 線の元になる数値はそのノートの外 — 体重・体温のような、公開したノートに
  // 書いた覚えのない数字 — から集まるので、未ログインの公開ビューでは決して
  // 渡さない (docs/83-健康管理フェンス計画.md §8)。渡し忘れても漏れないよう、
  // buildHealthCharts 自身も requireUser() で守っている
  health?: HealthMap;
  // 本文中の #タグ を検索リンクにするか (docs/22-ノート公開計画.md §4)。
  // 公開ビューでは false にする — 飛び先のタグ検索は未ログインに閉じており、
  // 押すと「ログインが必要です」に化けるため。false でも #タグ の文字は残る
  // (本文の一部なので消さない。リンクにしないだけ)
  linkTags?: boolean;
  // 画像の拡大表示に 90° 回転ボタンを出すか (docs/49-画像回転計画.md §2)。
  // ノート閲覧 (ItemView) からのみ true。回転は保存を伴うので、未ログインの
  // 公開ビュー・docs ページでは出さない (既定 false)
  allowRotate?: boolean;
  // シークレット断片の展開表示に「編集」を出すか
  // (docs/52-シークレット編集導線計画.md §2)。allowRotate と同じ作法で
  // ノート閲覧 (ItemView) からのみ true — 保存を伴うので、未ログインの
  // 公開ビュー・印刷・docs ページでは出さない (既定 false)
  allowSecretEdit?: boolean;
  // 開いたシークレット断片に「削除」を出すノート (本文の参照を抜く先。docs/141)。
  // allowSecretEdit と一緒に渡す。ゴミ箱のノートには渡さない
  secretItemId?: string;
  // Blob URL がどの種別かの対応表 (docs/53-シークレット挿入拡張計画.md §5)。
  //
  // 音声・動画・PDF の描き分けは URL の拡張子で行っているが、シークレット断片の
  // 中の媒体は**復号したバイト列の Blob URL** で、拡張子を持たない。URL に
  // 細工をする (`#x.mp3` を足す) のは行儀が悪いので、種別を明示的に渡す。
  // 非同期に用意した結果を呼び出し側から渡すのは circuits と同じ作法
  blobKinds?: ReadonlyMap<string, "image" | "audio" | "video">;
  // タスクリスト (`- [ ]`) のチェックボックスを押したときの保存処理
  // (docs/55-チェックボックス操作計画.md §5)。省略すると押せないまま
  // (GFM 既定の disabled な表示)。
  //
  // allowRotate のような「許可の真偽値」ではなく処理そのものを受けるのは、
  // このコンポーネントに「どのノートか」を持ち込まないため — ここは本文の
  // 描き方だけを知っていればよい。渡すのはノート閲覧 (ItemView) だけで、
  // 押すと保存が走るので公開ビュー・印刷・docs ページでは渡さない。
  // **シークレット断片の中でも渡さない** (断片は独立に描かれるので行番号が
  // メモ本文と一致しない)
  onToggleTask?: ToggleTaskHandler;
  // ```health の記録欄からの保存 (docs/83 §7)。省略すると記録欄が出ない。
  // onToggleTask と同じ理由で処理そのものを受ける (どのノートかを持ち込まない)
  onRecordHealth?: RecordHealthHandler;
  // 見出しに id を振って、目次から `#見出し` で飛べるようにするか。既定は false。
  //
  // **ノート本文では決して true にしない。** sanitizeSchema が
  // `clobberPrefix: ""` を置けている根拠は「本文から任意の id は書けず、
  // id を作るのは remark-rehype (脚注) と KaTeX だけ」という不変条件で
  // (components/markdown/markdownPipeline.tsx)、見出しから id を作るとこれが崩れる。
  // 脚注そのものは `user-content-` 付きなので当たりにくいが、脚注の塊に付く
  // `id="footnote-label"` は前置きなしで出ており、その語を見出しに書いた
  // ノートは aria-describedby の指し先を乗っ取れる。true にしてよいのは
  // リポジトリ管理の md を出す画面 (記法ヘルプ) だけ
  headingAnchors?: boolean;
  // 描いているのが本文の切れ端のとき、チェックボックスに刻む行番号へ足す数
  // (ページ 2 枚目以降。docs/74-ページ計画.md §4)。既定の 0 = 本文まるごと。
  //
  // シークレット断片が onToggleTask を渡さないのと同じ問題への、別の答え —
  // 断片は本文のどこから来たか判らないので押せなくするしかないが、ページは
  // 本文の切れ端で開始行が判るので、足せば押せるままにできる
  lineOffset?: number;
}

// 本文を描く画面ごとに変わる「何を描けるか・押せるか」の一式。ノート本文
// (NoteBody) はこれをページごとの MarkdownView へまとめて素通しする。
// context にしないのは、MarkdownView がサーバー (ItemView・PublicItemView) からも
// 描かれるため (docs/93-リファクタリング計画.md §5-6)。各項目の意味は上の props に書く
export type MarkdownViewOptions = Pick<
  MarkdownViewProps,
  | "circuits"
  | "matrices"
  | "health"
  | "linkTags"
  | "allowRotate"
  | "allowSecretEdit"
  | "secretItemId"
  | "onToggleTask"
  | "onRecordHealth"
>;

// 描画のたびに変わりうる材料 (docs/123 §12-9)。
//
// **部品 (pre / img / input) は MarkdownView 1 つにつき 1 度だけ作り、材料は
// この入れ物から読む。** 以前は材料を閉じ込めた関数を描画のたびに作っていた。
// React は関数の同一性で部品の種類を見るので、控えの取り直しや描画材料が届く
// たびに本文の画像・図・チェックボックスが丸ごと外されて付け直され、iPhone の
// キャリア回線では応答が届くたびにノートが「再表示」して見えた
interface RenderData {
  circuits: PendingCircuitMap;
  matrices: MatrixMap;
  health: HealthMap;
  onRecordHealth: RecordHealthHandler | undefined;
  attachments: ReadonlyMap<string, string>;
  allowRotate: boolean;
  allowSecretEdit: boolean;
  secretItemId: string | undefined;
  blobKinds: ReadonlyMap<string, "image" | "audio" | "video">;
  onToggleTask: ToggleTaskHandler | undefined;
}

// 入れ物。親 (MarkdownView) が描画のたびに current を差し替え、部品は描く
// ときに読む。部品は親と同じ描画の中で描かれるので、読む値は常に今の材料
interface RenderDataHolder {
  current: RenderData;
}

// フェンスコードの中身 (pre > code) が mermaid / circuitikz なら図に、
// quiz なら問題カードに差し替え、それ以外はコピーボタン付きのコードブロックに
// する (docs/54 §1、docs/58-CBT問題集計画.md §1)
function preOrDiagram(holder: RenderDataHolder) {
  return function PreOrDiagram({
    node: _node,
    children,
    ...props
  }: MarkdownComponentProps<"pre">) {
    const { circuits, matrices, health, onRecordHealth, attachments } = holder.current;
    const fence = readFence(children);
    if (fence === null) {
      return <pre {...props}>{children}</pre>;
    }

    if (fence.lang === MERMAID_LANG) {
      return <MermaidDiagram code={fence.code} />;
    }

    // 実体配線図も mermaid と同じくブラウザで描く (docs/97)。渡すものが無いのは
    // **図が本文だけで決まる**ため — TeX も DB の控えも要らないので、
    // 公開ビューでもオフラインでも同じように出る
    if (isBoardLang(fence.lang)) {
      return (
        <BoardDiagram
          lang={fence.lang}
          code={fence.code}
          attachments={attachments}
        />
      );
    }

    // 図と違い描画に外部ライブラリも事前処理も要らない (中身は本文だけで
    // 完結する) ので、渡されるものは無く、ここで解いてそのまま描く
    if (fence.lang === QUIZ_LANG) {
      return <QuizFence code={fence.code} />;
    }

    // 描画済みの結果が無いフェンス (circuits を渡していないページ) は
    // コードブロックのまま表示する。
    //
    // 回路フェンスは 2 つ (素の TeX / YAML)。**引く鍵に言語を混ぜる** —
    // 同じ本文が両方で書かれても別の図なので、本文だけで引くと
    // 片方の図がもう片方の場所に出る (docs/91)
    if (isCircuitLang(fence.lang)) {
      const circuit = circuits.get(circuitKey(fence.lang, fence.code));
      if (circuit) {
        return <CircuitDiagram result={circuit} code={fence.code} />;
      }
    }

    // 同上。集計結果を渡していない画面 (公開ビュー・docs ページ) では
    // コードブロックのまま出る — フェンスの中身は本文そのものなので、
    // そこに新しく漏れるものはない (docs/77 §6)
    if (fence.lang === MATRIX_LANG) {
      const matrix = matrices.get(fence.code);
      if (matrix) {
        return <MatrixTable result={matrix} code={fence.code} />;
      }
    }

    // 同上 (docs/83 §8)
    if (fence.lang === HEALTH_LANG) {
      const chart = health.get(fence.code);
      if (chart) {
        return (
          <HealthChart
            result={chart}
            code={fence.code}
            onRecord={onRecordHealth}
          />
        );
      }
    }

    // 図はコピーしても意味のある文字にならないので、ここまで来たものだけ。
    // 中身は CodeBlock が描いた <pre> から読むので渡さない (二重に送らない)
    return <CodeBlock {...props}>{children}</CodeBlock>;
  };
}

// 外部 URL の画像記法 (docs/133-外部メディア表示計画.md §3) を振り分ける。
// 自前の添付用の部品 (poster・共有・ページ内ビューア) は外部 URL では働かないので、
// 動画・音声は外部用の部品に、PDF・テキストはただのリンクにする。
// http: は CSP で読めないので種類を問わずリンク。
// **画像の拡張子を持つ URL は null を返して ZoomableImage に任せる** — 拡大表示は
// そのまま使え、外部画像の扱い (参照元・釦・読めなかったとき) はあちらが持つ。
// X の投稿は実体の URL をサーバーに引かせ、拡張子の無い URL はブラウザに
// 画像 → 動画 → 音声の順で読ませて形式を決める (§9)
function externalElement(
  kind: ImgSrcKind["kind"],
  src: string,
  alt: string | undefined,
): ReactNode | null {
  const { label, width } = parseAltWidth(alt);
  if (isInsecureSrc(src)) {
    return <ExternalLink href={src} label={label} />;
  }
  if (!isExternalSrc(src) || kind === "secret") {
    return null;
  }
  const post = xPostRef(src);
  if (post !== null) {
    return <XPostEmbed src={src} postRef={post} label={label} width={width} />;
  }
  if (kind === "image") {
    return hasImageExtension(src) ? null : (
      <ExternalAuto src={src} label={label} width={width} />
    );
  }
  if (kind === "video") {
    return <ExternalVideo src={src} label={label} width={width} />;
  }
  if (kind === "audio") {
    return <ExternalAudio src={src} label={alt ?? ""} />;
  }
  return <ExternalLink href={src} label={alt} />;
}

// 画像記法の src を種別ごとの部品に振り分ける。判定順は classifyImgSrc
// (components/markdown/markdownPipeline.tsx) に一本化 — 一覧のプレビュー (NotePreviewThumb の
// previewImg) も同じ判定で描くので、順や種類はここでいじらない。
// 画像はクリックで拡大できるよう ZoomableImage で描画し、alt 末尾の
// 幅記法 (parseAltWidth) を表示幅にする。**幅記法を読むのは画像と動画だけ** —
// 音声・PDF・テキスト・シークレットは alt をラベルとして丸ごと使う
// (`![仕様書|80].pdf` のような紛らわしいファイル名を勝手に削らない。
// docs/73-動画幅指定計画.md §3)。
// allowRotate なら拡大表示に 90° 回転ボタンを出す (docs/49-画像回転計画.md)
function imgRenderer(holder: RenderDataHolder) {
  return function ImgWithWidth({
    node: _node,
    alt,
    ...props
  }: MarkdownComponentProps<"img">) {
    const { allowRotate, allowSecretEdit, secretItemId, blobKinds } = holder.current;
    const src = typeof props.src === "string" ? props.src : "";
    const cls = classifyImgSrc(src);
    // シークレット断片 (docs/51-部分暗号化計画.md §3) は**いちばん先** —
    // 中身は暗号文なので、下の <img> に落ちると必ず割れた画像になる。
    // alt がラベル、URL が断片の名前で、どちらも平文のまま本文に残る
    if (cls.kind === "secret") {
      // **key に名前を使う。** 上の内容を削除すると下の段落が同じ位置に詰まり、key が
      // 無いと部品が使い回されて、下の枠に消した内容の平文が残る (docs/141)
      return (
        <SecretBlock
          key={cls.name}
          name={cls.name}
          label={alt || DEFAULT_SECRET_LABEL}
          allowEdit={allowSecretEdit}
          itemId={secretItemId}
        />
      );
    }
    // 復号済みの媒体 (Blob URL)。拡張子が無い (classifyImgSrc は image に
    // 畳む) ので対応表で振り分ける
    const blobKind = blobKinds.get(src);
    if (blobKind === "audio") {
      return <AudioPlayer src={src} label={alt || "audio"} />;
    }
    if (blobKind === "video") {
      const { label, width } = parseAltWidth(alt);
      return <VideoPlayer src={src} label={label || "video"} width={width} />;
    }
    const external = externalElement(cls.kind, src, alt);
    if (external !== null) {
      return external;
    }
    if (cls.kind === "audio") {
      // 音声プレイヤー + 共有ボタン。<audio> は iOS の長押し共有が効かないので、
      // 自前で共有の口を持つ (AudioPlayer.tsx の冒頭に経緯)
      return <AudioPlayer src={src} label={alt || "audio"} />;
    }
    if (cls.kind === "video") {
      // 動画プレイヤー + 共有ボタン (VideoPlayer.tsx)。poster に ?thumb=1 を渡す。
      // 画像と同じ幅記法が効く (docs/73-動画幅指定計画.md)。剥がしたラベルは
      // 共有・保存のファイル名になるので、幅を混ぜたまま渡さない
      const { label, width } = parseAltWidth(alt);
      return <VideoPlayer src={src} label={label || "video"} width={width} />;
    }
    if (cls.kind === "pdf") {
      // alt には挿入時のファイル名が入る (lib/editor/attachmentKinds.ts の attachmentAltText)。
      // 押すとページ内のモーダルで開く (画面遷移しないので standalone PWA でも
      // 確実にノートへ戻れる。PdfLink.tsx の冒頭に経緯)
      return <PdfLink href={src} label={alt || "PDF"} />;
    }
    if (cls.kind === "text") {
      // PDF と同じ扱い。中身は解釈せず、そのままの文字として見せる
      return <TextLink href={src} label={alt || "テキスト"} />;
    }
    const { label, width } = parseAltWidth(alt);
    if (width !== null) {
      return (
        <ZoomableImage
          {...props}
          alt={label}
          width={width}
          allowRotate={allowRotate}
        />
      );
    }
    return <ZoomableImage {...props} alt={alt} allowRotate={allowRotate} />;
  };
}

// prose-sm が <p> に付ける上下の余白 (16px / 14px。@tailwindcss/typography の sm)。
// 段落を <div> で出すときに同じ見た目を保つために付ける
const PARAGRAPH_MARGIN_CLASS = "my-[1.1428571em]";

// 段落の直下にシークレット断片 (画像記法) があるか
function hasSecretChild(node: unknown): boolean {
  const children = (node as Element | undefined)?.children ?? [];
  return children.some(
    (child) =>
      child.type === "element" &&
      child.tagName === "img" &&
      typeof child.properties?.src === "string" &&
      classifyImgSrc(child.properties.src).kind === "secret",
  );
}

// シークレット断片を含む段落だけ <div> で出す。断片の記法は画像記法なので
// 段落の中に入るが、開いた中身は MarkdownView (<div> と <p>) で描かれ、
// <p> の中には置けない (React が開発時に入れ子の警告を出す)
function paragraphOrDiv({ node, ref: _ref, ...props }: MarkdownComponentProps<"p">) {
  if (!hasSecretChild(node)) {
    return <p {...props} />;
  }
  const className = [PARAGRAPH_MARGIN_CLASS, props.className]
    .filter(Boolean)
    .join(" ");
  return <div {...props} className={className} />;
}

// rehypeTaskLines が刻んだ行番号を hast ノードから読む (docs/55 §2)。
// 刻まれていない = タスクリストのチェックボックスではない
function taskLineOf(node: unknown): number | null {
  const value = (node as Element | undefined)?.properties?.[TASK_LINE_PROPERTY];
  return typeof value === "number" ? value : null;
}

// GFM のチェックボックスを押せるものに差し替える (docs/55-チェックボックス操作計画.md)。
// サニタイズは input へ disabled を必ず付け直すため、スキーマを緩めても押せる
// ようにはならない。**サニタイズの後に React が自前で組み立てる**この差し替えが
// 正攻法 (img / a / pre と同じ手)。
//
// 出し分けはここ 1 か所に寄せる — onToggleTask を渡されない画面では GFM 既定の
// disabled な input をそのまま描く。呼ぶ側で components ごと出し入れすると、
// 出し分けの条件が 2 か所に増えて片方だけ直す事故が起きる (imgRenderer が
// allowRotate を内側で見ているのと同じ作法)
function taskCheckboxRenderer(holder: RenderDataHolder) {
  return function TaskCheckboxInput({
    node,
    ...props
  }: MarkdownComponentProps<"input">) {
    const { onToggleTask } = holder.current;
    const line = taskLineOf(node);
    if (onToggleTask === undefined || props.type !== "checkbox" || line === null) {
      return <input {...props} />;
    }
    return (
      <TaskCheckbox
        line={line}
        initialChecked={props.checked === true}
        onToggle={onToggleTask}
      />
    );
  };
}

// prose の既定に対する手直し。
// - タスク項目の中黒は落とす。チェックボックスと二重の目印になって読みにくい
//   (字下げは残して他の箇条書きと行頭を揃える)
// - タスク項目の段落の外側の余白を落とす (docs/55-チェックボックス操作計画.md §8)。
//   **項目の間に空行を 1 つでも置くとリスト全体が loose 扱いになり**、各項目の
//   中身が <p> で包まれて prose の段落余白 (1.14em ≒ 16px) が付く。空行なしの
//   4px と並ぶと同じノートの中で行間が食い違うので、外側だけ 0 にして揃える。
//   :first-child / :last-child に絞るのが要点 — 素の p を全部 0 にすると、
//   1 項目に段落を 2 つ書いたときに段落どうしまでくっつく
// - 脚注の塊 (section.footnotes) の上に区切り線を引く。見出し「脚注」は
//   remark-rehype が sr-only で置くので画面には出ず、線がないと本文の続きに
//   見える (docs/54-markdown表示拡張計画.md §3)
const PROSE_TWEAKS =
  "[&_li.task-list-item]:list-none [&_li.task-list-item>p:first-child]:mt-0 [&_li.task-list-item>p:last-child]:mb-0 [&_.footnotes]:mt-6 [&_.footnotes]:border-t [&_.footnotes]:border-gray-300 [&_.footnotes]:pt-2";

// ノート本文のプラグイン列 (docs/123 §11-4)。鍵は組み合わせを決める 3 つ。
// 先読み (NoteBody の warmNoteBody) も同じ関数を通すので、覚えた木がそのまま当たる
export function noteRecipe({
  linkTags,
  headingAnchors,
  lineOffset,
}: {
  linkTags: boolean;
  headingAnchors: boolean;
  lineOffset: number;
}): MarkdownRecipe {
  // プラグイン列の土台は components/markdown/markdownPipeline.tsx (一覧のプレビューと共有)。
  // タグをリンクにしないときはプラグインごと外す。#タグ は text ノードのまま
  // 残るので、本文の見た目は「リンクでない #タグ」になる
  const remarkPlugins: PluggableList = [
    ...NOTE_REMARK_PLUGINS,
    ...(linkTags ? [remarkTagLinks] : []),
    // 答え隠し `||答え||` (docs/79)。土台 (NOTE_REMARK_PLUGINS) ではなくここに足すのは、
    // 一覧のプレビューが押せる部品を持たないため — あちらは同じプラグインを
    // mask で通して ▶ の文字だけにする (NotePreviewThumb)
    remarkAnswerSpoiler,
  ];

  // rehypeTaskLines は**サニタイズより後**に置く (前だと data-line が落ちる)。
  // 押せない画面でも外さない — 出し分けを増やすと、片方だけ直したときに
  // 「静かに押せないだけ」に戻ってしまう。刻むのは行番号だけで実害はない。
  //
  // rehypeAnswerTts (発音ボタンが読む見出し語。docs/81) も同じ理由で後ろに置く。
  // こちらも土台 (BASE) ではなくここに足す — 一覧のプレビューは答えを ▶ の
  // 文字に潰すので、刻む先の span がそもそも無い
  //
  // rehypeSlug も同じ側 (サニタイズの後) に置く。前に置いても
  // `clobberPrefix: ""` のおかげで id はそのまま通るが、それは
  // 「本文から id は来ない」前提で外した設定に頼ることになる —
  // 後段なら、その前提を借りずに済む
  const rehypePlugins: PluggableList = [
    ...BASE_REHYPE_PLUGINS,
    [rehypeTaskLines, lineOffset],
    rehypeAnswerTts,
    ...(headingAnchors ? [rehypeSlug] : []),
  ];

  return {
    key: `note|tags=${linkTags}|anchors=${headingAnchors}|offset=${lineOffset}`,
    remarkPlugins,
    rehypePlugins,
    remarkRehypeOptions: REMARK_REHYPE_OPTIONS,
    urlTransform,
  };
}

// 目次から飛んだ見出しを、ヘッダー (sticky top-0。chrome/AppHeader.tsx) の下へ
// 潜らせないための余白。**id を振ったときだけ足す** — 飛び先になるのは
// id を持つ見出しだけなので、付ける条件を id と揃えておく。
// 値は NotePager が `#p3` の送り先に使っているものと同じ (帯の高さ)
const HEADING_ANCHOR_TWEAKS =
  "[&_:is(h1,h2,h3,h4,h5,h6)[id]]:scroll-mt-12";

// 省略時の空の表。描画のたびに new Map() すると材料が毎回「変わった」ことになる
const EMPTY_CIRCUITS: PendingCircuitMap = new Map();
const EMPTY_MATRICES: MatrixMap = new Map();
const EMPTY_HEALTH: HealthMap = new Map();
const EMPTY_BLOB_KINDS: ReadonlyMap<string, "image" | "audio" | "video"> = new Map();

// 部品の表を 1 度だけ組む (入れ物ごと)。a / blockquote / span / p は材料を読まない
// ので module の関数をそのまま置く
function createComponents(holder: RenderDataHolder): Components {
  return {
    pre: preOrDiagram(holder),
    img: imgRenderer(holder),
    a: linkWithTarget,
    input: taskCheckboxRenderer(holder),
    blockquote: blockquoteWithAlert,
    span: spanWithAnswer,
    p: paragraphOrDiv,
  } as Components;
}

// memo を Markdown としてレンダリングする。サーバ (公開ビュー) でも端末
// (NoteView) でも使うので "use client" は付けない。useMemo はどちらでも使える
// (react-server 版の React も useMemo を持つ。useRef・createContext は持たない)。
// 生 HTML はデフォルトで無視されるが、保険として rehype-sanitize も通す
export function MarkdownView({
  markdown,
  circuits = EMPTY_CIRCUITS,
  matrices = EMPTY_MATRICES,
  health = EMPTY_HEALTH,
  linkTags = true,
  allowRotate = false,
  allowSecretEdit = false,
  secretItemId,
  blobKinds = EMPTY_BLOB_KINDS,
  onToggleTask,
  onRecordHealth,
  headingAnchors = false,
  lineOffset = 0,
}: MarkdownViewProps) {
  // プラグイン列 (noteRecipe) と、解析の前段を覚えておく作り (markdownTree.ts)
  const recipe = noteRecipe({ linkTags, headingAnchors, lineOffset });
  // 計器の画面の `data:` が引く添付 (元の名前 → 配信 URL)。本文の画像記法の alt から作る
  const attachments = useMemo(() => attachmentIndexOf(markdown), [markdown]);

  // 材料の入れ物と、それを読む部品の表。部品はこの MarkdownView が生きている間
  // 同じ物を使い続ける (RenderData の注)。入れ物の中身だけを描画のたびに差し替える
  const data: RenderData = {
    circuits,
    matrices,
    health,
    onRecordHealth,
    attachments,
    allowRotate,
    allowSecretEdit,
    secretItemId,
    blobKinds,
    onToggleTask,
  };
  // 入れ物は 1 度だけ作る (初期値だけ data を使うので deps は空でよい)。
  // 本来は useRef の役目だが、この部品はサーバ (RSC) とも共用で、react-server 版の
  // React に useRef が無いので useMemo で代える (docs/128 §8-2 で残すと決めた)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const holder = useMemo<RenderDataHolder>(() => ({ current: data }), []);
  // 描画の中で書き換えるのは意図したもの。部品はこの描画の中で (親の後に)
  // 描かれ、そのとき最新の材料を読む。描画が捨てられて撒き直されても、
  // 親が先に描かれて書き直すので古い材料を読むことはない
  // eslint-disable-next-line react-hooks/immutability
  holder.current = data;
  const components = useMemo(() => createComponents(holder), [holder]);

  return (
    // 文字サイズの倍率は root (html) に掛かっているので、ここは何も持たない
    // (docs/61-テキストサイズ計画.md)。prose-sm の 0.875rem も rem なので
    // 一緒に伸縮する
    <div
      className={`prose prose-sm max-w-none break-words ${PROSE_TWEAKS} ${
        headingAnchors ? HEADING_ANCHOR_TWEAKS : ""
      } ${BOX_CLASS}`}
    >
      {renderMarkdownTree(markdownTree(recipe, markdown), components)}
    </div>
  );
}
