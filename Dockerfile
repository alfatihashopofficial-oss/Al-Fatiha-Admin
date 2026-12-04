# Production Dockerfile for Al Fatiha Online Shop on Google Cloud Run
# Uses official Node.js 22 LTS Alpine image
FROM node:22-alpine AS runner

WORKDIR /app

# Set production environment and default port (Cloud Run overrides PORT dynamically)
ENV NODE_ENV=production
ENV PORT=3000

# Install dependencies first for build step
COPY package.json package-lock.json* bun.lock* ./
RUN npm install --include=dev

# Copy application source code
COPY . .

# Build frontend production bundle into /dist
RUN npm run build

# Cloud Run container contract: listen on PORT (default 3000, dynamically provided)
EXPOSE 3000

# Ensure writable runtime directories exist for non-root node user
RUN mkdir -p /app/public/uploads /app/.aistudio && chown -R node:node /app/public /app/.aistudio

# Run as non-root node user for container security
USER node

# Start Express server via package.json "start": "node server.ts"
CMD ["npm", "start"]
