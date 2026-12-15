FROM vovikko/alpine-php-fpm:8.4 AS vendor

WORKDIR /tmp
COPY composer.json composer.lock ./

RUN composer install \
    --no-scripts \
    --prefer-dist \
    --no-interaction \
    --optimize-autoloader \
    --ignore-platform-reqs

FROM node:24-alpine AS frontend-build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM vovikko/alpine-php-fpm:8.4 AS app

USER root

WORKDIR /app
COPY . .

RUN dos2unix ./scripts/entrypoint.sh \
    && chmod +x ./scripts/entrypoint.sh

COPY --from=vendor /tmp/vendor /app/vendor

FROM app AS dev

ENTRYPOINT ["./scripts/entrypoint.sh"]
CMD ["php", "artisan", "serve", "--host=0.0.0.0", "--port=8000"]

FROM app AS prod

RUN printf '[www]\nuser = www\ngroup = www\nlisten = 9000\nclear_env = no\n' \
    > /usr/local/etc/php-fpm.d/zz-lemonade.conf

ENTRYPOINT ["./scripts/entrypoint.sh"]
CMD ["php-fpm", "-F"]

FROM caddy:2-alpine AS web

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=frontend-build /app/public/build /srv/frontend/build
COPY --from=frontend-build /app/public/favicon /srv/frontend/favicon
COPY --from=app /app/public/index.php /srv/backend/index.php
