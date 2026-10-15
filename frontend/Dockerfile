FROM node:24.22.0-bookworm-slim AS build
WORKDIR /app/frontend
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ ./src/
# Public browser configuration only; server secrets must never be build args.
ARG VITE_API_BASE_URL=http://localhost:8000
RUN VITE_API_BASE_URL="$VITE_API_BASE_URL" npm run build

FROM nginx:1.30.6-alpine3.24 AS runtime
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/frontend/dist/ /usr/share/nginx/html/
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
