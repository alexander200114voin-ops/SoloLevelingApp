"""
Модуль работы с SQLite.

Структура БД (3 таблицы для Охотника):
- hunter_profile:     профиль (id, name, weight, height, age, fitness_goal, language)
- hunter_progress:    прогресс (level, xp, gold, stat_points, title_ru/en, stats)
- hunter_daily_state: состояние дня (last_rollover_date, last_gate_date, penalty*, system_message, active_shadow)

Плюс вспомогательные таблицы:
- global_registry, daily_progress, extracted_shadows, gate_raids, daily_history, chat_history

Ключевой принцип: load_profile_dict() возвращает ПЛОСКИЙ dict, склеенный из 3 таблиц.
Поэтому services.py и main.py работают с p["level"], p["penalty"] и т.д. — как раньше.
Внутри — 3 таблицы, снаружи — как одна.

МИГРАЦИЯ: не поддерживается. Перед применением новой структуры удали hunter.db.
"""

import sqlite3
import datetime
import math

DB_PATH = "hunter.db"


def get_db_connection():
    """Открывает соединение с row_factory=Row (доступ по имени колонки)."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """
    Инициализирует БД: создаёт таблицы, заполняет дефолты.

    ВАЖНО: миграция старой структуры НЕ поддерживается.
    Перед применением новой структуры удали hunter.db — init_db создаст свежую.

    Вызывается один раз при старте (lifespan в main.py).
    """
    with sqlite3.connect(DB_PATH) as conn:
        cursor = conn.cursor()

        # 1. Глобальный реестр шаблонов квестов
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS global_registry (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT UNIQUE, label_ru TEXT, label_en TEXT,
                target_base REAL, unit_ru TEXT, unit_en TEXT, type TEXT,
                is_ai_controlled INTEGER DEFAULT 1
            )
        """)

        # 2. Профиль Охотника (только профиль)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS hunter_profile (
                id INTEGER PRIMARY KEY,
                name TEXT,
                weight REAL,
                height REAL,
                age INTEGER,
                fitness_goal TEXT,
                language TEXT
            )
        """)

        # 3. Прогресс и статы
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS hunter_progress (
                hunter_id INTEGER PRIMARY KEY,
                level INTEGER,
                xp INTEGER,
                xp_needed INTEGER,
                gold INTEGER,
                stat_points INTEGER,
                title_ru TEXT,
                title_en TEXT,
                strength INTEGER,
                agility INTEGER,
                intelligence INTEGER,
                dexterity INTEGER,
                FOREIGN KEY (hunter_id) REFERENCES hunter_profile(id)
            )
        """)

        # 4. Состояние дня (penalty, даты, активная тень)
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS hunter_daily_state (
                hunter_id INTEGER PRIMARY KEY,
                last_rollover_date TEXT,
                last_gate_date TEXT,
                penalty INTEGER DEFAULT 0,
                penalty_quest_key TEXT,
                penalty_progress REAL DEFAULT 0,
                penalty_target REAL DEFAULT 0,
                system_message TEXT,
                active_shadow TEXT,
                FOREIGN KEY (hunter_id) REFERENCES hunter_profile(id)
            )
        """)

        # 5. Текущий прогресс квестов на сегодня
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS daily_progress (
                key TEXT PRIMARY KEY, progress REAL, target REAL, completed INTEGER,
                rewarded INTEGER DEFAULT 0
            )
        """)

        # 6. Теневая армия
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS extracted_shadows (
                shadow_id TEXT PRIMARY KEY,
                extracted_at TEXT
            )
        """)

        # 7. История рейдов
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS gate_raids (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT, rank TEXT, label TEXT, success INTEGER, gold_change INTEGER, xp_change INTEGER
            )
        """)

        # 8. История квестов
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS daily_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, quest_key TEXT, final_progress REAL, final_target REAL
            )
        """)

        # 9. История чата
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS chat_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT, sender TEXT, message_text TEXT
            )
        """)

        # --- Заполнение дефолтов ---
        cursor.execute("SELECT COUNT(*) FROM global_registry")
        if cursor.fetchone()[0] == 0:
            defaults = [
                ("pushups", "Отжимания", "Push-ups", 50.0, "раз", "reps", "strength", 1),
                ("running", "Бег", "Running", 5.0, "км", "km", "agility", 1),
                ("studying", "Учеба", "Studying", 60.0, "мин", "min", "intelligence", 0),
                ("coding", "Кодинг", "Coding", 90.0, "мин", "min", "dexterity", 0)
            ]
            cursor.executemany("INSERT INTO global_registry (key, label_ru, label_en, target_base, unit_ru, unit_en, type, is_ai_controlled) VALUES (?,?,?,?,?,?,?,?)", defaults)

        # Дефолтный профиль (только если hunter_profile пуст)
        cursor.execute("SELECT COUNT(*) FROM hunter_profile")
        if cursor.fetchone()[0] == 0:
            cursor.execute("""
                INSERT INTO hunter_profile (id, name, weight, height, age, fitness_goal, language)
                VALUES (1, 'Sung Jinwoo', 70.0, 170.0, 25, 'all-round', 'ru')
            """)
            cursor.execute("""
                INSERT INTO hunter_progress (hunter_id, level, xp, xp_needed, gold, stat_points,
                                             title_ru, title_en, strength, agility, intelligence, dexterity)
                VALUES (1, 1, 0, 100, 100, 5, 'Охотник E-ранга', 'E-Rank Hunter', 10, 10, 10, 10)
            """)
            cursor.execute("""
                INSERT INTO hunter_daily_state (hunter_id, last_rollover_date, last_gate_date,
                                                 penalty, penalty_quest_key, penalty_progress, penalty_target,
                                                 system_message, active_shadow)
                VALUES (1, NULL, NULL, 0, NULL, 0.0, 0.0, 'System initialized.', NULL)
            """)
        conn.commit()


def load_profile_dict() -> dict:
    """
    Загружает полный профиль Охотника, склеивая 3 таблицы в ПЛОСКИЙ dict.

    Возвращает dict со всеми полями, которые ожидают services.py и main.py:
    name, level, xp, xp_needed, gold, stat_points, title_ru, title_en,
    strength, agility, intelligence, dexterity, language, penalty,
    system_message, last_gate_date, active_shadow, weight, height, age,
    fitness_goal, last_rollover_date, penalty_quest_key, penalty_progress,
    penalty_target, shadows_owned (из extracted_shadows).

    Если профиля нет — возвращает {}.
    """
    with get_db_connection() as conn:
        row = conn.execute("""
            SELECT
                p.id, p.name, p.weight, p.height, p.age, p.fitness_goal, p.language,
                pr.level, pr.xp, pr.xp_needed, pr.gold, pr.stat_points,
                pr.title_ru, pr.title_en, pr.strength, pr.agility, pr.intelligence, pr.dexterity,
                ds.last_rollover_date, ds.last_gate_date, ds.penalty,
                ds.penalty_quest_key, ds.penalty_progress, ds.penalty_target,
                ds.system_message, ds.active_shadow
            FROM hunter_profile p
            LEFT JOIN hunter_progress pr ON pr.hunter_id = p.id
            LEFT JOIN hunter_daily_state ds ON ds.hunter_id = p.id
            WHERE p.id = 1
        """).fetchone()

        if not row:
            return {}

        p = dict(row)
        # Тени (отдельная таблица)
        shadow_rows = conn.execute("SELECT shadow_id FROM extracted_shadows").fetchall()
        p["shadows_owned"] = [r["shadow_id"] for r in shadow_rows]
        return p


def save_profile_dict(p: dict):
    """
    Сохраняет профиль Охотника, распределяя поля по 3 таблицам.

    - hunter_profile: name, weight, height, age, fitness_goal, language
    - hunter_progress: level, xp, xp_needed, gold, stat_points, title_ru/en, stats
    - hunter_daily_state: last_rollover_date, last_gate_date, penalty*,
                          system_message, active_shadow

    Использует p.get(...) для полей, которые могут отсутствовать (защита от KeyError).
    """
    with get_db_connection() as conn:
        conn.execute("""
            UPDATE hunter_profile SET
                name = ?, weight = ?, height = ?, age = ?, fitness_goal = ?, language = ?
            WHERE id = 1
        """, (p["name"], p["weight"], p["height"], p["age"], p["fitness_goal"], p["language"]))

        conn.execute("""
            UPDATE hunter_progress SET
                level = ?, xp = ?, xp_needed = ?, gold = ?, stat_points = ?,
                title_ru = ?, title_en = ?,
                strength = ?, agility = ?, intelligence = ?, dexterity = ?
            WHERE hunter_id = 1
        """, (p["level"], p["xp"], p["xp_needed"], p["gold"], p["stat_points"],
              p["title_ru"], p["title_en"],
              p["strength"], p["agility"], p["intelligence"], p["dexterity"]))

        conn.execute("""
            UPDATE hunter_daily_state SET
                last_rollover_date = ?, last_gate_date = ?, penalty = ?,
                penalty_quest_key = ?, penalty_progress = ?, penalty_target = ?,
                system_message = ?, active_shadow = ?
            WHERE hunter_id = 1
        """, (p.get("last_rollover_date"), p["last_gate_date"], p["penalty"],
              p.get("penalty_quest_key"), p.get("penalty_progress", 0.0), p.get("penalty_target", 0.0),
              p["system_message"], p.get("active_shadow")))
        conn.commit()


def get_all_global_quests() -> list:
    """Возвращает все шаблоны квестов из global_registry."""
    with get_db_connection() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM global_registry").fetchall()]


def get_daily_progress_list() -> list:
    """
    Возвращает список квестов на сегодня (daily_progress + global_registry).

    Для каждого глобального квеста подтягивает progress/target/completed/rewarded.
    Если в daily_progress нет строки — возвращает дефолт (progress=0, target=target_base).
    """
    with get_db_connection() as conn:
        progress_rows = conn.execute("SELECT * FROM daily_progress").fetchall()
        progress_map = {r["key"]: r for r in progress_rows}

        global_quests = get_all_global_quests()
        result = []
        for g in global_quests:
            prog = progress_map.get(g["key"], {"progress": 0.0, "target": g["target_base"], "completed": 0})
            result.append({
                "key": g["key"], "label_ru": g["label_ru"], "label_en": g["label_en"],
                "progress": prog["progress"], "target": prog["target"],
                "unit_ru": g["unit_ru"], "unit_en": g["unit_en"],
                "type": g["type"], "completed": bool(prog["completed"])
            })
        return result


def sync_daily_progress(level: int):
    """
    Гарантирует, что daily_progress содержит ровно те ключи, что в global_registry.

    Что делает:
    - Удаляет осиротевшие ключи.
    - Добавляет недостающие (rewarded = 0 — награда ещё не выдана).
    - Существующие квесты не трогает (прогресс и rewarded сохраняются).

    Когда вызывается:
    - check_daily_rollover (первый вход, день тот же, новый день без штрафа).
    - lift_penalty (после снятия штрафа).
    """
    global_templates = get_all_global_quests()
    with get_db_connection() as conn:
        existing = {r["key"] for r in conn.execute("SELECT key FROM daily_progress").fetchall()}
        valid = {g["key"] for g in global_templates}

        for orphan in existing - valid:
            conn.execute("DELETE FROM daily_progress WHERE key = ?", (orphan,))

        for g in global_templates:
            if g["key"] not in existing:
                scaled_target = math.floor(g["target_base"] * (1 + (level - 1) * 0.08))
                conn.execute(
                    "INSERT INTO daily_progress (key, progress, target, completed, rewarded) VALUES (?, 0.0, ?, 0, 0)",
                    (g["key"], scaled_target)
                )
        conn.commit()