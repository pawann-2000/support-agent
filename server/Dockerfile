# syntax=docker/dockerfile:1

ARG VP_IMAGE=ghcr.io/voidzero-dev/vite-plus:1.9.0

FROM ${VP_IMAGE} AS build
WORKDIR /app
COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version ./
COPY --chown=vp:vp server/package.json server/
COPY --chown=vp:vp client/package.json client/
RUN vp install --frozen-lockfile --filter server
COPY --chown=vp:vp server/ server/
RUN cd server && vp pack
RUN cp "$(vp env which node | head -1)" /tmp/node

FROM ${VP_IMAGE} AS deps
WORKDIR /app
COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version ./
COPY --chown=vp:vp server/package.json server/
COPY --chown=vp:vp client/package.json client/
RUN vp install --frozen-lockfile --prod --filter server

FROM debian:trixie-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000
COPY --from=build /tmp/node /usr/local/bin/node
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /app/server/node_modules /app/server/node_modules
COPY --from=build /app/server/package.json /app/server/
COPY --from=build /app/server/dist /app/server/dist
WORKDIR /app/server

USER nobody
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/index.mjs"]
