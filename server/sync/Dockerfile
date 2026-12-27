FROM oven/bun:1
WORKDIR /app
COPY server.ts ./server.ts
RUN mkdir -p data
EXPOSE 8787
CMD ["bun", "run", "server.ts"]
