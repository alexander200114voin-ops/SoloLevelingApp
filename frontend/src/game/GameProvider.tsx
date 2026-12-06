import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { EncounterResult, GateDef, HunterState, QuestKey, StatKey, StatBlock } from '@/game/types';
import { freshHunter, enterGate as enterGateEngine, buyShadow as buyShadowEngine, setActiveShadow as setActiveShadowEngine } from '@/game/engine';


const API_URL = 'http://127.0.0.1:8000/api';

export interface Toast {
  id: number;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'warn' | 'danger';
}

interface GameApi {
  state: HunterState;
  ready: boolean;
  toasts: Toast[];
  shadowsConfig: Record<string, Partial<StatBlock>> | null;
  dismissToast: (id: number) => void;
  pushToast: (t: Omit<Toast, 'id'>) => void;
  syncWithServer: () => Promise<void>;
  incrementStat: (key: StatKey) => void;
  advanceQuest: (key: QuestKey, amount: number) => void;
  clearPenalty: () => void;
  enterGate: (gate: GateDef) => Promise<EncounterResult | null>;
  buyShadow: (shadowId: string) => void;
  setActiveShadow: (shadowId: string | null) => void;
  reset: () => void;
}

const GameContext = createContext<GameApi | null>(null);

export function useGame(): GameApi {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
  return ctx;
}

export function GameProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<HunterState>(freshHunter);
  const [ready, setReady] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [shadowsConfig, setShadowsConfig] = useState<Record<string, Partial<StatBlock>> | null>(null);

  // Синхронизация состояния с реляционной базой данных FastAPI
  const syncWithServer = async () => {
    try {
      const res = await fetch(`${API_URL}/hunter`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });
      if (res.ok) {
        const data = await res.json();
        setState(data);
      }
    } catch (err) { 
      console.error("Сбой синхронизации с ядром Системы", err); 
    }
  };

  useEffect(() => {
  syncWithServer().then(() => setReady(true));
  // ДОБАВЛЕНО: загрузка конфига теней с бэка (единый источник правды)
  fetch(`${API_URL}/shadows/config`)
    .then((r) => r.ok ? r.json() : null)
    .then((data) => { if (data) setShadowsConfig(data); })
    .catch(() => { /* fallback на GAME_MODEL.shadows */ });
}, []);

  const pushToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { ...t, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const api: GameApi = {
    state,
    ready,
    toasts,
    shadowsConfig,
    dismissToast,
    pushToast,
    syncWithServer,
    incrementStat: async (key) => {
      try {
        const res = await fetch(`${API_URL}/hunter/train`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stat_key: key })
        });
        if (res.ok) {
          setState(await res.json());
          pushToast({ title: 'Attribute Upgraded', body: `Your ${key} has increased.`, tone: 'success' });
        }
      } catch (err) { console.error(err); }
    },
    
    advanceQuest: async (key, amount) => {
      try {
        const res = await fetch(`${API_URL}/quests/progress`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quest_key: key, amount })
        });
        if (res.ok) {
          const data = await res.json();
          setState(data);
          pushToast({ title: 'Progress Logged', body: `Directive payload transmitted successfully.`, tone: 'info' });
        }
      } catch (err) { console.error(err); }
    },
    
    clearPenalty: async () => {
      try {
        const res = await fetch(`${API_URL}/system/clear-penalty`, { method: 'POST' });
        if (res.ok) {
          setState(await res.json());
          pushToast({ title: 'Penalty Lifted', body: 'The System acknowledges your discipline.', tone: 'info' });
        }
      } catch (err) { console.error(err); }
    },
        
    enterGate: async (gate) => {
      try {
        const res = await fetch(`${API_URL}/gates/raid`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rank: gate.rank,
            label: gate.label,
            min_level: gate.minLevel,
            stat_used: gate.statUsed,
            gold_reward: gate.goldReward,
            xp_reward: gate.xpReward,
            success_rate_base: gate.successRateBase
          })
        });

        // ИЗМЕНЕНО: возвращаем outcome с бэка (а не только setState).
        // Это чинит «два разных результата» в Gates.tsx: фронт больше не симулирует.
        if (res.ok) {
          const data = await res.json();
          setState(data.state);
          pushToast({
            title: data.outcome.success ? 'GATE CLEARED' : 'GATE FAILED',
            body: data.outcome.narrative,
            tone: data.outcome.success ? 'success' : 'danger'
          });
          return data.outcome;
        }

        // ДОБАВЛЕНО: обработка ошибок бэка (400 — уже рейдил, недостаточный уровень и т.д.)
        let detail = 'Raid failed';
        try {
          const errData = await res.json();
          detail = errData.detail || detail;
        } catch { /* ignore */ }
        pushToast({ title: 'RAID REJECTED', body: detail, tone: 'warn' });
        return null;
      } catch (err) {
        console.error("Сбой штурма Врат данжа", err);
        pushToast({ title: 'NETWORK ERROR', body: 'Failed to contact System core.', tone: 'danger' });
        return null;
      }
    },

    // ИСПРАВЛЕНО: Покупка теней через FastAPI
    buyShadow: async (shadowId) => {
      try {
        const sDef = GAME_MODEL.shadows.find(s => s.id === shadowId);
        if (!sDef) return;

        const res = await fetch(`${API_URL}/shadows/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shadow_id: shadowId, cost: sDef.cost })
        });
        
        if (res.ok) {
          setState(await res.json());
          pushToast({ title: 'ARISE', body: 'The soul has been bound to your Shadow Army.', tone: 'success' });
        } else {
          pushToast({ title: 'Extraction Failed', body: 'Insufficient Gold treasury.', tone: 'warn' });
        }
      } catch (err) { console.error(err); }
    },

    // ИСПРАВЛЕНО: Смена активной тени через FastAPI
    setActiveShadow: async (shadowId) => {
      try {
        const res = await fetch(`${API_URL}/shadows/deploy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shadow_id: shadowId })
        });
        if (res.ok) {
          setState(await res.json());
          if (shadowId) pushToast({ title: 'Shadow Deployed', body: 'Passive stat multipliers active.', tone: 'info' });
        }
      } catch (err) { console.error(err); }
    },

    reset: () => {}
  };

  return <GameContext.Provider value={api}>{children}</GameContext.Provider>;
}

