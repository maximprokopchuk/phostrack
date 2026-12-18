import { useState } from 'react';
import { addMonths, format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { ArrowLeft, Download, FileText, Plus, Trash2 } from 'lucide-react';
import type { DailyVitals, DayRecord, DialysisExchange } from '../types';
import { buildDiary, createDiarySettings, createDiaryDistribution, getActiveDiaryDefaults, getDiaryDefaultFieldErrors, validateDiarySettings, type DiaryCell, type DiaryDay, type DiaryExchange, type DiarySettings, type DiaryDefaultField } from '../diary';
import { STORAGE_KEYS } from '../constants';
import { DiaryDistributionSettings } from './DiaryDistributionSettings';
import { hasUniqueIds, isDayRecord, isExchange, isVitals } from '../storageValidation';

const sourceLabels = { recorded: 'Запись', average: 'Расчётное *', manual: 'Изменено вручную', empty: 'Нет данных' };
const empty = (): DiaryCell => ({ value: '', source: 'empty' });
const readArray = <T,>(key: string, isValid: (item: unknown) => boolean): T[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(value) || !value.every(isValid) || !hasUniqueIds(value)) throw new Error();
    return value;
  } catch { throw new Error('Не удалось прочитать сохранённые данные. Экспорт остановлен, чтобы не заменить записи средними.'); }
};

function CellInput({ cell, label, type = 'number', onChange }: { cell: DiaryCell; label: string; type?: string; onChange: (value: string) => void }) {
  return <label className="block min-w-0 text-xs text-slate-400">
    <span className="block mb-1">{label}</span>
    <input aria-label={label} type={type} step={type === 'number' ? 'any' : undefined} maxLength={type === 'text' ? 40 : undefined}
      value={cell.value} onChange={event => onChange(event.target.value)} className="w-full min-w-0 rounded-lg px-2 py-2 text-sm border border-slate-700" />
    <span className={`block mt-1 text-[10px] ${cell.source === 'average' || cell.estimated ? 'text-amber-300' : cell.source === 'manual' ? 'text-sky-300' : 'text-slate-500'}`}>{cell.source === 'manual' && cell.estimated ? 'Расчётное · изменено вручную' : sourceLabels[cell.source]}</span>
  </label>;
}

export function DiaryExport({ history, onClose }: { history: DayRecord[]; onClose: () => void }) {
  const [settings, setSettings] = useState(createDiarySettings);
  const [draft, setDraft] = useState<DiaryDay[] | null>(null);
  const [draftSettings, setDraftSettings] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [patientName, setPatientName] = useState('');
  const [patientDetails, setPatientDetails] = useState({ address: '', birthDate: '', policyNumber: '', diagnosis: '', icd10: '', commission: '' });
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set());
  const settingsError = validateDiarySettings(settings);
  const fieldErrors = getDiaryDefaultFieldErrors(settings);
  const activeDefaults = getActiveDiaryDefaults(settings);
  const firstInvalidField = (Object.keys(fieldErrors) as DiaryDefaultField[]).find(key => fieldErrors[key] === settingsError);
  const stale = draft !== null && draftSettings !== JSON.stringify(settings);
  const update = <K extends keyof DiarySettings>(key: K, value: DiarySettings[K]) => { setSettings(prev => ({ ...prev, [key]: value })); setSaved(false); };

  const prepare = () => {
    try {
      const savedHistory = readArray<DayRecord>(STORAGE_KEYS.DAY_HISTORY, isDayRecord);
      const allHistory = [...new Map([...savedHistory, ...history].map(day => [day.id, day])).values()];
      const days = buildDiary(settings, allHistory, readArray<DialysisExchange>(STORAGE_KEYS.EXCHANGES, isExchange), readArray<DailyVitals>(STORAGE_KEYS.VITALS, isVitals));
      setDraft(days); setExpandedDates(new Set(days[0] ? [days[0].date] : []));
      setDraftSettings(JSON.stringify(settings)); setError(''); setSaved(false);
    } catch (e) {
      setDraftSettings(''); setSaved(false);
      setError(e instanceof Error ? e.message : 'Не удалось подготовить дневник.');
    }
  };
  const edit = (dayIndex: number, group: 'exchanges' | 'measurements', rowIndex: number, field: string, value: string) => {
    setSaved(false);
    setDraft(prev => prev?.map((day, i) => i !== dayIndex ? day : { ...day, [group]: day[group].map((row, j) => {
      if (j !== rowIndex) return row;
      const previous = (row as unknown as Record<string, DiaryCell>)[field];
      const estimated = previous?.source === 'average' || previous?.estimated;
      // Clearing is still a manual edit: keep its provenance for a later retype.
      const next = { ...row, [field]: { value, source: 'manual', ...(estimated ? { estimated: true } : {}) } };
      if (group === 'exchanges' && (field === 'fillVolume' || field === 'drainVolume')) {
        const ex = next as DiaryExchange;
        if (ex.fillVolume.value !== '' && ex.drainVolume.value !== '') {
          ex.uf = { value: String(Number((Number(ex.drainVolume.value) - Number(ex.fillVolume.value)).toFixed(2))), source: 'manual', estimated: ex.fillVolume.source === 'average' || ex.fillVolume.estimated || ex.drainVolume.source === 'average' || ex.drainVolume.estimated };
        } else if (ex.uf.source === 'manual') ex.uf = empty();
      }
      if (group === 'exchanges' && field === 'uf') {
        const ex = next as DiaryExchange;
        if (ex.fillVolume.value !== '' && value !== '') ex.drainVolume = { value: String(Number((Number(ex.fillVolume.value) + Number(value)).toFixed(2))), source: 'manual', estimated: estimated || ex.fillVolume.source === 'average' || ex.fillVolume.estimated };
      }
      return next;
    }) }) ?? null);
  };
  const remove = (dayIndex: number, group: 'exchanges' | 'measurements', rowIndex: number) => {
    setSaved(false); setDraft(prev => prev?.map((day, i) => i === dayIndex ? { ...day, [group]: day[group].filter((_, j) => j !== rowIndex) } : day) ?? null);
  };
  const add = (dayIndex: number, group: 'exchanges' | 'measurements') => {
    const row = group === 'exchanges'
      ? { id: crypto.randomUUID(), time: empty(), fillVolume: empty(), drainVolume: empty(), uf: empty(), solutionType: empty() }
      : { id: crypto.randomUUID(), time: empty(), systolic: empty(), diastolic: empty(), weight: empty(), temperature: empty() };
    setSaved(false); setDraft(prev => prev?.map((day, i) => i === dayIndex ? { ...day, [group]: [...day[group], row] } as DiaryDay : day) ?? null);
  };
  const download = async () => {
    if (!draft || stale || busy) return;
    setBusy(true); setError('');
    try {
      const { downloadDiaryPdf } = await import('../diaryPdf');
      await downloadDiaryPdf(draft, patientName, patientDetails);
      setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось создать PDF. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  };
  const field = (key: DiaryDefaultField, label: string) => <label className="block text-sm text-slate-300">
    {label}<input id={`diary-default-${key}`} aria-label={label} aria-invalid={!!fieldErrors[key]} aria-describedby={fieldErrors[key] || !activeDefaults[key] ? `diary-default-${key}-hint` : undefined}
      type="number" step="any" value={settings[key]} disabled={!activeDefaults[key]} onChange={e => update(key, e.target.value)} placeholder="Не заполнять"
      className={`mt-1 w-full rounded-xl px-3 py-2 disabled:opacity-40 ${fieldErrors[key] ? 'ring-2 ring-amber-400' : ''}`} />
    {fieldErrors[key] && <span id={`diary-default-${key}-hint`} className="block mt-1 text-xs text-amber-300">{fieldErrors[key]}</span>}
    {!activeDefaults[key] && <span id={`diary-default-${key}-hint`} className="block mt-1 text-xs text-slate-400">Используется диапазон ниже.</span>}
  </label>;
  const count = (key: 'pressureCount' | 'weightCount' | 'temperatureCount', label: string) => <label className="block text-sm text-slate-300">
    {label}<input type="number" min="1" max="8" value={settings[key]} onChange={e => update(key, Number(e.target.value))} className="mt-1 w-full rounded-xl px-3 py-2" />
  </label>;

  return <section className="space-y-5" aria-label="Экспорт дневника">
    <button onClick={onClose} className="flex items-center gap-2 min-h-11 text-slate-300"><ArrowLeft size={18} /> К истории</button>
    <div><h2 className="text-2xl font-bold flex items-center gap-2"><FileText className="text-emerald-400" /> Дневник в PDF</h2>
      <p className="text-sm text-slate-400 mt-2">Выберите период, проверьте записи и скачайте дневник. Изменения здесь относятся только к PDF.</p></div>
    <div className="glass-card rounded-2xl p-4 space-y-4">
      <h3 className="font-bold">1. Период</h3>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">С<input aria-label="Начало периода" type="date" value={settings.startDate} onChange={e => update('startDate', e.target.value)} className="block mt-1 px-2 py-3 rounded-xl w-full min-w-0" /></label>
        <label className="text-sm">По<input aria-label="Конец периода" type="date" value={settings.endDate} onChange={e => update('endDate', e.target.value)} className="block mt-1 px-2 py-3 rounded-xl w-full min-w-0" /></label>
      </div>
      <div className="flex gap-2 flex-wrap">{[0, -1].map(offset => <button key={offset} className="px-3 py-2 rounded-xl bg-slate-800 text-sm" onClick={() => {
        const dates = createDiarySettings(addMonths(new Date(), offset));
        setSettings(prev => ({ ...prev, startDate: dates.startDate, endDate: dates.endDate }));
      }}>{offset === 0 ? 'Текущий месяц' : 'Прошлый месяц'}</button>)}</div>
      <label className="block text-sm">ФИО (необязательно)<input value={patientName} maxLength={120} onChange={e => setPatientName(e.target.value)} className="block mt-1 px-3 py-2 rounded-xl w-full" /></label>
      <details className="text-sm"><summary className="cursor-pointer py-2 text-slate-300">Сведения пациента для шапки бланка</summary>
        <p className="text-xs text-slate-400 my-2">Необязательно. Эти поля используются только в текущем PDF.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{([['address','Адрес'],['birthDate','Дата рождения / возраст'],['policyNumber','Полис ОМС'],['diagnosis','Диагноз'],['icd10','МКБ-10'],['commission','№ и дата протокола комиссии']] as const).map(([key,label]) => <label key={key}>{label}<input type="text" maxLength={120} value={patientDetails[key]} onChange={e => setPatientDetails(prev => ({ ...prev, [key]: e.target.value }))} className="block mt-1 px-3 py-2 rounded-xl w-full" /></label>)}</div>
      </details>
    </div>
    <div className="glass-card rounded-2xl p-4 space-y-4">
      <h3 className="font-bold">2. Заполнение пропусков</h3>
      <label className="flex gap-3 items-center min-h-11 cursor-pointer"><input type="checkbox" checked={settings.fillMissing} onChange={e => update('fillMissing', e.target.checked)} className="w-5 h-5 accent-emerald-500" /><span>Заполнять пропуски по настройкам</span></label>
      <p className="text-sm text-slate-400">Заполняется весь выбранный период. Внесённые записи сохраняются, расчётное заполнение отмечается звёздочкой (*), будущие даты — как план.</p>
      <label className="block text-sm">Обменов в день<input type="number" min="1" max="12" value={settings.exchangeTimes.length} onChange={e => {
        const n = Math.min(12, Math.max(1, Number(e.target.value) || 1));
        setSettings(prev => ({ ...prev,
          exchangeTimes: Array.from({ length: n }, (_, i) => prev.exchangeTimes[i] ?? `${String(Math.floor(i * 24 / n)).padStart(2, '0')}:00`),
          distribution: { ...(prev.distribution ?? createDiaryDistribution(n)), ufRanges: Array.from({ length: n }, (_, i) => prev.distribution?.ufRanges[i] ?? { min: '', max: '' }) },
        }));
      }} className="block mt-1 w-full rounded-xl px-3 py-2" /></label>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{count('pressureCount', 'Измерений давления в день')}{count('weightCount', 'Взвешиваний в день')}{count('temperatureCount', 'Измерений температуры в день')}</div>
      {settings.fillMissing && <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{settings.exchangeTimes.map((time, i) => <label key={i} className="text-xs text-slate-400">Время обмена {i + 1}<input type="time" value={time} onChange={e => update('exchangeTimes', settings.exchangeTimes.map((value, j) => j === i ? e.target.value : value))} className="mt-1 w-full px-2 py-3 rounded-xl" /></label>)}</div>
        <div className="grid grid-cols-2 gap-3">{field('averageUF', 'УФ за обмен по умолчанию, мл')}{field('fillVolume', 'Объём заливки, мл')}</div>
        <p className="text-xs text-slate-400">УФ указывается за один обмен. Итог за сутки рассчитывается автоматически.</p>
        <label className="block text-sm">Раствор<input type="text" maxLength={40} value={settings.solutionType} onChange={e => update('solutionType', e.target.value)} placeholder="Не заполнять" className="block mt-1 w-full px-3 py-2 rounded-xl" /></label>
        <div className="border-t border-slate-800 pt-4 grid grid-cols-2 gap-3">{field('systolic', 'Верхнее АД, мм рт. ст.')}{field('diastolic', 'Нижнее АД, мм рт. ст.')}</div>
        <p className="text-xs text-slate-400">Расчётное давление округляется до 10 мм рт. ст. Внесённые измерения не округляются.</p>
        <div className="grid grid-cols-2 gap-3">{field('weight', settings.distribution?.enabled ? 'Вес в начале периода, кг' : 'Вес по умолчанию, кг')}{field('temperature', 'Температура тела, °C')}</div>
        <DiaryDistributionSettings settings={settings} onChange={value => update('distribution', value)} />
      </div>}
      {settingsError && <div role="alert" className="text-amber-300 text-sm"><p>{settingsError}</p>
        {firstInvalidField && <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => document.getElementById(`diary-default-${firstInvalidField}`)?.focus()}>Показать поле</button>}
      </div>}
      <button onClick={prepare} disabled={!!settingsError || busy} className="w-full min-h-12 rounded-xl bg-emerald-600 font-bold disabled:opacity-40">{draft ? 'Пересобрать предпросмотр (сбросит правки)' : 'Подготовить предпросмотр'}</button>
    </div>
    {draft && <div className="space-y-3">
      <h3 className="font-bold">3. Проверьте и отредактируйте</h3>
      <p className="text-sm text-slate-400">{draft.length} дней. Раскройте дату, чтобы изменить значения, добавить или удалить строки.</p>
      {stale && <p role="status" className="rounded-xl bg-amber-950/40 p-3 text-amber-200 text-sm">Настройки изменились. Пересоберите предпросмотр перед скачиванием.</p>}
      {draft.map((day, di) => <div key={day.date} className="glass-card rounded-2xl p-4">
        <button aria-expanded={expandedDates.has(day.date)} className="w-full text-left min-h-11 font-bold py-1" onClick={() => setExpandedDates(prev => { const next = new Set(prev); if (next.has(day.date)) next.delete(day.date); else next.add(day.date); return next; })}>{format(new Date(`${day.date}T12:00:00`), 'd MMMM yyyy', { locale: ru })} <span className="font-normal text-xs text-slate-400">· {day.planned ? 'расчётный план' : 'обмены и измерения'}</span></button>
        {expandedDates.has(day.date) && <div className="space-y-4 mt-4">
          <h4 className="text-sm font-bold text-emerald-400">Обмены</h4>
          {day.exchanges.map((row, ri) => <div role="group" aria-label={`Обмен ${ri + 1} за ${day.date}`} key={row.id} className="border border-slate-700 rounded-xl p-3 space-y-3">
            <div className="flex justify-between items-center text-sm"><span>Обмен {ri + 1}</span><button aria-label={`Удалить обмен ${ri + 1} за ${day.date}`} onClick={() => remove(di, 'exchanges', ri)} className="p-2 min-w-11 min-h-11 text-slate-400 hover:text-red-400"><Trash2 size={17} /></button></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{([['time','Время','time'],['solutionType','Раствор','text'],['fillVolume','Влито, мл','number'],['drainVolume','Слито, мл','number'],['uf','УФ, мл','number'],['color','Цвет раствора','text']] as const).map(([key,label,type]) => <CellInput key={key} cell={row[key] ?? empty()} label={label} type={type} onChange={value => edit(di, 'exchanges', ri, key, value)} />)}</div>
          </div>)}
          <button onClick={() => add(di, 'exchanges')} className="flex items-center gap-2 text-sm min-h-11"><Plus size={16} /> Добавить строку обмена</button>
          <h4 className="text-sm font-bold text-sky-400">Измерения</h4>
          {day.measurements.map((row, ri) => <div role="group" aria-label={`Измерение ${ri + 1} за ${day.date}`} key={row.id} className="border border-slate-700 rounded-xl p-3 space-y-3">
            <div className="flex justify-between items-center text-sm"><span>Измерение {ri + 1}</span><button aria-label={`Удалить измерение ${ri + 1} за ${day.date}`} onClick={() => remove(di, 'measurements', ri)} className="p-2 min-w-11 min-h-11 text-slate-400 hover:text-red-400"><Trash2 size={17} /></button></div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{([['time','Время измерения','time'],['systolic','Верхнее АД','number'],['diastolic','Нижнее АД','number'],['weight','Вес, кг','number'],['temperature','Температура, °C','number']] as const).map(([key,label,type]) => <CellInput key={key} cell={row[key]} label={label} type={type} onChange={value => edit(di, 'measurements', ri, key, value)} />)}</div>
          </div>)}
          <button onClick={() => add(di, 'measurements')} className="flex items-center gap-2 text-sm min-h-11"><Plus size={16} /> Добавить строку измерения</button>
          <CellInput cell={day.diuresis ?? empty()} label="Суточный диурез, мл" onChange={value => { setSaved(false); setDraft(prev => prev?.map((d, i) => i === di ? { ...d, diuresis: { value, source: value ? 'manual' : 'empty' } } : d) ?? null); }} />
        </div>}
      </div>)}
      <button onClick={download} disabled={stale || busy} className="w-full min-h-12 bg-emerald-600 rounded-xl font-bold flex gap-2 justify-center items-center disabled:opacity-40"><Download size={18} />{busy ? 'Создаём PDF…' : 'Скачать PDF'}</button>
      {saved && <p role="status" className="text-emerald-300 text-sm">PDF создан. Проверьте загрузки браузера.</p>}
    </div>}
    {error && <p role="alert" className="p-3 bg-red-950/50 text-red-300 rounded-xl text-sm">{error}</p>}
  </section>;
}
