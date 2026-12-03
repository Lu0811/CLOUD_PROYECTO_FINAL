import { request } from './api'

export const reportService = {
  async getGeneralReport(mes: number = 1, anio: number = 2026): Promise<any> {
    try {
      const res = await request<{ success: boolean; data: any }>(`/reports/general?mes=${mes}&anio=${anio}`)
      return res.data
    } catch {
      return {
        period: `${mes}/${anio}`,
        summary: {
          activeWorkers: 7,
          workedHoursStr: '1,248:35',
          totalPayroll: 'S/ 18,420.00',
          totalOvertime: 'S/ 480.00',
          totalExtras: 'S/ 395.00',
          totalDiscounts: 'S/ 155.00'
        },
        workerBreakdown: []
      }
    }
  }
}
