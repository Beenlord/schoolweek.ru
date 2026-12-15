#!/bin/bash
set -e

chown -R www:www /app/bootstrap/cache/ /app/storage/
chmod -R 775 /app/bootstrap/cache/ /app/storage/

# Старый кэш пакетов может ссылаться на зависимости предыдущего образа.
rm -f /app/bootstrap/cache/packages.php /app/bootstrap/cache/services.php
composer dump-autoload --no-interaction --optimize

if [[ -z "${APP_KEY:-}" ]] && ! grep -q '^APP_KEY=base64:' .env; then
    php artisan key:generate
fi

php artisan migrate --force

php artisan cache:clear
php artisan route:clear

php artisan queue:work &
queue_pid=$!
php artisan schedule:work &
schedule_pid=$!
"$@" &
web_pid=$!

stop_services() {
    kill "$web_pid" "$queue_pid" "$schedule_pid" 2>/dev/null || true
    wait "$web_pid" "$queue_pid" "$schedule_pid" 2>/dev/null || true
}

trap stop_services EXIT
trap 'exit 0' INT TERM
wait -n "$web_pid" "$queue_pid" "$schedule_pid"
