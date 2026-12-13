"use client";

import { useEffect, useState } from "react";
import { CopyTextButton } from "@/components/CopyTextButton";
import {
  collectEnvironmentSource,
  describeEnvironment,
  environmentSummary,
  formatEnvironmentForCopy,
  joinEnvironmentAndLogs,
  type EnvironmentSource,
} from "@/lib/logging/clientEnvironment";

// 「この端末の環境」(PWA か・OS・ブラウザなど) の表示と、それを先頭に付けた
// ログのコピー。貼られたログだけでは「どの端末のどの起動のしかたか」が
// 分からず、毎回聞き返すことになるため。
//
// 環境はブラウザでしか読めないので、マウント後に読む。それまでは
// サーバでも分かるアプリ版だけを出す (枠の高さを先に取り、後から行が
// 生えて一覧が跳ねないよう、畳んだ見出し 1 行に収める)。

// 読めなかったときは null のまま (アプリ版だけの表示に留まる)。ここで
// console.error を使うとログ自身が 1 件増える (CopyTextButton と同じ理由)
function useEnvironmentSource(): EnvironmentSource | null {
  const [source, setSource] = useState<EnvironmentSource | null>(null);
  useEffect(() => {
    let isActive = true;
    collectEnvironmentSource().then(
      (next) => {
        if (isActive) {
          setSource(next);
        }
      },
      () => {},
    );
    return () => {
      isActive = false;
    };
  }, []);
  return source;
}

interface LogEnvironmentProps {
  appVersion: string;
}

// ログは複数の端末から届くが、ここに出るのは「いまこの画面を開いている端末」。
// 見出しでそう名乗る (他端末のログの環境と読み違えないように)
export function LogEnvironment({ appVersion }: LogEnvironmentProps) {
  const source = useEnvironmentSource();
  const rows = describeEnvironment(source, appVersion);
  return (
    <details className="rounded border border-gray-300 bg-white px-3 py-2 text-sm">
      <summary className="cursor-pointer text-gray-700">
        <span className="font-bold">この端末の環境</span>{" "}
        {source === null ? `v${appVersion}` : `${environmentSummary(source)} / v${appVersion}`}
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="whitespace-nowrap text-gray-500">{row.label}</dt>
            <dd className="break-all font-mono">{row.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

interface CopyLogsWithEnvironmentButtonProps {
  // サーバで整形済みのログ (formatLogsForCopy)
  logsText: string;
  appVersion: string;
}

// 環境を先頭に付けてログをコピーする。環境を読む前 (SSR・マウント直後) は
// ログだけ — ログが空なら押せない (CopyTextButton)。読めた後は、ログが
// 空でも環境だけをコピーできる
export function CopyLogsWithEnvironmentButton({
  logsText,
  appVersion,
}: CopyLogsWithEnvironmentButtonProps) {
  const source = useEnvironmentSource();
  const text =
    source === null
      ? logsText
      : joinEnvironmentAndLogs(
          formatEnvironmentForCopy(describeEnvironment(source, appVersion)),
          logsText,
        );
  return <CopyTextButton text={text} subject="ログ" />;
}
