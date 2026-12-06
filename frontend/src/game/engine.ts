/**
 * Утилиты и вычисления на фронте.
 * 
 * ВАЖНО: всё, что касается изменения состояния (XP, gold, квесты, рейды) —
 * ДЕЛАЕТСЯ НА БЭКЕ (services.py). Здесь только ПРЕЗЕНТАЦИОННЫЕ вычисления:
 * - totalStats / totalStatWithShadows — для отображения в профиле и Gates.
 * - powerLevel — для SideNav.
 * - canEnterGate — для блокировки кнопки.
 * 
 * Мёртвый код (rolloverDaily, addXp, advanceQuest, enterGate, buyShadow,
 * setActiveShadow, incrementStat, clearPenalty) УДАЛЁН — он дублировал бэк
 * и не использовался в реальном потоке (GameProvider делает fetch).
 */

import { GAME_MODEL, QUEST_KEYS, titleForLevel, xpForLevel } from './model';
import type {
  GateDef,
  HunterState,
  QuestKey,
  StatBlock,
  StatKey,
} from './types';

/**
 * Возвращает сегодняшнюю дату в ISO (YYYY-MM-DD), локально.
 * 
 * Примечание: бэк использует datetime.date.today() — локальную дату сервера.
 * Если сервер и клиент в разных TZ — даты могут расходиться. См. Этап 6 (P2).
 */
export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Создаёт пустой daily на указанную дату.
 * 
 * Используется в freshHunter() как fallback до syncWithServer.
 * После syncWithServer state.daily заменяется на бэковский.
 * 
 * @param date - ISO-дата (по умолчанию — сегодня)
 * @returns daily с квестами из QUEST_KEYS, progress=0, completed=false
 */
export function freshDaily(date = todayStr()): HunterState['daily'] {
  return {
    date,
    penalty: false,
    quests: QUEST_KEYS.map((k) => {
      // Находим def в GAME_MODEL, чтобы заполнить label/target/unit
      const def = GAME_MODEL.quests.find((q) => q.key === k);
      return {
        key: k,
        label_ru: def?.label ?? k,
        label_en: def?.label ?? k,
        progress: 0,
        target: def?.target ?? 50,
        unit_ru: def?.unit ?? 'раз',
        unit_en: def?.unit ?? 'reps',
        type: def?.stat ?? 'strength',
        completed: false,
      };
    }),
  };
}

/**
 * Создаёт дефолтное состояние Охотника.
 * 
 * Используется в GameProvider как начальное значение useState.
 * После syncWithServer state заменяется на бэковский.
 * 
 * ВАЖНО: должен соответствовать HunterState (все поля обязательны).
 * Если добавляешь поле в HunterState — добавь и здесь.
 */
export function freshHunter(): HunterState {
  const level = 1;
  return {
    name: 'Sung Jinwoo',
    level,
    xp: 0,
    xp_needed: xpForLevel(level),
    gold: 100,
    title_ru: 'Охотник E-ранга',
    title_en: titleForLevel(level),
    stats: { strength: 10, agility: 10, intelligence: 10, dexterity: 10 },
    statPoints: 5,
    shadowsOwned: [],
    activeShadow: null,
    lastGateDate: null,
    canRaidToday: true,
    penaltyQuestKey: null,
    penaltyProgress: 0,
    penaltyTarget: 0,
    language: 'ru',
    system_message: 'System initialized.',
    daily: freshDaily(),
  };
}

/**
 * Суммарное значение стата с учётом бонусов ВСЕХ извлечённых теней.
 * 
 * ВАЖНО: бэк (services.get_total_stats_with_shadows) использует ТУ ЖЕ логику
 * (бонус от всех shadowsOwned, а не только от activeShadow). Если меняешь —
 * меняй в обоих местах, иначе UI будет врать (WIN% в Gates не совпадёт с бэком).
 * 
 * @param state - текущее состояние Охотника
 * @param key - ключ стата (strength/agility/intelligence/dexterity)
 * @returns базовое значение + сумма бонусов от всех shadowsOwned
 */


/**
 * Суммарное значение стата с учётом бонусов ВСЕХ извлечённых теней.
 * 
 * ИЗМЕНЕНО: использует shadowsConfig (с бэка) как источник правды.
 * Если shadowsConfig = null (API недоступен) — fallback на GAME_MODEL.shadows.
 * 
 * ВАЖНО: бэк (services.get_total_stats_with_shadows) использует ТУ ЖЕ логику
 * (бонус от всех shadowsOwned). Если меняешь — меняй в обоих местах.
 * 
 * @param state - текущее состояние Охотника
 * @param key - ключ стата
 * @param shadowsConfig - конфиг с бэка (null = fallback на GAME_MODEL)
 */
export function totalStatWithShadows(
  state: HunterState,
  key: StatKey,
  shadowsConfig: Record<string, Partial<StatBlock>> | null = null
): number {
  let total = state.stats[key];
  for (const shadowId of state.shadowsOwned) {
    if (shadowsConfig) {
      // Источник правды — бэк
      total += (shadowsConfig[shadowId]?.[key] as number) ?? 0;
    } else {
      // Fallback — GAME_MODEL
      const shadow = GAME_MODEL.shadows.find((s) => s.id === shadowId);
      if (shadow) total += shadow.boost[key] ?? 0;
    }
  }
  return total;
}

/**
 * Суммарные статы (все 4) с учётом бонусов теней.
 * Используется в HunterProfile для отображения, в Gates для WIN%.
 */
export function totalStats(
  state: HunterState,
  shadowsConfig: Record<string, Partial<StatBlock>> | null = null
): StatBlock {
  return {
    strength: totalStatWithShadows(state, 'strength', shadowsConfig),
    agility: totalStatWithShadows(state, 'agility', shadowsConfig),
    intelligence: totalStatWithShadows(state, 'intelligence', shadowsConfig),
    dexterity: totalStatWithShadows(state, 'dexterity', shadowsConfig),
  };
}

/**
 * Power Level — «общая мощь» Охотника.
 * Формула: level * 10 + сумма всех стат (с бонусами теней).
 * Используется в SideNav (PWR).
 */
export function powerLevel(
  state: HunterState,
  shadowsConfig: Record<string, Partial<StatBlock>> | null = null
): number {
  const t = totalStats(state, shadowsConfig);
  return state.level * 10 + t.strength + t.agility + t.intelligence + t.dexterity;
}

/**
 * Проверяет, может ли Охотник войти в Врата.
 * 
 * ВАЖНО: проверяет ТОЛЬКО уровень. «Уже рейдил сегодня» — определяется
 * state.canRaidToday (с бэка, по gate_raids). НЕ проверяй lastGateDate
 * (он теперь только дата рейда, но не индикатор «рейдил ли сегодня»).
 * 
 * @param state - текущее состояние
 * @param gate - Врата
 * @returns true, если уровень достаточен
 */
export function canEnterGate(state: HunterState, gate: GateDef): boolean {
  return state.level >= gate.minLevel;
}