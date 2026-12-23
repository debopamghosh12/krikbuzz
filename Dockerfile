# Stage 1: build the React client (needs dev dependencies).
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY client ./client
RUN npm run build

# Stage 2: only what the server needs at runtime.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY --from=build /app/client/dist ./client/dist
USER node
EXPOSE 3000
# Same as "npm start", but node runs directly so it receives SIGTERM.
# The flags limit V8's helper threads. V8 starts them for every core of the host,
# and on a 0.1 CPU plan they use up the allowance and freeze the app mid-ball.
CMD ["node", "--single-threaded-gc", "--v8-pool-size=1", "server/start.js"]
