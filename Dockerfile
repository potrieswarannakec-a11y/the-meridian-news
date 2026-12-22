FROM node:24-slim

WORKDIR /app

# Copy application source
COPY package.json server.js db.js ./
COPY public ./public
COPY uploads ./uploads

# Ensure writable data directory exists
RUN mkdir -p /app/data /app/uploads

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
