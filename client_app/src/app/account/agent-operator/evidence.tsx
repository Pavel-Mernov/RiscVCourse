const stageLabels: Record<string, string> = {
  displayed: 'Предложение показано',
  accepted: 'Покупатель подтвердил цену',
  checkout_opened: 'Переход к оплате',
  paid: 'Оплата подтверждена',
}

type Stage = { stage: string; count: number; from_previous: number | null }
export type Overview = {
  course_sales_funnel?: Stage[]
  test_revenue_rub: string
  test_average_order_rub?: string | null
  deepseek_usage_estimated_usd: string
  llm_usage_response_rate?: number | null
  paid: number
  reviews: number
  repeated_create_operations: number
}

const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
const money = (value: string, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: currency === 'USD' ? 6 : 2 })
    .format(Number(value))

export function SalesEvidence({ data }: { data: Overview }) {
  const funnel = data.course_sales_funnel ?? []
  const total = funnel[0]?.count ?? 0
  return <>
    <h2>Воронка покупки курсов</h2>
    <p className="muted">Учитываются этапы одного предложения. Переход к оплате фиксируется по нажатию ссылки.</p>
    {!funnel.length ? <p>Воронка недоступна в этой версии API.</p> :
      <ol className="agent-funnel">
        {funnel.map(({ stage, count, from_previous }) => <li key={stage}>
          <div><strong>{stageLabels[stage] ?? stage}</strong><span>{count}
            {from_previous !== null && ` · ${percent.format(from_previous)} от предыдущего этапа`}</span></div>
          <progress max={total || 1} value={count} aria-label={stageLabels[stage] ?? stage} />
        </li>)}
      </ol>}
    <h2>Показатели тестового стенда</h2>
    <dl className="agent-kpis">
      <div><dt>Подтверждённые оплаты</dt><dd>{data.paid}</dd></div>
      <div><dt>Тестовый оборот</dt><dd>{money(data.test_revenue_rub, 'RUB')}</dd></div>
      <div><dt>Средний тестовый чек</dt><dd>{data.test_average_order_rub ? money(data.test_average_order_rub, 'RUB') : '—'}</dd></div>
      <div><dt>Стоимость DeepSeek по учтённым запросам</dt><dd>{data.llm_usage_response_rate ? money(data.deepseek_usage_estimated_usd, 'USD') : 'Нет записей'}</dd></div>
      <div><dt>Заказы на ручной проверке</dt><dd>{data.reviews}</dd></div>
      <div><dt>Повторные отправки создания платежа</dt><dd>{data.repeated_create_operations}</dd></div>
    </dl>
  </>
}

export type AuditRow = {
  goal_id: number; action: string; agent: string; phase: string; outcome: string; created_at: string
  duration_ms: number | null; cost_usd: string; details?: { tool?: string }
}

const auditLabels: Record<string, string> = {
  buyer_consented: 'Покупатель подтвердил цену',
  create_payment_dispatched: 'Запрос создания зарезервирован',
  payment_pending: 'Ожидается оплата',
  payment_succeeded: 'Платёж подтверждён',
  payment_canceled: 'Платёж отменён',
  manual_review: 'Ручная проверка',
  plan_validated: 'План проверен',
  llm_usage: 'DeepSeek вернул ответ',
}

export function OperationEvidence({ rows }: { rows: AuditRow[] }) {
  if (!rows.length) return <p>Для этого запроса операций пока нет.</p>
  return <ol className="agent-audit">
    {rows.slice().reverse().map((row, index) => <li key={row.goal_id + ':' + row.created_at + ':' + index}>
      <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleTimeString('ru-RU')}</time>
      <strong>{row.action === 'mcp_tool' && row.details?.tool ? `MCP · ${row.details.tool}` : auditLabels[row.action] ?? row.action}</strong>
      <span>{row.outcome}{row.duration_ms !== null && ` · ${row.duration_ms} мс`}
        {row.action === 'llm_usage' && ` · ${money(row.cost_usd, 'USD')}`}</span>
    </li>)}
  </ol>
}
