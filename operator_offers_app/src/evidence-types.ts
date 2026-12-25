export type Stage = { stage: string; count: number; from_previous: number | null }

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

export type AuditRow = {
  goal_id: number; action: string; agent: string; phase: string; outcome: string; created_at: string
  duration_ms: number | null; cost_usd: string; details?: { tool?: string }
}

export type OrderPricing = {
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
