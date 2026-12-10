FROM node:20-alpine AS museum-build

WORKDIR /app
COPY museum/package*.json ./
RUN npm ci
COPY museum/ ./
RUN npm run build

FROM httpd:2.4-alpine
COPY --from=museum-build /app/dist/ /usr/local/apache2/htdocs/
EXPOSE 80