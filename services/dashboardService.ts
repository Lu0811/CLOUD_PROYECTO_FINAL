import { request } from './api'

export interface DashboardData {
  stats: {
    activeWorkers: string
    hoursWorked: string
    estimatedPayments: string
    pendingOvertime: string
    pendingOvertimeCount: string
  }
  activities: any[]
  chartData: {
    hours: number[]
    payments: number[]
    overtime: number[]
  }
}

export const dashboardService = {
  async getDashboardData(): Promise<DashboardData> {
    try {
      const res = await request<{ success: boolean; data: DashboardData }>('/dashboard')
      return res.data
    } catch {
      return {
        stats: {
          activeWorkers: '0',
          hoursWorked: '0:00',
          estimatedPayments: 'S/ 0',
          pendingOvertime: '0:00',
          pendingOvertimeCount: '0 por aprobar'
        },
        activities: [],
        chartData: { hours: [], payments: [], overtime: [] }
      }
    }
  }
}
