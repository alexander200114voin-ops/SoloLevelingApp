/**
 * Базовые типы игрового домена Solo Leveling.
 * 
 * ВАЖНО: этот файл — единый источник правды для типов на фронте.
 * Если бэкенд (schemas.py) меняет поля — синхронизируй здесь.
 */

/** Ключ характеристики Охотника. */
export type StatKey = 'strength' | 'agility' | 'intelligence' | 'dexterity';

/** Ранг Врат (от E до S). */
export type GateRank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

/** Ключ вкладки в боковом меню. */
export type TabKey = 'profile' | 'quests' | 'gates' | 'shadows' | 'system_chat' | 'admin';

/** Ключ дефолтного квеста. Используется в STEP, TaskIcon, QUEST_KEYS. */
export type QuestKey = 'pushups' | 'running' | 'studying' | 'coding';

/** Блок из четырёх характеристик Охотника. */
export interface StatBlock {
  strength: number;
  agility: number;
  intelligence: number;
  dexterity: number;
}

/**
 * Состояние одного квеста на сегодня.
 * Приходит с бэка в HunterState.daily.quests.
 */
export interface QuestState {
  key: string;
  label_ru: string;
  label_en: string;
  progress: number;
  target: number;
  unit_ru: string;
  unit_en: string;
  type: string;
  completed: boolean;
}

/**
 * Результат рейда во Врата.
 * Приходит с бэка (execute_gate_raid) в ответе POST /api/gates/raid.
 */
export interface EncounterResult {
  success: boolean;
  narrative: string;
  gold: number;
  xp: number;
}

/**
 * Описание Врат (статическая модель, GAME_MODEL.gates).
 * Примечание: encounters используется только для отображения (не для расчёта).
 */
export interface GateDef {
  rank: GateRank;
  label: string;
  minLevel: number;
  goldReward: number;
  xpReward: number;
  successRateBase: number;
  statUsed: StatKey;
  encounters: string[];
}

/**
 * Статическая игровая модель (GAME_MODEL в model.ts).
 * Содержит квесты, теней, врата, титулы. НЕ меняется во время игры.
 */
export interface GameModel {
  quests: { key: QuestKey; label: string; stat: StatKey; target: number; unit: string; verb: string; icon: string }[];
  shadows: { id: string; name: string; epithet: string; rank: GateRank; cost: number; boost: Partial<StatBlock>; blurb: string; icon: string }[];
  gates: GateDef[];
  rankTitles: { rank: GateRank; level: number; title: string }[];
}

/**
 * Полное состояние Охотника. Приходит с бэка (GET /api/hunter).
 * Соответствует HunterStateModel в schemas.py.
 */
export interface HunterState {
  name: string;
  level: number;
  xp: number;
  xp_needed: number;
  gold: number;
  title_ru: string;
  title_en: string;
  stats: StatBlock;
  statPoints: number;
  shadowsOwned: string[];
  activeShadow: string | null;
  lastGateDate: string | null;
  canRaidToday: boolean;
  /** Penalty-поля (вынесены из system_message в Этапе 4). */
  penaltyQuestKey: string | null;
  penaltyProgress: number;
  penaltyTarget: number;
  language: 'ru' | 'en';
  system_message: string | null;
  daily: {
    date: string;
    quests: QuestState[];
    penalty: boolean;
  };
}