export type Price = { amount: string; currency: string }

export type Product = {
  course_id?: string
  prerequisite_course_id?: string
  product_type?: 'access' | 'group' | 'free' | 'consumable'
  duration_hours?: number | null
  access_months?: number
  access_from?: string
  access_until?: string
  sale_until?: string
  teacher_capacity?: number
  features?: string[]
  usage_limits?: Record<string, number>
  description?: string
  name?: string
}

export type CourseProduct = Price & Product & {
  code: string; name: string; description: string; course_id: string
}

export type Segment = 'free' | 'student' | 'teacher' | 'university'

export type Selection = Price & { id: string; tariff: string; course_id?: string; days: number; expires_at: string; product?: Product }

export type Offer = Price & {
  id: string; goal_id: number; goal__status: string; tariff__code: string; base_amount: string
  discount_percent: string; days: number; seat_capacity: number; expires_at: string; goal__agenttask__paused: boolean
  goal__event__kind?: string; catalog_snapshot?: Product
}

export type Order = Price & { id: string; status: string; checkout_url?: string; offer__catalog_snapshot?: Product }

export type License = {
  order_id: string; starts_at?: string | null; expires_at: string | null; order__offer__segment: Segment
  order__offer__seat_capacity: number; order__offer__catalog_snapshot?: Product
}

export type Payment = { order_id: string; status: string; checked_at?: string }

export type Reminder = { key: string; created_at: string; data: { order_id?: string } }

export type LearningSource = { id: string; title: string; is_active: boolean; paid_access?: boolean }

export type Data = { courses: CourseProduct[]; offers: Offer[]; orders: Order[]; licenses: License[]; payments: Payment[]; reminders: Reminder[] }
