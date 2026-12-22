import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConsentButtons } from "@/components/oauth/ConsentButtons";
import { requireSettingsPage } from "@/lib/auth/pageGuard";
import { formatJstDateTime } from "@/lib/datetime";
import { checkAuthorizeRequest } from "@/lib/oauth/authorizeRequest";
import { CONNECT_WINDOW_STALE_CLIENT_MESSAGE, isRegisteredInWindow } from "@/lib/oauth/connectWindow";
import { connectWindowUntil } from "@/lib/oauth/connectWindowStore";
import { extraRedirectUris, isMcpEnabled } from "@/lib/oauth/config";
import { mcpResourceUrlOf } from "@/lib/oauth/urlKeyStore";
import { MCP_SETTINGS_PATH } from "@/lib/oauth/paths";
import { permissionsOf } from "@/lib/oauth/permissions";
import { findClient } from "@/lib/oauth/store";

export const metadata: Metadata = {
  title: "接続の許可",
};

// 同意の画面に載せて「許可 / 拒否」の口へ送り返す値 (OAuth の認可要求のうち使うもの)
const PASSED_PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "state",
  "scope",
  "resource",
] as const;

// Claude などの MCP クライアントに予定・ノートの読み書きを許す画面
// (docs/138-MCP対応計画.md §3-2)。
//
// ログイン必須 (未ログインなら proxy がログインの案内に差し替え、ログイン後に
// この URL へ戻る)。デモ・MCP_ENABLED でないときは 404。要求がおかしければ
// 届け先へは送り返さず、ここに理由を出して止める (authorizeRequest.ts)。
//
// **接続の受付 (lib/oauth/connectWindow.ts) が閉じていれば「許可する」を出さない。**
// この画面は、他人が自分の Claude で始めた接続の URL を踏まされても開く。受付を
// 開く操作をここに置くと意味が無いので、設定の画面へ案内するだけにする
export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSettingsPage();
  if (!isMcpEnabled()) {
    notFound();
  }
  const until = await connectWindowUntil(user);
  if (until === null) {
    return <WindowClosedView />;
  }
  const raw = await searchParams;
  const get = (name: string): string | null => {
    const value = raw[name];
    return typeof value === "string" ? value : null;
  };
  const check = await checkAuthorizeRequest(get, {
    findClient,
    resourceUrl: await mcpResourceUrlOf(user),
    extraRedirectUris: extraRedirectUris(),
  });

  // 受付を開く前に届いていた登録は通さない (lib/oauth/connectWindow.ts)
  const rejected = !check.ok
    ? check.message
    : isRegisteredInWindow(check.request.registeredAt, until)
      ? null
      : CONNECT_WINDOW_STALE_CLIENT_MESSAGE;
  if (!check.ok || rejected !== null) {
    return (
      <div className="space-y-2">
        <h1 className="text-lg font-bold">接続の許可</h1>
        <p className="text-red-600">この接続の要求は受け付けられません: {rejected}</p>
      </div>
    );
  }

  const { clientName, redirectHost, registeredAt, scope } = check.request;
  return (
    <ConsentView
      clientName={clientName}
      redirectHost={redirectHost}
      registeredAt={formatJstDateTime(registeredAt)}
      params={passedParams(get)}
      scope={scope}
    />
  );
}

// 認可要求のうち、「許可 / 拒否」の口へ送り返す値だけを拾う
function passedParams(get: (name: string) => string | null): Record<string, string> {
  const params: Record<string, string> = {};
  for (const name of PASSED_PARAMS) {
    const value = get(name);
    if (value !== null) {
      params[name] = value;
    }
  }
  return params;
}

// 受付が閉じているとき。要求の中身 (どのアプリか) は確かめずに止める
function WindowClosedView() {
  return (
    <div className="space-y-3">
      <h1 className="text-lg font-bold">接続の許可</h1>
      <p>接続の受付が閉じているので、この接続は許可できません。</p>
      <p className="text-gray-700">
        自分で Claude に接続を足そうとしているときは、
        <Link href={MCP_SETTINGS_PATH} className="underline">
          「Claude との接続」
        </Link>
        で受付を開いてから、Claude で接続をやり直してください。
      </p>
      <p className="text-gray-700">
        心当たりが無いとき (他人から届いたリンクでこの画面が開いたとき)
        は、何もせずにこの画面を閉じてください。
      </p>
    </div>
  );
}

function PermissionList({ lines }: { lines: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-gray-700">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function ConsentView({
  clientName,
  redirectHost,
  registeredAt,
  params,
  scope,
}: {
  clientName: string;
  redirectHost: string;
  registeredAt: string;
  params: Record<string, string>;
  scope: string;
}) {
  const { target, lines } = permissionsOf(scope);
  // 渡す権限で中身が変わる (lib/oauth/permissions.ts)
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-lg font-bold">接続の許可</h1>
        <p>
          <span className="font-bold">{clientName}</span> が QR ノートの{target}を読み書きする許可を求めています。
        </p>
        <p className="text-gray-600">
          許可すると、届け先 <span className="font-mono">{redirectHost}</span> に鍵を渡します。
          この接続の申し込みは {registeredAt} に届きました。
        </p>
        {/* アプリの名前と届け先は、他人が始めた接続でも同じに見える (名前は申し込む側が
            決め、claude.ai は Claude を使う全員の届け先)。見分ける手がかりは
            「いま自分で始めたか」だけなので、それを言葉で確かめてもらう */}
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <span className="font-bold">
            いま自分で Claude の設定から接続を足した直後でなければ、「許可しない」を押してください。
          </span>
          他人から届いたリンクでこの画面が開いた場合、許可するとその人の Claude
          があなたの{target}を読み書きできるようになります。
        </p>
      </div>
      <PermissionList lines={lines} />
      <ConsentButtons params={params} />
      <p className="text-sm text-gray-500">
        許可は 30 日使われないと切れます。止めたいときは Claude の設定で接続を外すか、
        <Link href={MCP_SETTINGS_PATH} className="underline">
          「Claude との接続」
        </Link>
        の「すべての接続を切る」を押してください。
      </p>
    </div>
  );
}
