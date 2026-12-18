import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { diaryCellText, type DiaryCell, type DiaryDay } from './diary';

const displayDate = (date: string) => date.split('-').reverse().join('.');
export interface DiaryPatientDetails {
  address?: string; birthDate?: string; policyNumber?: string; diagnosis?: string; icd10?: string; commission?: string;
}

export function validateDiaryDraft(days: DiaryDay[]): string | null {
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
        }
      }
      if ('systolic' in row && (row.systolic.source === 'manual' || row.diastolic.source === 'manual')) {
        if (Boolean(row.systolic.value) !== Boolean(row.diastolic.value)) return `Укажите оба значения давления за ${displayDate(day.date)} или оставьте оба пустыми.`;
        if (row.systolic.value && (!Number.isInteger(Number(row.systolic.value)) || !Number.isInteger(Number(row.diastolic.value)) || Number(row.systolic.value) <= Number(row.diastolic.value))) return `Проверьте давление за ${displayDate(day.date)}: верхнее должно быть выше нижнего.`;
      }
    }
    if (day.diuresis?.value && (!Number.isFinite(Number(day.diuresis.value)) || Number(day.diuresis.value) < 0)) return `Проверьте суточный диурез за ${displayDate(day.date)}.`;
  }
  return null;
}

export function diaryTableRows(days: DiaryDay[]): string[][] {
  return days.flatMap(day => {
    const rows = Array.from({ length: Math.max(1, day.exchanges.length, day.measurements.length) }, (_, index) => {
    const ex = day.exchanges[index];
    const v = day.measurements[index];
    const text = (value?: DiaryCell) => value ? diaryCellText(value) : '—';
    return [displayDate(day.date), String(index + 1), text(ex?.time), text(ex?.solutionType),
      text(ex?.fillVolume), text(ex?.drainVolume), text(ex?.color), text(ex?.uf), text(v?.time),
      v && (v.systolic.value || v.diastolic.value) ? `${text(v.systolic)}/${text(v.diastolic)}` : '—', text(v?.weight), text(v?.temperature)];
    });
    const sum = (source?: DiaryCell['source']) => {
      const cells = day.exchanges.map(ex => ex.uf).filter(c => c.value !== '' && (!source || c.source === source));
      return cells.length ? String(Number(cells.reduce((total, c) => total + Number(c.value), 0).toFixed(2))) : '—';
    };
    const sources = day.exchanges.filter(ex => ex.uf.value !== '').map(ex => ex.uf.source);
    const total = sum() + (sources.includes('average') ? '*' : '') + (sources.includes('manual') ? '†' : '');
    rows.push([displayDate(day.date), '', 'За сутки', 'Диурез, мл', day.diuresis ? diaryCellText(day.diuresis) : '—', '', 'Сумма УФ', total, '', 'Записи: ' + sum('recorded'), 'Средние*: ' + sum('average'), 'Правки†: ' + sum('manual')]);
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
  const period = `${displayDate(days[0].date)} — ${displayDate(days[days.length - 1].date)}`;
  autoTable(doc, {
    head: [['Дата', '№', 'Обмен\nвремя', '№ / %\nраствора', 'Введено\nмл', 'Выведено\nмл', 'Цвет\nраствора', 'УФ\nмл', 'Замер\nвремя', 'Давление\nмм рт. ст.', 'Вес\nкг', 'Темп.\n°C']],
    body: diaryTableRows(days),
    startY: 58,
    margin: { top: 58, right: 10, bottom: 20, left: 10 },
    styles: { font: 'DejaVuSans', fontStyle: 'normal', fontSize: 8, cellPadding: 2, overflow: 'linebreak', textColor: [30, 41, 59], lineColor: [190, 200, 210], lineWidth: 0.1 },
    headStyles: { fillColor: [235, 239, 242], textColor: [20, 30, 40], fontStyle: 'normal' },
    alternateRowStyles: { fillColor: [245, 248, 250] },
    columnStyles: { 0: { cellWidth: 25 }, 1: { cellWidth: 10 }, 2: { cellWidth: 21 }, 3: { cellWidth: 27 }, 4: { cellWidth: 22 }, 5: { cellWidth: 22 }, 6: { cellWidth: 28 }, 7: { cellWidth: 21 }, 8: { cellWidth: 21 }, 9: { cellWidth: 29 }, 10: { cellWidth: 26 }, 11: { cellWidth: 25 } },
    didDrawPage: data => {
      doc.setFont('DejaVuSans', 'normal');
      doc.setFontSize(15);
      doc.text('Протокол перитонеального диализа', 10, 12);
      doc.setFontSize(9);
      doc.text(`Период: ${period}`, 10, 19);
      doc.setFontSize(8);
      const line = (label: string, value: string | undefined, x: number, y: number) => doc.text(doc.splitTextToSize(`${label}: ${value?.trim() || '________________'}`, 132), x, y);
      line('ФИО', patientName, 10, 26); line('Дата рождения / возраст', details.birthDate, 151, 26);
      line('Адрес', details.address, 10, 33); line('Полис ОМС', details.policyNumber, 151, 33);
      line('Диагноз', details.diagnosis, 10, 40); line('МКБ-10', details.icd10, 151, 40);
      line('№ и дата протокола комиссии', details.commission, 10, 47);
      doc.setFontSize(7);
      doc.text('* — заполнено средним; † — изменено вручную; без знака — внесённая запись; «—» — нет данных.', 10, 54);
      doc.text('Средние — не фактические измерения. УФ суммируется по заполненным строкам. Правки PDF не меняют исходный журнал.', 10, 197);
      doc.text(`NephroLog · ${data.pageNumber}`, 287, 203, { align: 'right' });
    },
  });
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
