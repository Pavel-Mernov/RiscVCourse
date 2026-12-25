import Link from '../../offers_app/src/link'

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
  tariff_performance?: {
    tariff__code: string; tariff__name: string; tariff__course_id: string; discount_percent: string
    paid: number; known_margin_count: number; contribution_profit: string | null
  }[]
}

const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
const money = (value: string, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: currency === 'USD' ? 6 : 2 })
    .format(Number(value))

export function SalesEvidence({ data }: { data: Overview }) {
  const funnel = data.course_sales_funnel ?? []
  const total = funnel[0]?.count ?? 0
  const paidCourses = data.tariff_performance?.filter(row => row.tariff__course_id && row.paid) ?? []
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
    <h2>Маржа по оплаченным курсам</h2>
    {!paidCourses.length ? <p>Оплат курсов для расчёта пока нет.</p> : <ul className="agent-audit">
      {paidCourses.map(row => <li key={row.tariff__code + ':' + row.discount_percent}>
        <strong>{row.tariff__name}</strong>
        <span>Скидка {row.discount_percent}% · с известной маржой {row.known_margin_count} из {row.paid}</span>
        <span>{row.contribution_profit === null ? 'Нет расчёта' : money(row.contribution_profit, 'RUB')}</span>
      </li>)}
    </ul>}
  </>
}

export type AuditRow = {
  goal_id: number; action: string; agent: string; phase: string; outcome: string; created_at: string
  duration_ms: number | null; cost_usd: string; details?: { tool?: string }
}

const auditLabels: Record<string, string> = {
  learning_signal_observed: 'Прогресс получен',
  tool_selected: 'Агент выбрал действие',
  offer_created: 'Предложение создано',
  outcome_recorded: 'Результат записан',
  buyer_selected_tariff: 'Покупатель выбрал курс',
  buyer_consented: 'Покупатель подтвердил цену',
  create_payment_dispatched: 'Запрос создания зарезервирован',
  payment_pending: 'Ожидается оплата',
  payment_succeeded: 'Платёж подтверждён',
  payment_canceled: 'Платёж отменён',
  manual_review: 'Ручная проверка',
  plan_validated: 'План проверен',
  llm_usage: 'DeepSeek вернул ответ',
}

const auditOutcomes: Record<string, string> = {
  recorded: 'Записано', success: 'Успешно', error: 'Ошибка', succeeded: 'Оплата подтверждена',
  offer_available: 'Предложение готово', no_offer: 'Без предложения', canceled: 'Отменено',
}

export function OperationEvidence({ rows }: { rows: AuditRow[] }) {
  if (!rows.length) return <p>Для этого запроса операций пока нет.</p>
  return <ol className="agent-audit">
    {rows.slice().reverse().map((row, index) => <li key={row.goal_id + ':' + row.created_at + ':' + index}>
      <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleTimeString('ru-RU')}</time>
      <strong>{row.action === 'mcp_tool' && row.details?.tool ? `MCP · ${row.details.tool}` : auditLabels[row.action] ?? row.action}</strong>
      <span>{auditOutcomes[row.outcome] ?? row.outcome}{row.duration_ms !== null && ` · ${row.duration_ms} мс`}
        {row.action === 'llm_usage' && ` · ${money(row.cost_usd, 'USD')}`}</span>
    </li>)}
  </ol>
}


type OrderPricing = {
  unit_cost: string | null; commission: string | null; commission_rate: string | null
  margin_amount: string | null; margin_percent: string | null; min_margin_percent: string | null
  minimum_price: string | null
}

export type OrderProof = {
  order_id: string; offer_id: string; goal_id: number; status: string; course: { name: string; id: string }
  currency: string; amount: string; base_amount: string; discount_percent: string; consent_at: string
  budget_rub: string | null; rationale: string; pricing: OrderPricing; llm_cost_usd: string | null
  confirmed_test_amount: string | null
  payment: { provider_id: string | null; status: string; dispatched_at: string | null; checked_at: string | null } | null
  license: { issued_at: string; expires_at: string | null; active: boolean } | null
  reconciliation: string[]; trace: AuditRow[]
}

const orderStatuses: Record<string, string> = {
  consented: 'Покупатель согласился', confirming: 'Создаём платёж', pending: 'Ожидается оплата',
  paid: 'Оплачен', canceled: 'Отменён', review: 'Ручная проверка', succeeded: 'Подтверждён',
  uncertain: 'Результат неизвестен', waiting_for_capture: 'Ожидается подтверждение',
}

const dateTime = (value: string | null) => value ? new Date(value).toLocaleString('ru-RU') : '—'

export function OrderEvidence({ data }: { data: OrderProof }) {
  const rub = (value: string | null) => value === null ? '—' : money(value, data.currency)
  const rate = (value: string | null) => value === null ? '—' : percent.format(Number(value) / 100)
  const pricing = data.pricing

  return <div className="agent-sections">
    <header>
      <p className="muted">Тестовый контур</p>
      <h2>{data.course.name}</h2>
      <p>{orderStatuses[data.status] ?? data.status} · {rub(data.amount)}</p>
      <p>Заказ <code>{data.order_id}</code> · цель №{data.goal_id}</p>
      {data.rationale && <p>{data.rationale}</p>}
    </header>
    <div className="card-grid">
      <section className="surface">
        <h3>Расчёт цены</h3>
        <dl className="agent-proof">
          <dt>Базовая цена</dt><dd>{rub(data.base_amount)}</dd>
          <dt>Скидка</dt><dd>{rate(data.discount_percent)}</dd>
          <dt>Цена заказа</dt><dd>{rub(data.amount)}</dd>
          <dt>Бюджет покупателя</dt><dd>{data.budget_rub === null ? 'Не указан' : rub(data.budget_rub)}</dd>
          <dt>Себестоимость</dt><dd>{rub(pricing.unit_cost)}</dd>
          <dt>Расчётная комиссия{pricing.commission_rate === null ? '' : ` · ${rate(pricing.commission_rate)}`}</dt>
          <dd>{rub(pricing.commission)}</dd>
          <dt>Маржинальная прибыль</dt><dd>{rub(pricing.margin_amount)}</dd>
          <dt>Маржа / минимум</dt><dd>{rate(pricing.margin_percent)} / {rate(pricing.min_margin_percent)}</dd>
          <dt>Минимальная цена по марже</dt><dd>{rub(pricing.minimum_price)}</dd>
          <dt>Учтённая стоимость DeepSeek</dt><dd>{data.llm_cost_usd === null ? 'Нет записей' : money(data.llm_cost_usd, 'USD')}</dd>
        </dl>
        <p className="muted">Расчёт сохранён при создании предложения. Прочерк означает отсутствие данных в снимке.</p>
      </section>
      <section className="surface">
        <h3>Оплата и доступ</h3>
        <dl className="agent-proof">
          <dt>Согласие покупателя</dt><dd>{dateTime(data.consent_at)}</dd>
          <dt>Тестовый платёж ЮKassa</dt><dd>{data.payment?.provider_id ?? '—'}</dd>
          <dt>Статус у провайдера</dt><dd>{data.payment ? orderStatuses[data.payment.status] ?? data.payment.status : '—'}</dd>
          <dt>Подтверждённая сумма</dt><dd>{rub(data.confirmed_test_amount)}</dd>
          <dt>Последняя проверка</dt><dd>{dateTime(data.payment?.checked_at ?? null)}</dd>
          <dt>Доступ выдан</dt><dd>{dateTime(data.license?.issued_at ?? null)}</dd>
          <dt>Доступ сейчас</dt><dd>{data.license?.active ? 'Открыт' : 'Закрыт'}</dd>
        </dl>
        {data.reconciliation.length > 0 && <p role="status">Расхождения сверки: {data.reconciliation.join(', ')}</p>}
        {data.course.id && <Link href={`/contests/${encodeURIComponent(data.course.id)}`}>Открыть карточку курса</Link>}
      </section>
    </div>
    <section>
      <h3>Журнал операций</h3>
      <OperationEvidence rows={data.trace} />
    </section>
  </div>
}
