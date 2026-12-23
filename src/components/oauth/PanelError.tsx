import Link from "next/link";
import { LOGIN_PATH } from "@/lib/auth/loginRedirect";
import { MCP_SETTINGS_PATH } from "@/lib/oauth/paths";

// MCP の画面の失敗の表示。「ログインし直して 10 分以内」で断られたときは、
// ログインし直す導線を添える。ログイン後は接続の画面へ戻る (next)
export function PanelError({ message }: { message: string }) {
  const reloginHref = `${LOGIN_PATH}?next=${encodeURIComponent(MCP_SETTINGS_PATH)}`;
  return (
    <p className="text-red-600">
      {message}
      {message.includes("ログインし直") && (
        <>
          {" "}
          <Link href={reloginHref} className="underline">
            ログインし直す
          </Link>
        </>
      )}
    </p>
  );
}
