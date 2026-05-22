FROM node:20-alpine
RUN apk add --no-cache wget
WORKDIR /app
COPY apps/api/package.json ./
RUN npm install --omit=dev
COPY apps/api/src ./src
EXPOSE 4000
CMD ["npm", "start"]
