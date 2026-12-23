// いまの接続の一覧と、切る操作 (docs/142 §4)
export interface ConnectionView {
  grantId: string;
  // Claude が登録のときに名乗った名前 (自己申告)
  clientName: string;
  // 許している物 (「予定とノート」)
  target: string;
  connectedAt: string;
  // 最後に使った日時と経路。記録が無ければ null
  lastUsed: string | null;
}

const DANGER_BUTTON_CLASS =
  "min-h-11 rounded border border-red-300 px-4 text-red-700 hover:bg-red-50 disabled:opacity-60";

export function ConnectionList({
  connections,
  isBusy,
  onRevoke,
  onRevokeAll,
}: {
  connections: readonly ConnectionView[];
  isBusy: boolean;
  onRevoke: (connection: ConnectionView) => void;
  onRevokeAll: () => void;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-bold">いまの接続</h2>
      <p className="text-gray-700">
        {connections.length === 0 ? "接続はありません。" : `${connections.length} 件の接続があります。`}
      </p>
      <ul className="space-y-2">
        {connections.map((connection) => (
          <li key={connection.grantId} className="flex items-center gap-3 rounded border border-gray-200 p-2">
            <div className="min-w-0 flex-1 text-sm">
              <div className="truncate font-bold">{connection.clientName}</div>
              <div className="text-gray-600">{connection.target}</div>
              <div className="text-gray-500">接続: {connection.connectedAt}</div>
              <div className="break-all text-gray-500">最後の利用: {connection.lastUsed ?? "まだありません"}</div>
            </div>
            <button
              type="button"
              onClick={() => onRevoke(connection)}
              disabled={isBusy}
              className={DANGER_BUTTON_CLASS}
            >
              切る
            </button>
          </li>
        ))}
      </ul>
      {connections.length > 0 && (
        <button type="button" onClick={onRevokeAll} disabled={isBusy} className={DANGER_BUTTON_CLASS}>
          すべての接続を切る
        </button>
      )}
    </section>
  );
}
