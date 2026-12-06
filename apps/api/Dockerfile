FROM node:22-alpine AS builder
WORKDIR /app
RUN npm install -g pnpm@12.21.0

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/sdk/package.json packages/sdk/
COPY packages/clubroster/package.json packages/clubroster/
COPY apps/api/package.json apps/api/
COPY apps/console/package.json apps/console/

RUN pnpm install --frozen-lockfile

COPY packages/ packages/
COPY apps/ apps/

RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN npm install -g pnpm@12.21.0

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml /app/pnpm-lock.yaml ./
COPY --from=builder /app/packages/shared/package.json packages/shared/
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/packages/sdk/package.json packages/sdk/
COPY --from=builder /app/packages/sdk/dist packages/sdk/dist
COPY --from=builder /app/packages/clubroster/package.json packages/clubroster/
COPY --from=builder /app/apps/console/package.json apps/console/
COPY --from=builder /app/apps/console/dist apps/console/dist
COPY --from=builder /app/apps/api/package.json apps/api/
COPY --from=builder /app/apps/api/dist apps/api/dist

RUN pnpm install --prod --filter @clubroster/api... --frozen-lockfile

WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/server.js"]
