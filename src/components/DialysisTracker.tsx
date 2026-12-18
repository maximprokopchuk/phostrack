import React, { useState, useEffect } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { DialysisExchange, DailyVitals, DayRecord } from '../types';
import { hasValidMeasurements, hasUniqueIds, isExchange, isVitals, normalizeExchanges } from '../storageValidation';
import { STORAGE_KEYS } from '../constants';
import { Plus, Trash2, Activity, Scale, Droplets, Clock, Save, Thermometer } from 'lucide-react';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';

function loadArray<T>(key: string): { values: T[]; error: boolean } {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { values: [], error: false };
    const data = JSON.parse(raw);
    const validate = key === STORAGE_KEYS.EXCHANGES ? isExchange : key === STORAGE_KEYS.VITALS ? isVitals : hasValidMeasurements;
    if (!Array.isArray(data) || !data.every(validate) || !hasUniqueIds(data)) return { values: [], error: true };
    return { values: key === STORAGE_KEYS.EXCHANGES ? normalizeExchanges(data) as T[] : data, error: false };
  } catch { return { values: [], error: true }; }
}

interface DialysisTrackerProps {
  dayStart: number;
}

export const DialysisTracker: React.FC<DialysisTrackerProps> = ({ dayStart }) => {
  const [loaded] = useState(() => ({ exchanges: loadArray<DialysisExchange>(STORAGE_KEYS.EXCHANGES), vitals: loadArray<DailyVitals>(STORAGE_KEYS.VITALS), history: loadArray<DayRecord>(STORAGE_KEYS.DAY_HISTORY) }));
  const [loadError, setLoadError] = useState(loaded.exchanges.error || loaded.vitals.error || loaded.history.error);
  const [history, setHistory] = useState(loaded.history.values);
  const [writeError, setWriteError] = useState(false);
  const [exchanges, setExchanges] = useState<DialysisExchange[]>(loaded.exchanges.values);
  const [vitals, setVitals] = useState<DailyVitals[]>(loaded.vitals.values);
  const [showAddExchange, setShowAddExchange] = useState(false);

  const exchangeDialogRef = useDialogFocus(showAddExchange, () => setShowAddExchange(false));

  // Form states
  const [fill, setFill] = useState('2000');
  const [drain, setDrain] = useState('');
  const [solution, setSolution] = useState('1.5%');

  const [weight, setWeight] = useState('');
  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [temperature, setTemperature] = useState('');
  const [savedPulse, setSavedPulse] = useState(false);

  useEffect(() => {
    const keys: string[] = [STORAGE_KEYS.EXCHANGES, STORAGE_KEYS.VITALS, STORAGE_KEYS.DAY_HISTORY, STORAGE_KEYS.DAY_START];
    const sync = (event?: StorageEvent) => {
      if (event?.key != null && !keys.includes(event.key)) return;
      const nextExchanges = loadArray<DialysisExchange>(STORAGE_KEYS.EXCHANGES);
      const nextVitals = loadArray<DailyVitals>(STORAGE_KEYS.VITALS);
      const nextHistory = loadArray<DayRecord>(STORAGE_KEYS.DAY_HISTORY);
      if (nextExchanges.error || nextVitals.error || nextHistory.error) { setLoadError(true); return; }
      setLoadError(false); setHistory(nextHistory.values);
      setExchanges(nextExchanges.values); setVitals(nextVitals.values);
    };
    window.addEventListener('storage', sync);
    sync();
    return () => window.removeEventListener('storage', sync);
  }, [dayStart]);

  const persist = <T,>(key: string, update: (items: T[]) => T[], setState: (items: T[]) => void) => {
    if (loadError) return false;
    const current = loadArray<T>(key);
    if (current.error) { setLoadError(true); return false; }
    const next = update(current.values);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { setWriteError(true); return false; }
    setState(next); setWriteError(false); return true;
  };

  const addExchange = () => {
    const f = Number(fill);
    const d = Number(drain);
    if (!fill.trim() || !drain.trim() || !Number.isFinite(f) || !Number.isFinite(d) || f < 0 || d < 0) return;
    const newExchange: DialysisExchange = {
      id: crypto.randomUUID(),
      timestamp: Math.max(Date.now(), dayStart),
      fillVolume: f,
      drainVolume: d,
      uf: d - f,
      solutionType: solution
    };
    if (!persist<DialysisExchange>(STORAGE_KEYS.EXCHANGES, items => [newExchange, ...items], setExchanges)) return;
    setShowAddExchange(false);
    setDrain('');
  };

  const deleteExchange = (id: string) => {
    persist<DialysisExchange>(STORAGE_KEYS.EXCHANGES, items => items.filter(e => e.id !== id), setExchanges);
  };

  const validVitals = () => {
    const valid = (value: string, min: number, max: number) => !value || (Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max);
    return Boolean(weight || systolic || diastolic || temperature) && valid(weight, 20, 250) && valid(temperature, 35, 42) && valid(systolic, 60, 250) && valid(diastolic, 40, 150) && Boolean(systolic) === Boolean(diastolic) && (!systolic || Number(systolic) > Number(diastolic));
  };
  const saveVitals = () => {
    if (!validVitals()) return;
    const timestamp = Math.max(Date.now(), dayStart);
    const newVital: DailyVitals = {
      id: crypto.randomUUID(), date: format(timestamp, 'yyyy-MM-dd'), timestamp,
      weight: Number(weight) || 0, systolic: Number(systolic) || 0,
      diastolic: Number(diastolic) || 0, temperature: Number(temperature) || 0,
    };
    if (!persist<DailyVitals>(STORAGE_KEYS.VITALS, items => [newVital, ...items], setVitals)) return;
    setWeight(''); setSystolic(''); setDiastolic(''); setTemperature('');
    setSavedPulse(true);
    setTimeout(() => setSavedPulse(false), 2000);
  };

  const archivedVitalIds = new Set(history.flatMap(day => [...(Array.isArray(day.vitalsHistory) ? day.vitalsHistory : []), ...(day.vitals ? [day.vitals] : [])].map(v => v.id)));
  const todayVitalsHistory = vitals.filter(v => v.timestamp ? v.timestamp >= dayStart : v.date >= format(dayStart, 'yyyy-MM-dd') && v.date <= format(Date.now(), 'yyyy-MM-dd') && !archivedVitalIds.has(v.id));
  const latest = (predicate: (v: DailyVitals) => boolean) => [...todayVitalsHistory].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).find(predicate);
  const latestWeight = latest(v => v.weight > 0);
  const latestPressure = latest(v => v.systolic > 0 && v.diastolic > 0);
  const latestTemperature = latest(v => v.temperature > 0);
  const todayExchanges = exchanges.filter(e => e.timestamp >= dayStart);
  const totalUF = todayExchanges.reduce((sum, e) => sum + e.uf, 0);

  return (
    <div className="space-y-6">
      {loadError && <p role="alert" className="rounded-xl bg-red-950/50 p-4 text-red-200">Не удалось прочитать сохранённые данные. Изменения отключены, чтобы сохранить исходные данные.</p>}
      {writeError && <p role="alert" className="rounded-xl bg-red-950/50 p-4 text-red-200">Не удалось сохранить данные. Проверьте доступное место и попробуйте снова.</p>}
      <fieldset disabled={loadError} className="space-y-6 min-w-0">
      {/* Daily Vitals Summary */}
      <div className="grid grid-cols-3 gap-4">
        <div className="glass-card p-4 rounded-2xl">
          <div className="flex items-center gap-2 text-slate-400 text-xs font-bold uppercase mb-2">
            <Scale className="w-4 h-4 text-blue-400" /> Вес
          </div>
          <div className="flex items-end gap-1">
            <span className="text-2xl font-black text-white">{latestWeight?.weight || '--'}</span>
            <span className="text-xs text-slate-500 mb-1">кг</span>
          </div>
        </div>
        <div className="glass-card p-4 rounded-2xl">
          <div className="flex items-center gap-2 text-slate-400 text-xs font-bold uppercase mb-2">
            <Activity className="w-4 h-4 text-red-400" /> Давление
          </div>
          <div className="flex items-end gap-1">
            <span className="text-xl font-black text-white">
              {latestPressure ? `${latestPressure.systolic}/${latestPressure.diastolic}` : '--/--'}
            </span>
            <span className="text-xs text-slate-500 mb-1">мм</span>
          </div>
        </div>
        <div className="glass-card p-4 rounded-2xl">
          <div className="flex items-center gap-2 text-slate-400 text-xs font-bold uppercase mb-2">
            <Thermometer className="w-4 h-4 text-orange-400" /> Темп.
          </div>
          <div className="flex items-end gap-1">
            <span className="text-2xl font-black text-white">{latestTemperature?.temperature || '--'}</span>
            <span className="text-xs text-slate-500 mb-1">°C</span>
          </div>
        </div>
      </div>

      {/* UF Summary */}
      <div className="glass-card p-6 rounded-3xl relative overflow-hidden">
        <div className="absolute top-0 right-0 p-4 opacity-10">
          <Droplets className="w-24 h-24 text-emerald-500" />
        </div>
        <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Ультрафильтрация за текущий день</h3>
        <div className="flex items-baseline gap-2">
          <span className={`text-5xl font-black ${totalUF >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
            {totalUF > 0 ? `+${totalUF}` : totalUF}
          </span>
          <span className="text-slate-500 font-bold">мл</span>
        </div>
        <p className="text-xs text-slate-400 mt-2">С {format(dayStart, 'dd.MM.yyyy HH:mm')} · Всего обменов: {todayExchanges.length}</p>
      </div>

      {/* Vitals Form */}
      <div className="glass-card p-6 rounded-3xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-white">Замер показателей</h3>
          {(weight || systolic || diastolic || temperature) && (
            <button
              onClick={() => { setWeight(''); setSystolic(''); setDiastolic(''); setTemperature(''); }}
              className="text-[10px] font-bold text-slate-500 hover:text-slate-300 transition-colors uppercase tracking-wide"
            >
              Сброс
            </button>
          )}
        </div>

        {/* Row 1: Weight + Temperature */}
        <div className="grid grid-cols-2 gap-3 mb-3" onKeyDown={e => { if (e.key === 'Enter') saveVitals(); }}>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Scale className="w-3 h-3 text-blue-400" /> Вес, кг
            </label>
            <input
              type="number"
              step="0.1"
              min="20"
              max="250"
              aria-label="Вес, кг"
              value={weight}
              onChange={e => setWeight(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-sm ${weight && (parseFloat(weight) < 20 || parseFloat(weight) > 250) ? 'ring-2 ring-red-500' : ''}`}
              placeholder="70.0"
            />
            {weight && (parseFloat(weight) < 20 || parseFloat(weight) > 250) && (
              <p className="text-[10px] text-red-400">20–250 кг</p>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
              <Thermometer className="w-3 h-3 text-orange-400" /> Температура, °C
            </label>
            <input
              type="number"
              step="0.1"
              min="35"
              max="42"
              aria-label="Температура, °C"
              value={temperature}
              onChange={e => setTemperature(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-sm ${temperature && (parseFloat(temperature) < 35 || parseFloat(temperature) > 42) ? 'ring-2 ring-red-500' : ''}`}
              placeholder="36.6"
            />
            {temperature && (parseFloat(temperature) < 35 || parseFloat(temperature) > 42) && (
              <p className="text-[10px] text-red-400">35.0–42.0 °C</p>
            )}
          </div>
        </div>

        {/* Row 2: Blood pressure group */}
        <div className="space-y-2" onKeyDown={e => { if (e.key === 'Enter') saveVitals(); }}>
          <p className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Activity className="w-3 h-3 text-red-400" /> Артериальное давление, мм рт.ст.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] text-slate-600 uppercase">Систолическое (верхнее)</label>
              <input
                type="number"
                min="60"
                max="250"
                aria-label="Систолическое давление"
              value={systolic}
                onChange={e => setSystolic(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl text-sm ${systolic && (parseInt(systolic) < 60 || parseInt(systolic) > 250) ? 'ring-2 ring-red-500' : ''}`}
                placeholder="120"
              />
              {systolic && (parseInt(systolic) < 60 || parseInt(systolic) > 250) && (
                <p className="text-[10px] text-red-400">60–250</p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-slate-600 uppercase">Диастолическое (нижнее)</label>
              <input
                type="number"
                min="40"
                max="150"
                aria-label="Диастолическое давление"
              value={diastolic}
                onChange={e => setDiastolic(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl text-sm ${diastolic && (parseInt(diastolic) < 40 || parseInt(diastolic) > 150) ? 'ring-2 ring-red-500' : ''}`}
                placeholder="80"
              />
              {diastolic && (parseInt(diastolic) < 40 || parseInt(diastolic) > 150) && (
                <p className="text-[10px] text-red-400">40–150</p>
              )}
            </div>
          </div>
        </div>

        <button onClick={saveVitals} disabled={!validVitals()} className="w-full mt-4 py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 bg-emerald-600 text-white disabled:bg-slate-800 disabled:text-slate-500">
          <Save className="w-4 h-4" />{savedPulse ? 'Сохранено!' : 'Сохранить измерение'}
        </button>
        {(Boolean(systolic) !== Boolean(diastolic) || (systolic && diastolic && Number(systolic) <= Number(diastolic))) && <p className="text-sm text-red-400 mt-2">Укажите оба значения давления: верхнее должно быть выше нижнего.</p>}

      </div>

      <section className="space-y-2" aria-label="История измерений">
        <h3 className="text-sm font-bold text-white">Измерения за день</h3>
        {todayVitalsHistory.length === 0 && <p className="text-sm text-slate-400">Измерений пока нет.</p>}
        {todayVitalsHistory.map(v => <div key={v.id} className="glass-card p-4 rounded-2xl flex justify-between gap-2 text-sm text-slate-300">
          <span>{v.timestamp ? format(v.timestamp, 'HH:mm') : 'Время не указано'} · {[v.weight > 0 && `Вес ${v.weight} кг`, v.systolic > 0 && v.diastolic > 0 && `АД ${v.systolic}/${v.diastolic}`, v.temperature > 0 && `Температура ${v.temperature} °C`].filter(Boolean).join(' · ')}</span>
          <button className="min-w-11 min-h-11 flex items-center justify-center" aria-label={`Удалить измерение ${v.timestamp ? format(v.timestamp, 'HH:mm') : 'без времени'}`} onClick={() => persist<DailyVitals>(STORAGE_KEYS.VITALS, items => items.filter(item => item.id !== v.id), setVitals)}><Trash2 className="w-4 h-4" /></button>
        </div>)}
      </section>
      {/* Exchanges List */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Протокол обменов</h3>
          <button
            onClick={() => setShowAddExchange(true)}
            className="p-2 bg-emerald-600 text-white rounded-full hover:bg-emerald-700 transition-colors"
          >
            <Plus className="w-5 h-5 inline" /> Добавить обмен
          </button>
        </div>

        {todayExchanges.length === 0 && <p className="text-sm text-slate-400">Обменов пока нет.</p>}
        <AnimatePresence>
          {todayExchanges.map((ex, idx) => (
            <motion.div
              key={ex.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="glass-card p-4 rounded-2xl flex items-center justify-between group"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-slate-800 rounded-xl flex items-center justify-center text-slate-400 font-bold text-xs">
                  #{todayExchanges.length - idx}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white">{ex.solutionType}</span>
                    <span className="text-[10px] text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {format(ex.timestamp, 'HH:mm')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Влито: {ex.fillVolume} | Слито: {ex.drainVolume}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <span className={`font-black ${ex.uf >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  {ex.uf > 0 ? `+${ex.uf}` : ex.uf}
                </span>
                <button
                  onClick={() => deleteExchange(ex.id)}
                  aria-label={`Удалить обмен ${format(ex.timestamp, 'HH:mm')}`}
                  className="min-w-11 min-h-11 flex items-center justify-center text-slate-500 hover:text-red-500 transition-all"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Add Exchange Modal */}
      <AnimatePresence>
        {showAddExchange && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAddExchange(false)}
              className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
            />
            <motion.div
              ref={exchangeDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="exchange-dialog-title"
              tabIndex={-1}
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative w-full max-w-sm glass-card p-6 rounded-3xl"
            >
              <h3 id="exchange-dialog-title" className="text-xl font-bold text-white mb-6">Новый обмен</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Раствор</label>
                  <div className="flex gap-2">
                    {['1.5%', '2.5%', '4.25%', 'Экстранил'].map(type => (
                      <button
                        key={type}
                        onClick={() => setSolution(type)}
                        aria-pressed={solution === type}
                        className={`flex-1 py-2 rounded-xl text-[10px] font-bold transition-all ${
                          solution === type ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase">Влито (мл)</label>
                    <input
                      type="number"
                      aria-label="Влито, мл"
              value={fill}
                      onChange={e => setFill(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase">Слито (мл)</label>
                    <input
                      type="number"
                      aria-label="Слито, мл"
              value={drain}
                      onChange={e => setDrain(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl"
                      placeholder="2200"
                    />
                  </div>
                </div>
                <button onClick={() => setShowAddExchange(false)} className="w-full py-3 text-slate-300">Отмена</button>
                <button
                  onClick={addExchange}
                  disabled={!fill.trim() || !drain.trim() || !Number.isFinite(Number(fill)) || !Number.isFinite(Number(drain)) || Number(fill) < 0 || Number(drain) < 0}
                  className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-bold mt-4 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
                >
                  Добавить обмен
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      </fieldset>
    </div>
  );
};
