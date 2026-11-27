# Servidor de dados do Rio Grande com você (Node 22, sem dependências).
# Construir a partir da pasta app/:  docker build -f server/Dockerfile -t rgcv .
FROM node:22-alpine
WORKDIR /srv
COPY server/ ./server/
COPY dist/ ./dist/
ENV DATA_DIR=/data PORT=8787 NODE_ENV=production
VOLUME /data
EXPOSE 8787
USER node
CMD ["node", "server/server.js"]
