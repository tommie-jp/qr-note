import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConsentButtons } from "@/components/oauth/ConsentButtons";
import { requireSettingsPage } from "@/lib/auth/pageGuard";
import { checkAuthorizeRequest } from "@/lib/oauth/authorizeRequest";
import { extraRedirectUris, isMcpEnabled, mcpResourceUrl } from "@/lib/oauth/config";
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

// Claude などの MCP クライアントに予定の読み書きを許す画面
// (docs/138-MCP対応計画.md §3-2)。
//
// ログイン必須 (未ログインなら proxy がログインの案内に差し替え、ログイン後に
// この URL へ戻る)。デモ・MCP_ENABLED でないときは 404。要求がおかしければ
// 届け先へは送り返さず、ここに理由を出して止める (authorizeRequest.ts)
export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSettingsPage();
  if (!isMcpEnabled()) {
    notFound();
  }
  const raw = await searchParams;
  const get = (name: string): string | null => {
    const value = raw[name];
    return typeof value === "string" ? value : null;
  };
  const check = await checkAuthorizeRequest(get, {
    findClient,
    resourceUrl: mcpResourceUrl(),
    extraRedirectUris: extraRedirectUris(),
  });

  if (!check.ok) {
    return (
      <div className="space-y-2">
        <h1 className="text-lg font-bold">接続の許可</h1>
        <p className="text-red-600">この接続の要求は受け付けられません: {check.message}</p>
      </div>
    );
  }

  const params: Record<string, string> = {};
  for (const name of PASSED_PARAMS) {
    const value = get(name);
    if (value !== null) {
      params[name] = value;
    }
  }
  const { clientName, redirectHost } = check.request;
  return <ConsentView clientName={clientName} redirectHost={redirectHost} params={params} />;
}

function ConsentView({
  clientName,
  redirectHost,
  params,
}: {
  clientName: string;
  redirectHost: string;
  params: Record<string, string>;
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-lg font-bold">接続の許可</h1>
        <p>
          <span className="font-bold">{clientName}</span> が QR ノートの予定を読み書きする許可を求めています。
        </p>
        <p className="text-gray-600">
          許可すると、届け先 <span className="font-mono">{redirectHost}</span> に鍵を渡します。
          心当たりが無ければ「許可しない」を押してください。
        </p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-gray-700">
        <li>#予定 の付いたノート (予定) の一覧と中身を読む</li>
        <li>予定を足す・題名や日時を変える・済みにする</li>
        <li>予定をゴミ箱へ移す (ゴミ箱から戻せます)</li>
        <li>予定でないノートには触れません</li>
      </ul>
      <ConsentButtons params={params} />
      <p className="text-sm text-gray-500">
        許可は 30 日使われないと切れます。止めたいときは Claude の設定で接続を外してください。
      </p>
    </div>
  );
}
