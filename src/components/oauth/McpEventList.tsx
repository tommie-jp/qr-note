import Link from "next/link";

// MCP の記録の一覧 (docs/142 §5)。値はサーバが文字列にして渡す
export interface McpEventView {
  id: string;
  time: string;
  label: string;
  tool: string | null;
  failed: boolean;
  // 書き込みの途中 (結果がまだ無い)
  pending: boolean;
  clientName: string | null;
  source: string;
  ip: string;
  note: { itemId: string; title: string } | null;
  detail: string | null;
  count: number;
}

// events が null は、記録を読めなかったとき
export function McpEventList({ events }: { events: readonly McpEventView[] | null }) {
  if (events === null) {
    return <p className="text-red-600">記録を読めませんでした。画面を開き直してください。</p>;
  }
  if (events.length === 0) {
    return <p className="text-gray-600">記録はありません。</p>;
  }
  return (
    <ul className="divide-y divide-gray-200 border-y border-gray-200">
      {events.map((event) => (
        <EventRow key={event.id} event={event} />
      ))}
    </ul>
  );
}

function EventRow({ event }: { event: McpEventView }) {
  return (
    <li className={`space-y-0.5 py-2 text-sm ${event.failed ? "bg-red-50" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-gray-500">{event.time}</span>
        <span className="font-bold">
          {event.label}
          {event.tool !== null && ` · ${event.tool}`}
        </span>
        {event.failed && <span className="rounded bg-red-600 px-1 text-xs text-white">失敗</span>}
        {event.pending && <span className="text-xs text-gray-500">(実行中)</span>}
        {event.count > 1 && <span className="text-gray-500">{event.count} 回</span>}
      </div>
      {/* 接続の名前は相手の自己申告。1 つずつ別の器にして、名前の中身で経路や IP の
          見え方が崩れないようにする */}
      <div className="flex flex-wrap gap-x-2 break-all text-gray-600">
        {event.clientName !== null && <bdi className="font-medium">「{event.clientName}」</bdi>}
        <span>{event.source}</span>
        {event.ip !== "" && <span>{event.ip}</span>}
      </div>
      {event.note !== null && (
        <div className="flex gap-3">
          <Link href={`/item/${event.note.itemId}`} prefetch={false} className="min-w-0 truncate underline">
            {event.note.title}
          </Link>
          <Link href={`/item/${event.note.itemId}/history`} prefetch={false} className="shrink-0 underline">
            履歴
          </Link>
        </div>
      )}
      {event.detail !== null && <div className="break-words text-gray-500">{event.detail}</div>}
    </li>
  );
}
