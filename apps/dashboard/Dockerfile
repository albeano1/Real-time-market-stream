FROM node:20-alpine AS build
WORKDIR /app
COPY apps/dashboard/package.json ./
RUN npm install
COPY apps/dashboard/ ./
# Leave empty so the app derives API/WS URLs from window.location at runtime
ARG VITE_API_URL=
ARG VITE_WS_URL=
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
RUN npm run build

FROM nginx:alpine
COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
