# Se construye desde la raíz del repositorio (necesita packages/shared):
#   docker build -f apps/api/Dockerfile .

# #region Compilación
FROM node:25-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web/package.json apps/web/package.json
RUN npm ci --no-audit --no-fund
RUN npm run build -w @pos/api
# #endregion

# #region Dependencias de producción
FROM build AS prod-deps
RUN npm prune --omit=dev --no-audit --no-fund
# #endregion

# #region Imagen final (sin herramientas de compilación, usuario sin privilegios)
FROM node:25-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
WORKDIR /app/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
# #endregion
