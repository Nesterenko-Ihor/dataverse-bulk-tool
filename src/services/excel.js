import { i18n } from '../i18n.js'

let XLSX

async function loadXlsx() {
	XLSX ||= await import('xlsx')
	return XLSX
}

export async function readWorkbook(file) {
	const xlsx = await loadXlsx()
	// codepage 65001 = UTF-8: CSV без BOM иначе декодируется как Windows-1252 и кириллица ломается
	return xlsx.read(await file.arrayBuffer(), { cellDates: true, codepage: 65001 })
}

// Возвращает { headers: [...], rows: [[...], ...] } для листа
export function sheetData(wb, sheetName) {
	const ws = wb.Sheets[sheetName]
	const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null })
	const column = { ru: 'Колонка', en: 'Column', it: 'Colonna' }[i18n.locale]
	const headers = (matrix[0] || []).map((h, i) => (h == null ? `${column} ${i + 1}` : String(h)))
	const rows = matrix.slice(1).filter((r) => r.some((c) => c !== null && c !== ''))
	return { headers, rows }
}

// Экспорт результатов (например, ошибок) в xlsx
export async function exportRows(rows, fileName) {
	const xlsx = await loadXlsx()
	const ws = xlsx.utils.json_to_sheet(rows)
	const wb = xlsx.utils.book_new()
	xlsx.utils.book_append_sheet(wb, ws, { ru: 'Результаты', en: 'Results', it: 'Risultati' }[i18n.locale])
	xlsx.writeFile(wb, fileName)
}
