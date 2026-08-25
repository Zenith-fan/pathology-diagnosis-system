# 多阶段构建:前端打包 → 服务端依赖(带原生编译工具) → 运行镜像
# 构建:docker build -t pathology .
# 运行:docker compose up -d(数据卷挂载 server/data)

# ---- 阶段 1:构建前端 ----
FROM docker.m.daocloud.io/library/node:22-alpine AS web-build
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --registry=https://registry.npmmirror.com
COPY web/ ./
# 前后端共享领域包(@shared 别名指向 ../shared/src)
COPY shared/ /app/shared/
RUN npm run build

# ---- 阶段 2:服务端依赖(better-sqlite3 需原生编译) ----
FROM docker.m.daocloud.io/library/node:22-alpine AS server-deps
WORKDIR /app/server
RUN apk add --no-cache python3 make g++
COPY server/package*.json ./
# musl 的 node 头文件在 unofficial-builds(被墙),指向 npmmirror 镜像
ENV npm_config_disturl=https://npmmirror.com/mirrors/node
RUN npm ci --registry=https://registry.npmmirror.com

# ---- 阶段 3:运行镜像 ----
FROM docker.m.daocloud.io/library/node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
# 时区(病理号/时间戳按本地日期)
RUN apk add --no-cache tzdata && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime && echo "Asia/Shanghai" > /etc/timezone

COPY --from=server-deps /app/server/node_modules ./node_modules
COPY server/ ./
COPY shared/ ../shared/
COPY --from=web-build /app/web/dist ../web/dist

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["npx", "tsx", "src/index.ts"]
