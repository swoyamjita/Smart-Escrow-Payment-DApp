# Build the static app, then serve it with nginx.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=http://localhost:5000
ARG VITE_CHAIN_ID=31337
ARG VITE_RPC_URL=http://127.0.0.1:8545
ARG VITE_EXPLORER_URL=
ARG VITE_ENABLE_DEV_WALLET=false
ENV VITE_API_URL=$VITE_API_URL VITE_CHAIN_ID=$VITE_CHAIN_ID VITE_RPC_URL=$VITE_RPC_URL \
    VITE_EXPLORER_URL=$VITE_EXPLORER_URL VITE_ENABLE_DEV_WALLET=$VITE_ENABLE_DEV_WALLET
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 3000
