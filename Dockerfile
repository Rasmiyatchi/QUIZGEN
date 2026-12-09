# ===================================================
# QUIZGEN v3 — Multi-Stage Production Dockerfile
# ===================================================

# 1. Build bosqichi
FROM node:22-alpine AS builder

WORKDIR /app

# Paket menejeri fayllarini nusxalash
COPY package*.json ./
RUN npm ci

# Kod bazasini nusxalash va build qilish
COPY . .
RUN npm run build

# 2. Production Runtime bosqichi
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Faqat ishlab chiqarish uchun zarur fayllar
COPY package*.json ./
RUN npm ci --omit=dev

# Dist katalogini builder bosqichidan olish
COPY --from=builder /app/dist ./dist

# Doimiy saqlash kataloglari (root bo'lmagan foydalanuvchi uchun)
RUN mkdir -p /app/data /app/data/backups /app/uploads && chown -R node:node /app
USER node
ENV DATA_DIR=/app/data

# Port ochish
EXPOSE 3000

# Sog'liq tekshiruvi
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

# Ishga tushirish
CMD ["node", "dist/server.js"]

