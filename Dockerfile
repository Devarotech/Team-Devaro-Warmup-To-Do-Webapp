FROM node:24-bookworm-slim AS deps
WORKDIR /opt/devaro
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM postgres:17-bookworm
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
RUN useradd -r -m devaro
WORKDIR /opt/devaro
COPY --from=deps /opt/devaro/node_modules node_modules
COPY package.json ./
COPY backend backend
COPY database database
COPY frontend frontend
COPY deploy/entrypoint.sh /usr/local/bin/devaro-start
RUN chmod -R a+rX /opt/devaro && node --version
ENV PGDATA=/var/lib/postgresql/data/cluster HOST=0.0.0.0 PORT=8080
ENTRYPOINT ["bash","/usr/local/bin/devaro-start"]
