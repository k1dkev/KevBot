FROM node:22-alpine AS build
WORKDIR /workspace/frontend
COPY package*.json ./
COPY --from=api_client . /workspace/packages/api-client
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_FRONTEND_URL
ARG NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_FRONTEND_URL=$NEXT_PUBLIC_FRONTEND_URL \
    NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID=$NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID \
    NEXT_TELEMETRY_DISABLED=1
RUN test -n "$NEXT_PUBLIC_API_URL" && test -n "$NEXT_PUBLIC_FRONTEND_URL" && test -n "$NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID" && npm run build && cp -a node_modules/typescript /tmp/typescript && npm prune --omit=dev

FROM node:22-alpine AS production
WORKDIR /workspace/frontend
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /workspace/frontend/.next ./.next
COPY --from=build --chown=node:node /workspace/frontend/public ./public
COPY --from=build --chown=node:node /workspace/frontend/node_modules ./node_modules
COPY --from=build --chown=node:node /tmp/typescript ./node_modules/typescript
COPY --from=build --chown=node:node /workspace/frontend/package.json ./package.json
COPY --from=build --chown=node:node /workspace/frontend/next.config.ts ./next.config.ts
COPY --from=build --chown=node:node /workspace/packages/api-client /workspace/packages/api-client
USER node
EXPOSE 3000
CMD ["./node_modules/.bin/next", "start", "--hostname", "0.0.0.0"]
