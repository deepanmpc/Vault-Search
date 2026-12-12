# VaultSearch client — build with Vite, serve with nginx.
# VITE_API_URL is a build arg: Vite bakes it into the static files at build time.
# For the Compose setup it is http://localhost:5000/api (the browser runs on your machine).

FROM node:20-slim AS build
WORKDIR /app/client
COPY package.json package-lock.json ./
COPY client/package.json ./package.json
RUN npm ci

COPY client/ ./
ARG VITE_API_URL=http://localhost:5000/api
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

FROM nginx:1.27-alpine
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 80
