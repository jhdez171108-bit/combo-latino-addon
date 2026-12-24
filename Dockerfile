FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY assets ./assets
ENV NODE_ENV=production PORT=7000
EXPOSE 7000
USER node
CMD ["node", "src/server.mjs"]
