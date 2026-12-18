import { jsPDF } from 'jspdf';
import { __createTable, autoTable, type RowInput, type UserOptions } from 'jspdf-autotable';
import type { DiaryCell, DiaryDay } from './diary';

const displayDate = (date: string) => date.split('-').reverse().join('.');
export interface DiaryPatientDetails {
  address?: string; birthDate?: string; policyNumber?: string; diagnosis?: string; icd10?: string; commission?: string;
}

export function validateDiaryDraft(days: DiaryDay[]): string | null {
  const manualLimits: Record<string, { label: string; min: number; max: number; unit: string }> = {
    weight: { label: 'Вес', min: 20, max: 250, unit: 'кг' },
    temperature: { label: 'Температура тела', min: 35, max: 42, unit: '°C' },
    systolic: { label: 'Верхнее АД', min: 60, max: 250, unit: 'мм рт. ст.' },
    diastolic: { label: 'Нижнее АД', min: 40, max: 150, unit: 'мм рт. ст.' },
  };
  for (const day of days) {
    for (const row of [...day.exchanges, ...day.measurements]) {
      for (const [key, raw] of Object.entries(row)) {
        if (key === 'id') continue;
        const cell = raw as DiaryCell;
        if (!cell.value) continue;
        if (key === 'time') {
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cell.value)) return `Проверьте время за ${displayDate(day.date)}.`;
        } else if (key !== 'solutionType' && key !== 'color') {
          const value = Number(cell.value);
          if (!Number.isFinite(value) || (key !== 'uf' && value < 0)) return `Проверьте числовые значения за ${displayDate(day.date)}.`;
          const limits = manualLimits[key];
          if (cell.source === 'manual' && limits && (value < limits.min || value > limits.max)) {
            return `${limits.label} за ${displayDate(day.date)}: ${cell.value} ${limits.unit}. Допустимо в форме: ${limits.min}–${limits.max} ${limits.unit}.`;
          }
        }
      }
      if ('systolic' in row && [row.systolic, row.diastolic].some(cell => cell.source === 'manual' || cell.source === 'average' || cell.estimated)) {
        if (Boolean(row.systolic.value) !== Boolean(row.diastolic.value)) return `Укажите оба значения давления за ${displayDate(day.date)} или оставьте оба пустыми.`;
        if (row.systolic.value && (!Number.isInteger(Number(row.systolic.value)) || !Number.isInteger(Number(row.diastolic.value)) || Number(row.systolic.value) <= Number(row.diastolic.value))) return `Проверьте давление за ${displayDate(day.date)}: верхнее должно быть выше нижнего.`;
      }
    }
    if (day.diuresis?.value && (!Number.isFinite(Number(day.diuresis.value)) || Number(day.diuresis.value) < 0)) return `Проверьте суточный диурез за ${displayDate(day.date)}.`;
  }
  return null;
}

function isEstimated(cell: DiaryCell) {
  return cell.source === 'average' || cell.estimated === true;
}

function pdfText(cell?: DiaryCell) {
  return cell?.value ? cell.value + (isEstimated(cell) ? '*' : '') : '—';
}

export function diaryTableRows(days: DiaryDay[]): RowInput[] {
  return days.flatMap(day => {
    const rows: RowInput[] = Array.from({ length: Math.max(1, day.exchanges.length, day.measurements.length) }, (_, index) => {
      const ex = day.exchanges[index];
      const v = day.measurements[index];
      let pressure = '—';
      if (v && (v.systolic.value || v.diastolic.value)) {
        pressure = isEstimated(v.systolic) && isEstimated(v.diastolic)
          ? v.systolic.value + '/' + v.diastolic.value + '*'
          : pdfText(v.systolic) + '/' + pdfText(v.diastolic);
      }
      const date = displayDate(day.date) + (day.planned && index === 0 ? '\nплан' : '');
      return [date, String(index + 1), pdfText(ex?.time), pdfText(ex?.solutionType),
        pdfText(ex?.fillVolume), pdfText(ex?.drainVolume), pdfText(ex?.color), pdfText(ex?.uf),
        pressure, pdfText(v?.weight), pdfText(v?.temperature)];
    });
    const uf = day.exchanges.map(ex => ex.uf).filter(cell => cell.value !== '');
    const total = uf.length ? String(Number(uf.reduce((sum, cell) => sum + Number(cell.value), 0).toFixed(2)))
      + (uf.some(isEstimated) ? '*' : '') : '—';
    rows.push([
      { content: 'За сутки', colSpan: 3 },
      { content: 'УФ, мл: ' + total, colSpan: 5 },
      { content: 'Диурез, мл: ' + pdfText(day.diuresis), colSpan: 3 },
    ]);
    return rows;
  });
}

export function createDiaryPdf(days: DiaryDay[], patientName: string, fontBase64: string, details: DiaryPatientDetails = {}): jsPDF {
  if (!days.length) throw new Error('В дневнике нет дней.');
  const error = validateDiaryDraft(days);
  if (error) throw new Error(error);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  doc.addFileToVFS('DejaVuSans.ttf', fontBase64);
  doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
  doc.setFont('DejaVuSans', 'normal');
  doc.setProperties({ title: 'Дневник перитонеального диализа', creator: 'NephroLog' });
  const period = displayDate(days[0].date) + ' — ' + displayDate(days[days.length - 1].date);
  const legend = days.some(day => day.planned)
    ? '* — расчётное заполнение; будущие даты — план. «—» — нет данных.'
    : '* — расчётное заполнение. «—» — нет данных.';
  const options: UserOptions = {
    head: [['Дата', '№', 'Обмен\nвремя', '№ / %\nраствора', 'Введено\nмл', 'Выведено\nмл', 'Цвет\nраствора', 'УФ\nмл', 'Давление\nмм рт. ст.', 'Вес\nкг', 'Темп.\n°C']],
    margin: { left: 10, right: 10, bottom: 14, top: 10 },
    styles: { font: 'DejaVuSans', fontStyle: 'normal', fontSize: 8, cellPadding: 1.5, overflow: 'linebreak', textColor: [30, 41, 59], lineColor: [190, 200, 210], lineWidth: 0.1 },
    headStyles: { fillColor: [235, 239, 242], textColor: [20, 30, 40], fontStyle: 'normal' },
    bodyStyles: { fillColor: 255 },
    alternateRowStyles: { fillColor: 255 },
    columnStyles: Object.fromEntries([25, 10, 21, 27, 22, 22, 32, 24, 35, 30, 29].map((cellWidth, i) => [i, { cellWidth }])),
  };

  function pageHeader(first: boolean) {
    doc.setFontSize(first ? 15 : 11);
    doc.text('Протокол перитонеального диализа', 10, 12);
    doc.setFontSize(8);
    doc.text('Период: ' + period, 10, 18);
    let y = 24;
    function fields(left: string, right = '') {
      const l = doc.splitTextToSize(left, 134);
      const r = doc.splitTextToSize(right, 134);
      doc.text(l, 10, y);
      doc.text(r, 151, y);
      y += Math.max(l.length, r.length, 1) * 3.4 + 2;
    }
    const field = (label: string, value?: string) => label + ': ' + (value?.trim() || '________________');
    if (first) {
      fields(field('ФИО', patientName), field('Дата рождения / возраст', details.birthDate));
      fields(field('Адрес', details.address), field('Полис ОМС', details.policyNumber));
      fields(field('Диагноз', details.diagnosis), field('МКБ-10', details.icd10));
      fields(field('№ и дата протокола комиссии', details.commission));
    } else if (patientName.trim()) {
      fields(field('ФИО', patientName));
    }
    doc.setFontSize(7);
    doc.text(legend, 10, y);
    doc.text('NephroLog · ' + doc.getNumberOfPages(), 287, 203, { align: 'right' });
    return y + 3;
  }

  let startY = pageHeader(true);
  let pageRows: RowInput[] = [];
  let available = 0;
  let headHeight = 0;
  const bottom = doc.internal.pageSize.getHeight() - 15;
  function nextPage() {
    if (pageRows.length) autoTable(doc, { ...options, startY, body: pageRows });
    doc.addPage();
    startY = pageHeader(false);
    pageRows = [];
    available = bottom - startY - headHeight;
  }

  for (const day of days) {
    const rows = diaryTableRows([day]);
    // Use the renderer's wrapped cell heights, including the merged subtotal.
    const measured = __createTable(doc, { ...options, startY, body: rows });
    headHeight = measured.head.reduce((sum, row) => sum + row.height, 0);
    if (!pageRows.length) available = bottom - startY - headHeight;
    const heights = measured.body.map(row => row.height);
    if (pageRows.length && heights.reduce((sum, h) => sum + h, 0) > available) nextPage();
    rows.forEach((row, i) => {
      // Keep the last reading and its subtotal together even for an oversized day.
      const needed = heights[i] + (i === rows.length - 2 ? heights[i + 1] : 0);
      if (needed > available && pageRows.length) nextPage();
      pageRows.push(row);
      available -= heights[i];
    });
  }
  if (pageRows.length) autoTable(doc, { ...options, startY, body: pageRows });
  return doc;
}

let fontPromise: Promise<string> | undefined;
async function loadFont(): Promise<string> {
  if (!fontPromise) fontPromise = (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}fonts/DejaVuSans.ttf`);
    if (!response.ok) throw new Error('Не удалось загрузить шрифт PDF. Проверьте соединение и повторите.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  })().catch(error => { fontPromise = undefined; throw error; });
  return fontPromise;
}

export async function downloadDiaryPdf(days: DiaryDay[], patientName = '', details: DiaryPatientDetails = {}): Promise<void> {
  const doc = createDiaryPdf(days, patientName, await loadFont(), details);
  doc.save(`Дневник_${days[0].date}_${days[days.length - 1].date}.pdf`);
}
