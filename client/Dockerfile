# syntax=docker/dockerfile:1

ARG VP_IMAGE=ghcr.io/voidzero-dev/vite-plus:1.9.0

FROM ${VP_IMAGE} AS build
WORKDIR /app
COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version ./
COPY --chown=vp:vp client/package.json client/
COPY --chown=vp:vp server/package.json server/
RUN vp install --frozen-lockfile --filter client
COPY --chown=vp:vp client/ client/
RUN cd client && vp run build

FROM nginx:1.29-alpine AS runtime
ENV API_UPSTREAM=http://server:4000
COPY client/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY client/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1/healthz"]
