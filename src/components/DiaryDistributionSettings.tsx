import { createDiaryDistribution, type DiaryDistribution, type DiarySettings } from '../diary';

interface Props {
  settings: DiarySettings;
  onChange: (distribution: DiaryDistribution) => void;
}

export function DiaryDistributionSettings({ settings, onChange }: Props) {
  const value = settings.distribution ?? createDiaryDistribution(settings.exchangeTimes.length);
  const change = <K extends keyof DiaryDistribution>(key: K, next: DiaryDistribution[K]) => onChange({ ...value, [key]: next });
  const numberField = (key: 'systolicMin' | 'systolicMax' | 'diastolicMin' | 'diastolicMax' | 'weightEnd' | 'weightFluctuation' | 'temperatureMin' | 'temperatureMax', label: string, placeholder = 'Не менять') => (
    <label className="block text-sm text-slate-300">{label}
      <input type="number" step={key.startsWith('systolic') || key.startsWith('diastolic') ? '1' : '0.1'} value={value[key]}
        onChange={event => change(key, event.target.value)} placeholder={placeholder} className="mt-1 w-full min-w-0 rounded-xl px-3 py-2" />
    </label>
  );
  const ufRanges = settings.exchangeTimes.map((_, i) => value.ufRanges[i] ?? { min: '', max: '' });
  const ufTotals = ufRanges.map(range => ({
    min: Number(range.min.trim() || settings.averageUF || NaN), max: Number(range.max.trim() || settings.averageUF || NaN),
  }));
  const showTotals = ufTotals.every(range => Number.isFinite(range.min) && Number.isFinite(range.max) && range.min <= range.max);
  const weightChange = Number(value.weightEnd) - Number(settings.weight);

  return <section className="space-y-4 border-t border-slate-700 pt-4" aria-label="Распределение значений">
    <label className="flex gap-3 items-center min-h-11 cursor-pointer">
      <input type="checkbox" checked={value.enabled} onChange={event => change('enabled', event.target.checked)} className="w-5 h-5 shrink-0 accent-emerald-500" />
      <span className="font-medium">Варьировать заполнение в заданных пределах</span>
    </label>
    {value.enabled && <>
      <p className="text-sm text-slate-400">Задайте собственные диапазоны. Пустой диапазон использует значение по умолчанию. Внесённые измерения сохраняются.</p>
      <fieldset className="space-y-3">
        <legend className="font-bold text-sm mb-3">УФ каждого обмена</legend>
        <p className="text-xs text-slate-400">Это объём за один обмен. Суточная УФ — сумма обменов.</p>
        {ufRanges.map((range, i) => <div key={i} className="rounded-xl bg-slate-800/40 p-3 space-y-2">
          <p className="text-sm font-medium">Обмен {i + 1} · {settings.exchangeTimes[i] || 'время не задано'}</p>
          <div className="grid grid-cols-2 gap-3">{(['min', 'max'] as const).map(bound => <label key={bound} className="text-sm text-slate-300">
            УФ обмена {i + 1}: {bound === 'min' ? 'от' : 'до'}, мл
            <input type="number" step="any" value={range[bound]} placeholder="По умолчанию" onChange={event => onChange({ ...value,
              ufRanges: ufRanges.map((current, index) => index === i ? { ...current, [bound]: event.target.value } : current),
            })} className="mt-1 w-full min-w-0 rounded-xl px-3 py-2" />
          </label>)}</div>
        </div>)}
        {showTotals && <p className="text-sm text-emerald-300">УФ за сутки по этим настройкам: {ufTotals.reduce((sum, range) => sum + range.min, 0).toFixed(0)}–{ufTotals.reduce((sum, range) => sum + range.max, 0).toFixed(0)} мл. Внесённые обмены заменяют расчётные.</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Округление УФ, мл<input type="number" min="1" max="1000" value={value.ufStep} onChange={event => change('ufStep', Number(event.target.value))} className="mt-1 w-full rounded-xl px-3 py-2" /></label>
          <label className="text-sm">Сдвиг времени, ±мин<input type="number" min="0" max="720" value={value.timeJitterMinutes} onChange={event => change('timeJitterMinutes', Number(event.target.value))} className="mt-1 w-full rounded-xl px-3 py-2" /></label>
        </div>
      </fieldset>
      <fieldset className="space-y-3 border-t border-slate-800 pt-4">
        <legend className="font-bold text-sm pt-4">Давление: низкие и высокие значения</legend>
        <p className="text-xs text-slate-400">Верхнее и нижнее давление изменяются согласованно в заданных пределах, с округлением до 10 мм рт. ст.</p>
        <div className="grid grid-cols-2 gap-3">
          {numberField('systolicMin', 'Верхнее АД: от, мм рт. ст.')}{numberField('systolicMax', 'Верхнее АД: до, мм рт. ст.')}
          {numberField('diastolicMin', 'Нижнее АД: от, мм рт. ст.')}{numberField('diastolicMax', 'Нижнее АД: до, мм рт. ст.')}
        </div>
      </fieldset>
      <fieldset className="space-y-3 border-t border-slate-800 pt-4">
        <legend className="font-bold text-sm pt-4">Изменение веса за период</legend>
        <p className="text-xs text-slate-400">Начальный вес задаётся выше. Конечный вес ниже начального — снижение, выше — набор. Отклонения добавляют колебания между этими датами.</p>
        <div className="grid grid-cols-2 gap-3">{numberField('weightEnd', 'Вес в конце периода, кг', 'Как в начале')}{numberField('weightFluctuation', 'Колебания веса, ±кг', '0')}</div>
        {settings.weight && value.weightEnd && Number.isFinite(weightChange) && <p className="text-sm text-sky-300">Тренд: {weightChange === 0 ? 'стабильный вес' : `${weightChange > 0 ? 'набор' : 'снижение'} на ${Math.abs(weightChange).toFixed(1)} кг за период`}.</p>}
      </fieldset>
      <fieldset className="border-t border-slate-800 pt-4">
        <legend className="font-bold text-sm pt-4 mb-3">Температура тела</legend>
        <div className="grid grid-cols-2 gap-3">{numberField('temperatureMin', 'Температура: от, °C')}{numberField('temperatureMax', 'Температура: до, °C')}</div>
      </fieldset>
      <div className="rounded-xl border border-slate-700 p-3 space-y-2">
        <button type="button" onClick={() => change('seed', (value.seed + 1) >>> 0)} className="min-h-11 w-full rounded-xl bg-slate-800 px-3 text-sm font-medium">Подобрать другие значения</button>
        <p className="text-xs text-slate-400">Меняет расчётное заполнение при следующей пересборке. Пересборка сбрасывает ручные правки предпросмотра.</p>
      </div>
    </>}
  </section>;
}
