#!/usr/bin/env bash
#
# Бэкап БД hunter.db с автосозданием папки backup/.
#
# Использование:
#   ./backup_db.sh              # бэкап в backup/hunter_YYYYMMDD_HHMMSS.db
#   ./backup_db.sh my_name      # бэкап в backup/my_name.db (перезапишет)
#
# Что делает:
# 1. Проверяет, что backend/hunter.db существует.
# 2. Создаёт папку backup/ (если её нет).
# 3. Копирует hunter.db в backup/ с датой в имени (или заданным именем).
# 4. Показывает размер бэкапа.

set -e  # exit on error

# Пути (скрипт лежит в корне проекта)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_PATH="$SCRIPT_DIR/backend/hunter.db"
BACKUP_DIR="$SCRIPT_DIR/backup"

# Проверка: БД существует?
if [ ! -f "$DB_PATH" ]; then
    echo "❌ Ошибка: БД не найдена: $DB_PATH"
    echo "   Запусти бэк один раз, чтобы init_db создал её."
    exit 1
fi

# Создаём папку backup/, если её нет
if [ ! -d "$BACKUP_DIR" ]; then
    echo "📁 Папка backup/ не найдена — создаю..."
    mkdir -p "$BACKUP_DIR"
fi

# Имя бэкапа: аргумент или hunter_YYYYMMDD_HHMMSS.db
if [ -n "$1" ]; then
    BACKUP_FILE="$BACKUP_DIR/$1.db"
else
    TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
    BACKUP_FILE="$BACKUP_DIR/hunter_${TIMESTAMP}.db"
fi

# Копируем
cp "$DB_PATH" "$BACKUP_FILE"

# Показываем результат
SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
echo "✅ Бэкап создан: $BACKUP_FILE ($SIZE)"
echo "   Всего бэкапов: $(ls -1 "$BACKUP_DIR"/*.db 2>/dev/null | wc -l)"