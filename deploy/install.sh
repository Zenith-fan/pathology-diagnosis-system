#!/usr/bin/env bash
# 病理图像智能诊断系统 - Ubuntu 22.04 单机部署脚本
# 用法(在服务器上以 root 执行): sudo bash deploy/install.sh
# 可选环境变量: APP_DIR=/opt/pathology  PUBLIC_HOST=8.148.242.226
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/pathology}"
PUBLIC_HOST="${PUBLIC_HOST:-$(curl -s --max-time 3 http://100.100.100.200/latest/meta-data/eipv4 || true)}"
PY_MIRROR="https://mirrors.aliyun.com/pypi/simple/"
NPM_MIRROR="https://registry.npmmirror.com"

log() { printf '\n\033[1;34m[deploy]\033[0m %s\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "请用 sudo 执行"; exit 1; }
[ -f "$APP_DIR/package.json" ] || { echo "未找到 $APP_DIR/package.json,请先把代码放到 $APP_DIR"; exit 1; }

log "1/7 安装系统依赖"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y nginx python3-venv python3-pip build-essential git curl

# 2 核 4G 机器跑 PyTorch + npm build,加 2G swap 防止 OOM
if ! swapon --show | grep -q .; then
  log "未检测到 swap,创建 2G swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "2/7 安装 Node.js 22(better-sqlite3@13 要求 node>=22)"
if ! command -v node >/dev/null || [ "$(node -v | cut -c2-3)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v; npm -v
npm config set registry "$NPM_MIRROR"

log "3/7 安装依赖并构建前端"
npm --prefix "$APP_DIR" install
npm --prefix "$APP_DIR/server" install
npm --prefix "$APP_DIR/web" install
npm --prefix "$APP_DIR/web" run build

log "4/7 安装 Python 依赖(model-service)"
python3 -m venv "$APP_DIR/model-service/.venv"
"$APP_DIR/model-service/.venv/bin/pip" install -q -U pip -i "$PY_MIRROR"
# requirements.txt 内 torch 走 download.pytorch.org 的 cpu 源,其余包走阿里云镜像
"$APP_DIR/model-service/.venv/bin/pip" install -r "$APP_DIR/model-service/requirements.txt" -i "$PY_MIRROR" --extra-index-url https://download.pytorch.org/whl/cpu || true
# 官方源在国内常连不上:若 torch 未装上,改为 curl 断点续传下载 cpu wheel 后本地安装
VENV_PY="$APP_DIR/model-service/.venv/bin/python"
if ! "$VENV_PY" -c "import torch" 2>/dev/null; then
  log "torch 未安装成功,改用 curl 直接下载 wheel"
  TORCH_WHL="torch-2.14.1+cpu-cp310-cp310-manylinux_2_28_x86_64.whl"
  TV_WHL="torchvision-0.29.2+cpu-py3-none-manylinux_2_28_x86_64.whl"
  curl -L -C - --retry 5 -o "/tmp/$TORCH_WHL" "https://download.pytorch.org/whl/cpu/$TORCH_WHL"
  curl -L -C - --retry 5 -o "/tmp/$TV_WHL" "https://download.pytorch.org/whl/cpu/$TV_WHL"
  "$APP_DIR/model-service/.venv/bin/pip" install -i "$PY_MIRROR" "/tmp/$TORCH_WHL" "/tmp/$TV_WHL"
fi
"$VENV_PY" -c "import torch, torchvision, fastapi" || { echo "错误: Python 依赖安装不完整"; exit 1; }

log "5/7 生成生产环境配置(.env)"
if [ ! -f "$APP_DIR/model-service/.env" ]; then
  echo "缺少 $APP_DIR/model-service/.env(可从 .env.example 复制),请先上传"; exit 1
fi
if [ ! -f "$APP_DIR/server/.env" ]; then
  API_KEY="$(openssl rand -hex 24)"
  cat > "$APP_DIR/server/.env" <<EOF
PORT=3001
DATA_DIR=$APP_DIR/server/data
TOKEN_TTL_DAYS=7
CORS_ORIGINS=http://${PUBLIC_HOST:-公网IP}
LOG_LEVEL=info
MODEL_SERVICE_BASE_URL=http://127.0.0.1:8000
MODEL_SERVICE_API_KEY=${API_KEY}
MODEL_SERVICE_TIMEOUT_MS=60000
EOF
  # 两端密钥保持一致
  sed -i "s/^MODEL_SERVICE_API_KEY=.*/MODEL_SERVICE_API_KEY=${API_KEY}/" "$APP_DIR/model-service/.env"
  sed -i "s#^CORS_ORIGINS=.*#CORS_ORIGINS=http://${PUBLIC_HOST:-公网IP}#" "$APP_DIR/model-service/.env"
  sed -i 's/^BASELINE_NUM_THREADS=.*/BASELINE_NUM_THREADS=2/' "$APP_DIR/model-service/.env"
  echo "已生成 server/.env,模型服务密钥: $API_KEY"
fi
if [ ! -f "$APP_DIR/model-service/models/baseline/best_model.pth" ]; then
  echo "警告: 未找到 model-service/models/baseline/best_model.pth,模型服务启动会失败,请上传权重后重启服务"
fi

log "6/7 注册 systemd 服务"
cp "$APP_DIR/deploy/systemd/pathology-model.service" /etc/systemd/system/
cp "$APP_DIR/deploy/systemd/pathology-server.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now pathology-model pathology-server
sleep 10   # 模型加载 torch + 权重需要数秒

log "7/7 配置 nginx"
cp "$APP_DIR/deploy/nginx/pathology.conf" /etc/nginx/conf.d/pathology.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl enable --now nginx && systemctl reload nginx

log "部署完成,服务状态:"
systemctl --no-pager status pathology-model pathology-server nginx | grep -E "Active|●" || true
echo
echo "后端健康检查:   $(curl -s http://127.0.0.1:3001/api/health || echo 失败)"
echo "模型服务健康检查: $(curl -s http://127.0.0.1:8000/readyz || echo 失败)"
echo
echo "浏览器访问: http://${PUBLIC_HOST:-公网IP}"
echo "查看日志: journalctl -u pathology-server -f   /   journalctl -u pathology-model -f"