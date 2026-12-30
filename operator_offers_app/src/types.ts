export type Goal = { goal_id: number; mode: string; status: string; priority: number; paused: boolean }

export type AgentTask = {
  id: number; goal_id: number; phase: string; status: string
  failures: number; due_at: string; steps: number; llm_cost_usd: string
}

export type CoursePricing = {
  access_months?: number | null; access_from?: string | null; access_until?: string | null; sale_until?: string | null
  code: string; course_id: string; prerequisite_course_id?: string; name: string; description: string; amount: string; days: number
  duration_hours?: number | null; active: boolean; unit_cost: string | null; commission_rate: string
  max_discount_percent: string; minimum_margin: string
}

export type PricingPreview =
  | { allowed: false; reason: string }
  | { allowed: true; active: boolean; entitlements_enabled: boolean; amount: string; currency: string;
      base_amount: string; commission: string; unit_cost: string | null; minimum_price: string | null;
      margin_amount: string | null; margin_percent: string | null; expected_profit_simulation: string | null }
