# Compila la PWA y la sirve con Caddy (HTTPS automático).
#   docker build -f apps/web/Dockerfile .

# #region Compilación
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
COPY apps/api/package.json apps/api/package.json
RUN npm ci --no-audit --no-fund --ignore-scripts && npm run build -w @pos/shared && npm run build -w @pos/web
# #endregion

# #region Servidor
FROM caddy:2
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv/web
# #endregion
