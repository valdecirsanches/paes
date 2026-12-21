# AppBakery (WinBakery web): front (Vite) + API (Express) na mesma imagem. Dois serviços usam esta imagem (veja docker-compose.yml).
FROM node:22-alpine AS front
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client ./
RUN npx vite build

FROM node:22-alpine
ENV NODE_ENV=production TZ=America/Sao_Paulo UV_THREADPOOL_SIZE=16
RUN apk add --no-cache tzdata
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev
COPY server server
COPY client/serve.mjs client/serve.mjs
COPY --from=front /app/client/dist client/dist
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
CMD ["api"]
